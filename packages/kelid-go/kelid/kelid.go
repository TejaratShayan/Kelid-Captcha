// Package kelid is the captcha server core: it issues challenges (puzzle, proof
// of work, checkbox) and judges solutions. It is a port of
// packages/kelid/src/kelid.ts with identical behaviour and wire format.
//
// Single use is atomic: Verify consumes the challenge with the store's GetDel
// whatever the outcome, so a wrong answer burns it and parallel submissions of
// one solution yield at most one success. A wrong answer never returns an
// error; only an unavailable store does. The stored answer is protected by an
// HMAC (puzzleMac) against tampering with the store, and a Proof, the
// evidence a clearance needs, can only be produced by Verify.
package kelid

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"slices"
	"strconv"
	"time"

	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/internal/jsstr"
	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/internal/proof"
	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/kerr"
	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/pow"
	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/puzzle"
	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/store"
	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/wire"
)

// PuzzleSource draws puzzles. The default is the real generator; tests inject a
// source with a known answer (the reference's puzzleSource seam). An error that
// is a *kerr.Error with code Busy is answered with 429 by the HTTP layer.
type PuzzleSource interface {
	Generate(ctx context.Context, t wire.Type) (*puzzle.Generated, error)
}

// AccessibleSource draws the accessible challenge: the prompt and the expected
// (already normalised) answer.
type AccessibleSource func(Random) (prompt, expected string)

// PoWOptions configures proof of work.
type PoWOptions struct {
	// Disabled switches proof of work off (the pow and checkbox levels then do not exist).
	Disabled bool
	// Difficulty is the largest secret number (expected work: half of it).
	// Default 100 000, at most pow.HardMax.
	Difficulty int
}

// TraceOptions configures the motion check; it is on by default.
type TraceOptions struct {
	// Disabled switches the motion check off.
	Disabled bool
	// Limits tunes the rules; nil means DefaultTraceLimits.
	Limits *TraceLimits
	// DisableReplayDetection switches off the blocking of replayed pointer traces.
	DisableReplayDetection bool
}

// CheckboxOptions configures the opt-in "I'm not a robot" checkbox level
// (needs proof of work).
type CheckboxOptions struct {
	Enabled bool
	// MinElapsed: a box activated sooner than this after it was shown is
	// answered with escalate instead of a pass. 0 means 400ms; negative means none.
	MinElapsed time.Duration
}

// Options configures Kelid.
type Options struct {
	// Secret signs challenges and protects the stored answers. At least 16
	// bytes; keep it private.
	Secret []byte
	Store  store.Store
	// TTL is the lifetime of a challenge. Default 120s; between 10s and 1h.
	TTL time.Duration
	// Types in rotation. Default wire.DefaultTypes.
	Types []wire.Type
	// Locale of the prompt drawn into the icons picture: "en" (default) or "fa".
	Locale string
	// Accessible enables the opt-in non-visual text challenge for screen-reader
	// and low-vision users. Default false: enable it only if you accept that
	// non-visual prompts are easier for LLM solvers and rely on proof of work,
	// rate limiting and risk scoring.
	Accessible bool
	// StyleSecret tunes the look of the pictures; default derived from Secret.
	StyleSecret string
	PoW         PoWOptions
	Trace       TraceOptions
	// MinSolve: an answer sooner than this after issue is a script. 0 means
	// 800ms; negative means no minimum.
	MinSolve time.Duration
	Checkbox CheckboxOptions
	// MaxPending bounds the queue of the default puzzle generator. Default 24.
	MaxPending int
	// Clock is the time source (tests). Default time.Now.
	Clock func() time.Time
	// OnEvent is the observability hook; panics in it are swallowed. It may be
	// called concurrently.
	OnEvent func(Event)
	// PuzzleSource replaces the drawing (tests); default is the real generator.
	PuzzleSource PuzzleSource
	// AccessibleSource replaces the accessible challenge generator (tests).
	AccessibleSource AccessibleSource
	// Random replaces crypto/rand (tests).
	Random Random
}

// IssueRequest asks for a challenge.
type IssueRequest struct {
	// Action is what the challenge is for ("sign-in", "contact-form"); a
	// solution only verifies for the same action. 1 to 128 UTF-16 units.
	Action string
	// BindTo optionally binds the challenge (device id, session id, IP): a
	// solution only verifies with the same value. Empty means no binding.
	BindTo string
	// Avoid is the type the user is leaving ("another puzzle"): the next one is of another type.
	Avoid wire.Type
	// Type forces a type (tests, demos).
	Type wire.Type
	// Level is captcha (default): a puzzle and proof of work; pow: proof of
	// work only; checkbox: proof of work and a click (needs Options.Checkbox).
	Level wire.Level
	// SoftContext (checkbox only) are soft context parts (e.g. network prefix,
	// user agent; an empty part is unknown and not compared). A solution sent
	// with another value for a known part is answered with escalate.
	SoftContext []string
	// Accessible requests the accessible non-visual challenge (needs Options.Accessible).
	Accessible bool
	// PowDifficulty overrides the proof-of-work difficulty for this challenge
	// (scaled up under attack); 0 means the configured one.
	PowDifficulty int
}

// VerifyContext is what a solution is verified against.
type VerifyContext struct {
	Action string
	BindTo string
	// Required is the level the caller requires (default captcha). A solved
	// higher level satisfies a lower requirement, never the other way round.
	Required wire.Level
	// SoftContext must equal the one of the challenge (checkbox), otherwise the
	// verdict is escalate. nil is "nothing presented".
	SoftContext []string
}

// Kelid issues and verifies challenges. It is safe for concurrent use.
type Kelid struct {
	secret       []byte
	store        store.Store
	clock        func() time.Time
	random       Random
	ttl          time.Duration
	types        []wire.Type
	minSolve     time.Duration
	minCheckbox  time.Duration
	powMax       int // 0 = disabled
	checkbox     bool
	accessible   bool
	traceLimits  *TraceLimits
	replay       bool
	source       PuzzleSource
	accessibleFn AccessibleSource
	onEvent      func(Event)
}

const (
	lastFailedTTLSeconds  = 600
	traceReplayTTLSeconds = 600
	// A checkbox view time may exceed the server's own measurement by this much (rounding, clocks).
	checkboxClaimSlack = time.Second
	defaultPoW         = 100_000
)

// New validates the options and returns a Kelid.
func New(o Options) (*Kelid, error) {
	if len(o.Secret) < 16 {
		return nil, kerr.Configf("secret must be at least 16 characters")
	}
	if o.Store == nil {
		return nil, kerr.Configf("a store is required")
	}
	ttl := o.TTL
	if ttl == 0 {
		ttl = 120 * time.Second
	}
	if ttl < 10*time.Second || ttl > time.Hour {
		return nil, kerr.Configf("ttlSeconds must be between 10 and 3600")
	}
	types := o.Types
	if types == nil {
		types = wire.DefaultTypes
	}
	if len(types) == 0 || slices.ContainsFunc(types, func(t wire.Type) bool { return !t.Valid() }) {
		return nil, kerr.Configf("types must be a non-empty subset of the puzzle types")
	}
	minCheckbox := o.Checkbox.MinElapsed
	switch {
	case minCheckbox == 0:
		minCheckbox = 400 * time.Millisecond
	case minCheckbox < 0:
		minCheckbox = 0
	}
	if minCheckbox > ttl {
		return nil, kerr.Configf("checkbox.minElapsedMs must be between 0 and the challenge lifetime")
	}
	powMax := o.PoW.Difficulty
	switch {
	case o.PoW.Disabled:
		powMax = 0
	case powMax == 0:
		powMax = defaultPoW
	}
	if !o.PoW.Disabled && (powMax < 1 || powMax > pow.HardMax) {
		return nil, kerr.Configf("pow.difficulty must be an integer between 1 and 50 000 000")
	}
	if o.Checkbox.Enabled && o.PoW.Disabled {
		return nil, kerr.Configf("The checkbox level needs proof of work to be enabled")
	}
	minSolve := o.MinSolve
	switch {
	case minSolve == 0:
		minSolve = 800 * time.Millisecond
	case minSolve < 0:
		minSolve = 0
	}
	k := &Kelid{
		secret: slices.Clone(o.Secret), store: o.Store, clock: o.Clock, random: o.Random, ttl: ttl, types: slices.Clone(types),
		minSolve: minSolve, minCheckbox: minCheckbox, powMax: powMax, checkbox: o.Checkbox.Enabled, accessible: o.Accessible,
		replay: !o.Trace.Disabled && !o.Trace.DisableReplayDetection, source: o.PuzzleSource, accessibleFn: o.AccessibleSource,
		onEvent: o.OnEvent,
	}
	if k.clock == nil {
		k.clock = time.Now
	}
	if k.random == nil {
		k.random = secureRandom{}
	}
	if k.accessibleFn == nil {
		k.accessibleFn = defaultAccessible
	}
	if !o.Trace.Disabled {
		l := DefaultTraceLimits
		if o.Trace.Limits != nil {
			l = *o.Trace.Limits
		}
		k.traceLimits = &l
	}
	if k.source == nil {
		maxPending := o.MaxPending
		if maxPending == 0 {
			maxPending = 24
		}
		src, err := newDefaultSource(string(o.Secret), o.StyleSecret, o.Locale, maxPending)
		if err != nil {
			return nil, kerr.Configf("cannot start the puzzle generator: %v", err)
		}
		k.source = src
	}
	return k, nil
}

// TTL is the lifetime of a challenge.
func (k *Kelid) TTL() time.Duration { return k.ttl }

// PoWEnabled reports whether proof of work is switched on (the pow level exists only then).
func (k *Kelid) PoWEnabled() bool { return k.powMax > 0 }

// PoWDifficulty is the configured default difficulty (0 when proof of work is disabled).
func (k *Kelid) PoWDifficulty() int { return k.powMax }

// CheckboxEnabled reports whether the opt-in checkbox level is enabled.
func (k *Kelid) CheckboxEnabled() bool { return k.checkbox }

// AccessibleEnabled reports whether the opt-in accessible challenge is enabled.
func (k *Kelid) AccessibleEnabled() bool { return k.accessible }

func (k *Kelid) emit(e Event) {
	if k.onEvent == nil {
		return
	}
	defer func() { _ = recover() }() // an observer must never break verification
	k.onEvent(e)
}

func (k *Kelid) hmacHex(data string) string {
	m := hmac.New(sha256.New, k.secret)
	m.Write([]byte(data))
	return hex.EncodeToString(m.Sum(nil))
}

func sha256Hex(s string, n int) string {
	sum := sha256.Sum256([]byte(s))
	return hex.EncodeToString(sum[:])[:n]
}

// bindKey is "-" for no binding, else a hash of the binding.
func bindKey(bindTo string) string {
	if bindTo == "" {
		return "-"
	}
	return sha256Hex(bindTo, 32)
}

func softKey(value string) string { return sha256Hex("soft."+value, 32) }

// storedPow is the proof-of-work record, signed with an HMAC.
type storedPow struct {
	Salt      string `json:"salt"`
	Challenge string `json:"challenge"`
	MaxNumber int64  `json:"maxNumber"`
	Signature string `json:"signature"`
}

// storedChallenge is what is kept per challenge. The field order is the wire
// format shared with the other Kelid servers.
type storedChallenge struct {
	Action     string         `json:"action"`
	Bind       string         `json:"bind"`
	Level      wire.Level     `json:"level"`
	Pow        *storedPow     `json:"pow"`
	IssuedAtMs int64          `json:"issuedAtMs"`
	Puzzle     *puzzle.Answer `json:"puzzle"`
	PuzzleMac  *string        `json:"puzzleMac"`
	Soft       []*string      `json:"soft"`
}

func (k *Kelid) puzzleMac(id string, a puzzle.Answer) (string, error) {
	j, err := marshal(a)
	if err != nil {
		return "", err
	}
	return k.hmacHex("puzzle." + id + "." + string(j)), nil
}

func (k *Kelid) pickType(ctx context.Context, r IssueRequest, bind string) (wire.Type, error) {
	if r.Type != "" {
		return r.Type, nil
	}
	// Never the type just left ("another puzzle") nor the one just failed.
	last := ""
	if bind != "-" {
		v, ok, err := k.store.Get(ctx, "last:"+bind)
		if err != nil {
			return "", err
		}
		if ok {
			last = v
		}
	}
	pool := make([]wire.Type, 0, len(k.types))
	for _, t := range k.types {
		if t != r.Avoid && string(t) != last {
			pool = append(pool, t)
		}
	}
	if len(pool) == 0 {
		pool = k.types
	}
	return pool[k.random.Int(0, len(pool))], nil
}

// Issue draws a puzzle and returns the part of it that is safe to send to the
// browser. Errors are *kerr.Error (Config for a bad request, Store, Busy) or a
// store error; never for user input beyond the request fields.
func (k *Kelid) Issue(ctx context.Context, r IssueRequest) (*Challenge, error) {
	if r.Action == "" || jsstr.Len16(r.Action) > 128 {
		return nil, kerr.Configf("action must be a non-empty string of at most 128 characters")
	}
	level := r.Level
	if level == "" {
		level = wire.LevelCaptcha
	}
	if level.Rank() < 0 {
		return nil, kerr.Configf("unknown level")
	}
	if level == wire.LevelPow && k.powMax == 0 {
		return nil, kerr.Configf("The pow level needs proof of work to be enabled")
	}
	if level == wire.LevelCheckbox && !k.checkbox {
		return nil, kerr.Configf("The checkbox level is not enabled")
	}
	if r.Accessible && !k.accessible {
		return nil, kerr.Configf("Accessible challenges are disabled")
	}
	bind := bindKey(r.BindTo)
	id := hex.EncodeToString(k.random.Bytes(16))
	issuedAt := k.clock()
	issuedMs := issuedAt.UnixMilli()
	expiresSec := issuedMs/1000 + int64(k.ttl/time.Second)

	var sp *storedPow
	effective := 0
	if k.powMax > 0 {
		effective = k.powMax
		if r.PowDifficulty >= 1 {
			effective = min(pow.HardMax, r.PowDifficulty)
		}
		salt := id + "." + strconv.FormatInt(expiresSec, 10) + "." + hex.EncodeToString(k.random.Bytes(8))
		digest := pow.Digest(salt, int64(k.random.Int(0, effective+1)))
		sp = &storedPow{Salt: salt, Challenge: digest, MaxNumber: int64(effective), Signature: pow.Sign(k.secret, salt, digest, int64(effective))}
	}

	var gen *puzzle.Generated
	var accPrompt string
	var answer *puzzle.Answer
	accessible := r.Accessible && level == wire.LevelCaptcha
	if level == wire.LevelCaptcha {
		if accessible {
			// English only, whatever the locale is (it is read aloud).
			prompt, expected := k.accessibleFn(k.random)
			accPrompt = prompt
			answer = &puzzle.Answer{Kind: puzzle.KindAccessible, Expected: expected}
		} else {
			t, err := k.pickType(ctx, r, bind)
			if err != nil {
				return nil, &kerr.Error{Code: kerr.Store, Message: "Could not read the store", Err: err}
			}
			if gen, err = k.source.Generate(ctx, t); err != nil {
				return nil, err
			}
			answer = &gen.Answer
		}
	}
	st := storedChallenge{Action: r.Action, Bind: bind, Level: level, Pow: sp, IssuedAtMs: issuedMs, Puzzle: answer}
	if answer != nil {
		mac, err := k.puzzleMac(id, *answer)
		if err != nil {
			return nil, &kerr.Error{Code: kerr.Store, Message: "Could not encode the challenge", Err: err}
		}
		st.PuzzleMac = &mac
	}
	if level == wire.LevelCheckbox && r.SoftContext != nil {
		parts := r.SoftContext[:min(8, len(r.SoftContext))]
		st.Soft = make([]*string, len(parts))
		for i, p := range parts {
			if p != "" {
				v := softKey(p)
				st.Soft[i] = &v
			}
		}
	}
	data, err := marshal(st)
	if err != nil {
		return nil, &kerr.Error{Code: kerr.Store, Message: "Could not encode the challenge", Err: err}
	}
	// NX: a (practically impossible) id collision must never overwrite a pending challenge.
	stored, err := k.store.Set(ctx, "challenge:"+id, string(data), int(k.ttl/time.Second), true)
	if err != nil {
		return nil, &kerr.Error{Code: kerr.Store, Message: "Could not store the challenge", Err: err}
	}
	if !stored {
		return nil, kerr.Newf(kerr.Store, "Could not store the challenge")
	}

	c := &Challenge{Challenge: wire.Challenge{
		ID: id, Level: level, IssuedAt: issuedAt, ExpiresAt: time.Unix(expiresSec, 0),
	}}
	evType := "none"
	switch {
	case accessible:
		evType = "accessible"
		c.Accessible, c.Prompt = true, accPrompt
	case gen != nil:
		evType = string(gen.Type)
		c.Type, c.Image, c.Width, c.Height = gen.Type, dataURL(gen.Image), gen.Width, gen.Height
		if gen.Piece != nil {
			c.Piece = dataURL(gen.Piece)
		}
		c.PieceWidth, c.PieceHeight, c.Count, c.Columns, c.Rows = gen.PieceWidth, gen.PieceHeight, gen.Count, gen.Columns, gen.Rows
	}
	if sp != nil {
		c.Pow = &wire.PowChallenge{Algorithm: pow.Algorithm, Salt: sp.Salt, Challenge: sp.Challenge, MaxNumber: sp.MaxNumber, Signature: sp.Signature}
	}
	k.emit(Event{Kind: "challenge", Type: evType})
	return c, nil
}

// mint makes the proof of a verified solution.
func mint(action string, level wire.Level, typ wire.Type, bindTo string, at time.Time, accessible bool, input wire.Input) *Proof {
	return proof.Mint(action, level, typ, bindTo, at, accessible, input)
}
