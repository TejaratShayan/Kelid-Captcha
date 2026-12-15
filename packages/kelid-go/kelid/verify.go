package kelid

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"math"
	"strconv"
	"strings"

	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/kerr"
	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/pow"
	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/puzzle"
	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/wire"
)

// Outcome names of verify events.
const (
	outOK        = "ok"
	outUnknown   = "unknown"
	outMismatch  = "mismatch"
	outMalformed = "malformed"
	outLevel     = "level"
	outTampered  = "tampered"
	outPow       = "pow"
	outWrong     = "wrong"
	outTooFast   = "too-fast"
	outTrace     = "trace"
	outEscalate  = "escalate"
)

// traceInput is what the motion check judges (the reference's TraceInput).
type traceInput struct {
	Type  string // a puzzle type or "checkbox"
	Input wire.Input
	Trace []wire.TraceSample
	// Slider: the claimed piece position and the piece.
	X, Y  *float64
	Piece *tracePiece
	Taps  []wire.Point
	// Rotate, ring, scale: the claimed state.
	Angle, Scale *float64
	// Checkbox.
	Click     *wire.Point
	ElapsedMs *float64
}

type tracePiece struct{ Size, StartX, StartY float64 }

type judgement struct{ outcome, finding string }

func safeEqual(a, b string) bool { return hmac.Equal([]byte(a), []byte(b)) }

// Verify judges a solution. raw is the decoded JSON body (see ParseSolution). It
// consumes the challenge whatever the outcome (single use, atomic), so a wrong
// answer burns it and parallel submissions of one solution yield at most one OK
// verdict. The error is only for infrastructure failures (the store being down).
func (k *Kelid) Verify(ctx context.Context, raw any, vc VerifyContext) (Verdict, error) {
	sol, ok := ParseSolution(raw)
	if !ok {
		k.emit(Event{Kind: "verify", Type: "none", Outcome: outMalformed})
		return Verdict{Reason: wire.ReasonInvalid}, nil
	}
	// Atomic read-and-delete: the single-use guarantee under concurrent submissions.
	found, has, err := k.store.GetDel(ctx, "challenge:"+sol.ID)
	if err != nil {
		return Verdict{}, &kerr.Error{Code: kerr.Store, Message: "Could not read the challenge", Err: err}
	}
	if !has {
		k.emit(Event{Kind: "verify", Type: "none", Outcome: outUnknown})
		return Verdict{Reason: wire.ReasonExpired}, nil
	}
	var st storedChallenge
	if err := json.Unmarshal([]byte(found), &st); err != nil {
		k.emit(Event{Kind: "verify", Type: "none", Outcome: outTampered})
		return Verdict{Reason: wire.ReasonInvalid}, nil
	}
	kind := "none"
	if st.Puzzle != nil {
		kind = string(st.Puzzle.Kind)
	}
	// Issued for another action or binding: the answer was never judged, a fresh puzzle is the remedy.
	if st.Action != vc.Action || !safeEqual(st.Bind, bindKey(vc.BindTo)) {
		k.emit(Event{Kind: "verify", Type: kind, Outcome: outMismatch})
		return Verdict{Reason: wire.ReasonExpired}, nil
	}
	required := vc.Required
	if required == "" {
		required = wire.LevelCaptcha
	}
	j := k.judge(&st, sol.ID, sol, vc, required)
	// Anti-trace-replay: refuse exact reuse of a previously accepted pointer drag
	// trace (and, for the checkbox, of a doubtful one too).
	if sol.Trace != nil && k.replay && isReplayCandidate(j.outcome, &st, kind, sol, required) {
		fresh, err := k.store.Set(ctx, "trace:"+traceFingerprint(sol.Trace), "1", traceReplayTTLSeconds, true)
		if err != nil {
			return Verdict{}, &kerr.Error{Code: kerr.Store, Message: "Could not record the trace", Err: err}
		}
		if !fresh {
			j = judgement{outTrace, "replayed-trace"}
		}
	}
	k.emit(Event{Kind: "verify", Type: kind, Outcome: j.outcome, Finding: j.finding})
	if j.outcome == outEscalate {
		return Verdict{Reason: wire.ReasonEscalate}, nil
	}
	if j.outcome != outOK {
		if st.Bind != "-" && kind != "none" && kind != string(puzzle.KindAccessible) {
			// Best effort: only used to vary the next puzzle.
			_, _ = k.store.Set(ctx, "last:"+st.Bind, kind, lastFailedTTLSeconds, false)
		}
		return Verdict{Reason: wire.ReasonInvalid}, nil
	}
	var typ wire.Type
	if kind != "none" && kind != string(puzzle.KindAccessible) {
		typ = wire.Type(kind)
	}
	var input wire.Input
	if st.Level == wire.LevelCheckbox {
		input = sol.Input
	}
	return Verdict{OK: true, Proof: mint(st.Action, st.Level, typ, vc.BindTo, k.clock(), kind == string(puzzle.KindAccessible), input)}, nil
}

// isReplayCandidate: is this a trace whose reuse must be refused: a pointer
// drag that was accepted, or (checkbox) the approach of a pointer even when it
// was only doubtful.
func isReplayCandidate(outcome string, st *storedChallenge, kind string, sol *wire.Solution, required wire.Level) bool {
	n := len(sol.Trace)
	if outcome == outOK && st.Puzzle != nil && kind != string(puzzle.KindAccessible) {
		if sol.Input == wire.InputKeyboard {
			return n >= 3
		}
		return n >= 8
	}
	return (outcome == outOK || outcome == outEscalate) && st.Level == wire.LevelCheckbox &&
		required == wire.LevelCheckbox && sol.Input == wire.InputPointer && n >= 8
}

// round is Math.round (ties toward +Infinity).
func round(x float64) float64 {
	f := math.Floor(x)
	if x-f >= 0.5 {
		return f + 1
	}
	return f
}

// traceFingerprint hashes the relative (dt, dx, dy) deltas of a trace to detect
// replays: deltas make a copy shifted to another start time or place match.
// Limit: any per-sample noise yields a new fingerprint, so a jittered replay is
// not caught here; attempt caps, proof of work and rate limits bound that case.
func traceFingerprint(trace []wire.TraceSample) string {
	var b strings.Builder
	for i := 1; i < len(trace); i++ {
		a, c := trace[i-1], trace[i]
		if i > 1 {
			b.WriteByte(';')
		}
		b.WriteString(strconv.FormatInt(int64(c.T-a.T), 10))
		b.WriteByte(',')
		b.WriteString(strconv.FormatInt(int64(round(c.X-a.X)), 10))
		b.WriteByte(',')
		b.WriteString(strconv.FormatInt(int64(round(c.Y-a.Y)), 10))
	}
	sum := sha256.Sum256([]byte(b.String()))
	return hex.EncodeToString(sum[:])[:32]
}

func (k *Kelid) judge(st *storedChallenge, id string, sol *wire.Solution, vc VerifyContext, required wire.Level) judgement {
	// A higher level satisfies a lower requirement (a puzzle satisfies a checkbox
	// or pow requirement); a lower one never satisfies a higher requirement.
	if st.Level.Rank() < 0 || required.Rank() < 0 {
		return judgement{outcome: outTampered}
	}
	if st.Level.Rank() < required.Rank() {
		return judgement{outcome: outLevel}
	}
	answer := st.Puzzle
	if st.Level == wire.LevelCaptcha {
		if answer == nil || st.PuzzleMac == nil {
			return judgement{outcome: outTampered}
		}
		mac, err := k.puzzleMac(id, *answer)
		if err != nil || !safeEqual(*st.PuzzleMac, mac) {
			return judgement{outcome: outTampered}
		}
	}
	if st.Pow != nil {
		if !safeEqual(st.Pow.Signature, pow.Sign(k.secret, st.Pow.Salt, st.Pow.Challenge, st.Pow.MaxNumber)) {
			return judgement{outcome: outTampered}
		}
		if !pow.Check(st.Pow.Salt, st.Pow.Challenge, st.Pow.MaxNumber, sol.PowNumber) {
			return judgement{outcome: outPow}
		}
	}
	if st.Level == wire.LevelCheckbox && required == wire.LevelCheckbox {
		return k.judgeCheckbox(st, sol, vc)
	}
	if st.Level != wire.LevelCaptcha || answer == nil {
		return judgement{outcome: outOK}
	}
	tooFast := k.clock().UnixMilli()-st.IssuedAtMs < k.minSolve.Milliseconds()
	if answer.Kind == puzzle.KindAccessible {
		if !checkAnswer(*answer, sol) {
			return judgement{outcome: outWrong}
		}
		if tooFast {
			return judgement{outcome: outTooFast}
		}
		return judgement{outcome: outOK}
	}
	if sol.Type != string(answer.Kind) || !checkAnswer(*answer, sol) {
		return judgement{outcome: outWrong}
	}
	if tooFast {
		return judgement{outcome: outTooFast}
	}
	if k.traceLimits != nil {
		in := traceInput{
			Type: string(answer.Kind), Input: wire.InputPointer, Trace: sol.Trace, X: sol.X, Y: sol.Y,
			Taps: sol.Taps, Angle: sol.Angle, Scale: sol.Scale,
		}
		if sol.Input == wire.InputKeyboard {
			in.Input = wire.InputKeyboard
		}
		if answer.Kind == puzzle.Kind(wire.Slider) {
			in.Piece = &tracePiece{Size: answer.Size, StartX: answer.Start.X, StartY: answer.Start.Y}
		}
		if finding := checkTrace(in, *k.traceLimits); finding != "" {
			return judgement{outTrace, finding}
		}
	}
	return judgement{outcome: outOK}
}

// judgeCheckbox judges the checkbox. Impossible claims are refused (wrong,
// malformed); anything merely doubtful (too quick, a pointer approach that does
// not look like a hand, another network) is escalate: the caller then asks for a
// puzzle instead of failing a possibly real person.
func (k *Kelid) judgeCheckbox(st *storedChallenge, sol *wire.Solution, vc VerifyContext) judgement {
	if (sol.Type != "" && sol.Type != "checkbox") || sol.Click == nil || sol.Box == nil || sol.ElapsedMs == nil || sol.Input == "" {
		return judgement{outcome: outMalformed}
	}
	click, box, elapsed := *sol.Click, *sol.Box, *sol.ElapsedMs
	// The click is on the box, and the box was not on screen for longer than the
	// challenge lives nor longer than the server itself measured since issue.
	if click.X < 0 || click.Y < 0 || click.X > box.Width || click.Y > box.Height {
		return judgement{outcome: outWrong}
	}
	sinceIssue := float64(k.clock().UnixMilli() - st.IssuedAtMs)
	if elapsed > float64(k.ttl.Milliseconds()) || elapsed > sinceIssue+float64(checkboxClaimSlack.Milliseconds()) {
		return judgement{outcome: outWrong}
	}
	minMs := float64(k.minCheckbox.Milliseconds())
	if elapsed < minMs || sinceIssue < minMs {
		return judgement{outEscalate, "too-fast"}
	}
	if k.traceLimits != nil {
		in := traceInput{Type: "checkbox", Input: sol.Input, Trace: sol.Trace, Click: sol.Click, ElapsedMs: sol.ElapsedMs}
		if finding := checkTrace(in, *k.traceLimits); finding != "" {
			return judgement{outEscalate, finding}
		}
	}
	for i, expected := range st.Soft {
		if expected == nil {
			continue
		}
		if i >= len(vc.SoftContext) || !safeEqual(*expected, softKey(vc.SoftContext[i])) {
			return judgement{outEscalate, "context"}
		}
	}
	return judgement{outcome: outOK}
}
