// Package gate ties the layers together: rate limit, risk score, challenge,
// verification and clearance. It is the entry point an application calls on
// every protected request, and a port of packages/kelid/src/gate.ts.
//
//	res, err := g.Enforce(ctx, gate.Request{Action: "login", Keys: risk.Keys{IP: ip, Account: user}, ...})
//	var ge *gate.Error
//	if errors.As(err, &ge) { respond(ge.Status, ge.Body(), ge.Headers()); return }
//	... do the work ...
//	g.RecordOutcome(ctx, req, risk.Success) // or risk.Failure
package gate

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"math"
	"strconv"
	"time"

	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/clearance"
	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/internal/jsstr"
	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/internal/proof"
	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/ipprefix"
	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/kelid"
	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/kerr"
	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/pow"
	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/ratelimit"
	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/risk"
	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/store"
	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/wire"
)

// ErrorCode is what a refused request should be answered with.
type ErrorCode string

// Error codes.
const (
	ChallengeRequired ErrorCode = "challenge_required"
	Blocked           ErrorCode = "blocked"
	RateLimited       ErrorCode = "rate_limited"
	Unavailable       ErrorCode = "unavailable"
)

// Error is returned by Enforce, Challenge and PassOutOfBand instead of letting a
// request through. Map it to a response with Status, Body and Headers (the
// httpkelid helpers do).
type Error struct {
	Code ErrorCode
	// Level (challenge_required): what the client must solve before retrying.
	Level wire.Level
	// Action (challenge_required): the action to request the challenge for.
	Action string
	// Reason (challenge_required): present when a solution was refused
	// (expired = fetch a fresh puzzle, nothing was judged).
	Reason wire.FailureReason
	// RetryAfterSeconds is set for blocked, rate_limited and unavailable; 0 is none.
	RetryAfterSeconds int
}

// Error implements error.
func (e *Error) Error() string { return string(e.Code) }

// Status is the HTTP status: 403 challenge_required, 503 unavailable, else 429.
func (e *Error) Status() int {
	switch e.Code {
	case ChallengeRequired:
		return 403
	case Unavailable:
		return 503
	}
	return 429
}

// ErrorBody is the JSON body for the client: the level and reason, never which
// signal fired.
type ErrorBody struct {
	Error             ErrorCode          `json:"error"`
	Level             wire.Level         `json:"level,omitempty"`
	Action            string             `json:"action,omitempty"`
	Reason            wire.FailureReason `json:"reason,omitempty"`
	RetryAfterSeconds int                `json:"retryAfterSeconds,omitempty"`
}

// Body is the JSON body for the client.
func (e *Error) Body() ErrorBody {
	return ErrorBody{Error: e.Code, Level: e.Level, Action: e.Action, Reason: e.Reason, RetryAfterSeconds: e.RetryAfterSeconds}
}

// Headers are the response headers (Retry-After when known).
func (e *Error) Headers() map[string]string {
	if e.RetryAfterSeconds == 0 {
		return map[string]string{}
	}
	return map[string]string{"Retry-After": strconv.Itoa(e.RetryAfterSeconds)}
}

type nullSolution struct{}

// NullSolution marks a solution that is present but JSON null (it is verified,
// and refused as malformed). The zero value of Request.Solution, nil, means no
// solution was sent.
var NullSolution any = nullSolution{}

// Request is one attempt at a protected action.
type Request struct {
	Action string
	// Keys are the address, and the account / subject when the action has one.
	Keys    risk.Keys
	Signals *risk.ClientSignals
	// UserAgent is the client's user agent ("" when absent).
	UserAgent string
	// Solution is the solution object the browser sent (the kelid-solved
	// payload), decoded JSON, untrusted. nil means none was sent.
	Solution any
	// Cost is how many costly actions this attempt represents (an SMS to send =
	// 1). A clearance only covers CostlyBudget of them. Default 0.
	Cost float64
	// MinLevel: never ask for less than this, whatever the score says (e.g.
	// captcha before sending an SMS). Checkbox needs the checkbox level enabled
	// on Kelid; without it captcha is asked. Empty, LevelPow, LevelCheckbox or LevelCaptcha.
	MinLevel risk.Level
}

// Result is a request that was let through.
type Result struct {
	// Level was required before the attempt was let through (allow, or a level
	// that was satisfied).
	Level      risk.Level
	Assessment risk.Assessment
	// Cleared: a solved-puzzle clearance replaced the puzzle.
	Cleared bool
}

// OutOfBandRequest is what PassOutOfBand needs: the account is required (it is
// what the limits count on).
type OutOfBandRequest struct {
	Action  string
	IP      string
	Account string
	Signals *risk.ClientSignals
}

// ChallengeRequest asks the gate for a challenge.
type ChallengeRequest struct {
	Action   string
	IP       string
	DeviceID string // "" is none
	Avoid    wire.Type
	// Level defaults to captcha.
	Level wire.Level
	// Accessible requests an accessible non-visual challenge (when enabled on Kelid).
	Accessible bool
	// UserAgent should be passed for checkbox challenges: a solution that arrives
	// with another one (or from another network prefix) is answered with a puzzle.
	UserAgent string
}

// Limits are limits on issuing challenges (puzzle harvesting protection).
type Limits struct {
	PerIP       ratelimit.Rule
	PerIPPrefix ratelimit.Rule
	PerDevice   ratelimit.Rule
}

// DefaultLimits are 20 per minute per IP, 100 per minute per /24 (or /48), 20
// per minute per device.
var DefaultLimits = Limits{
	PerIP:       ratelimit.Rule{Limit: 20, WindowSeconds: 60},
	PerIPPrefix: ratelimit.Rule{Limit: 100, WindowSeconds: 60},
	PerDevice:   ratelimit.Rule{Limit: 20, WindowSeconds: 60},
}

// Options configures a Gate.
type Options struct {
	Kelid     *kelid.Kelid
	Risk      *risk.Risk
	Store     store.Store
	Clearance *clearance.Clearance
	// ChallengeLimits overrides DefaultLimits; a zero rule keeps its default.
	ChallengeLimits *Limits
	// NoChallengeLimits switches the issuing limits off (the accessible limit stays).
	NoChallengeLimits bool
	Clock             func() time.Time
	OnError           func(error)
}

// Rule names of the limiter.
const (
	ruleIP         = "challenge:ip"
	rulePrefix     = "challenge:prefix"
	ruleDevice     = "challenge:device"
	ruleAccIP      = "challenge:accessible-ip"
	ruleAccDevice  = "challenge:accessible-device"
	ruleOOBAccount = "oob:account"
	ruleOOBIP      = "oob:ip"
)

const (
	powScaleWindowMs = 15 * 60_000
	// The accessible (non-visual text) challenge is easier for a machine than a
	// puzzle and the client chooses it, so it is always rate limited and costs
	// more proof of work: an attacker cannot just pick it to skip the picture.
	accessiblePowFactor = 4
	// Checkbox escalations (a doubtful checkbox answered with a puzzle) tolerated
	// per device and per address: beyond them a new checkbox challenge is a
	// puzzle straight away.
	escalationLimit    = 3
	escalationWindowMs = 15 * 60_000
	oobPassTTLSeconds  = 300
)

var (
	accessibleLimit = ratelimit.Rule{Limit: 5, WindowSeconds: 15 * 60}
	oobLimit        = ratelimit.Rule{Limit: 3, WindowSeconds: 3600}
)

// Gate is the entry point. It is safe for concurrent use.
type Gate struct {
	kelid     *kelid.Kelid
	risk      *risk.Risk
	store     store.Store
	clearance *clearance.Clearance
	limiter   *ratelimit.Limiter
	limited   bool
	clock     func() time.Time
	onError   func(error)
}

func sha(v string) string {
	sum := sha256.Sum256([]byte(v))
	return hex.EncodeToString(sum[:])[:24]
}

// New validates the options and returns a Gate.
func New(o Options) (*Gate, error) {
	if o.Kelid == nil || o.Risk == nil || o.Store == nil {
		return nil, kerr.Configf("gate needs a Kelid, a Risk and a Store")
	}
	if o.Kelid.CheckboxEnabled() {
		c := o.Risk.Config()
		if !(c.Thresholds.Pow < c.Checkbox.Threshold && c.Checkbox.Threshold < c.Thresholds.Captcha) {
			return nil, kerr.Configf("risk checkbox.threshold must lie between thresholds.pow and thresholds.captcha")
		}
	}
	limits := DefaultLimits
	if l := o.ChallengeLimits; l != nil {
		if l.PerIP.Limit > 0 {
			limits.PerIP = l.PerIP
		}
		if l.PerIPPrefix.Limit > 0 {
			limits.PerIPPrefix = l.PerIPPrefix
		}
		if l.PerDevice.Limit > 0 {
			limits.PerDevice = l.PerDevice
		}
	}
	g := &Gate{kelid: o.Kelid, risk: o.Risk, store: o.Store, clearance: o.Clearance, limited: !o.NoChallengeLimits, clock: o.Clock, onError: o.OnError}
	if g.clock == nil {
		g.clock = time.Now
	}
	var err error
	g.limiter, err = ratelimit.New(ratelimit.Options{
		Store: o.Store, Clock: o.Clock, OnError: o.OnError,
		Rules: map[string]ratelimit.Rule{
			ruleIP: limits.PerIP, rulePrefix: limits.PerIPPrefix, ruleDevice: limits.PerDevice,
			ruleAccIP: accessibleLimit, ruleAccDevice: accessibleLimit, ruleOOBAccount: oobLimit, ruleOOBIP: oobLimit,
		},
	})
	if err != nil {
		return nil, kerr.Configf("%v", err)
	}
	return g, nil
}

// Kelid returns the underlying Kelid.
func (g *Gate) Kelid() *kelid.Kelid { return g.kelid }

// Risk returns the underlying risk engine.
func (g *Gate) Risk() *risk.Risk { return g.risk }

// Limiter returns the limiter used for issuing and out-of-band limits.
func (g *Gate) Limiter() *ratelimit.Limiter { return g.limiter }

func (g *Gate) report(err error) {
	if g.onError != nil {
		g.onError(err)
	}
}

func (g *Gate) scopeOf(r Request) clearance.Scope {
	s := clearance.Scope{Action: r.Action, IP: r.Keys.IP, Subject: r.Keys.Subject, Account: r.Keys.Account}
	if r.Signals != nil {
		s.DeviceID = r.Signals.DeviceID
	}
	return s
}

// bindOf: a challenge is bound to the device, or to the address when there is none.
func bindOf(ip string, deviceID *string) string {
	if deviceID != nil {
		return "dev:" + *deviceID
	}
	return "ip:" + ip
}

func deviceOf(s *risk.ClientSignals) *string {
	if s == nil {
		return nil
	}
	return s.DeviceID
}

// softContextOf are the parts of a request a checkbox answer must still match
// when it arrives.
func softContextOf(ip, userAgent string) []string {
	return []string{ipprefix.Of(ip), jsstr.Slice16(userAgent, 512)}
}

func escalationKeys(ip string, deviceID *string) []string {
	keys := []string{"esc:ip:" + sha(ip)}
	if deviceID != nil {
		keys = append(keys, "esc:dev:"+sha(*deviceID))
	}
	return keys
}

// escalationsReached: escalations of this address or device in the window; a
// store error counts as "too many" (stricter).
func (g *Gate) escalationsReached(ctx context.Context, ip string, deviceID *string) bool {
	since := g.clock().UnixMilli() - escalationWindowMs
	most := 0
	for _, key := range escalationKeys(ip, deviceID) {
		n, err := g.store.WindowCount(ctx, key, since)
		if err != nil {
			g.report(err)
			return true
		}
		most = max(most, n)
	}
	return most >= escalationLimit
}

func (g *Gate) recordEscalation(ctx context.Context, ip string, deviceID *string) {
	now := g.clock().UnixMilli()
	for _, key := range escalationKeys(ip, deviceID) {
		if err := g.store.WindowAdd(ctx, key, now, escalationWindowMs+60_000, 20); err != nil {
			g.report(err)
			return
		}
	}
}

func oobKey(action, bind, account string) string {
	return "oob:pass:" + sha(action+"\x00"+bind+"\x00"+jsstr.Canonical(account))
}

// scalePow is the adaptive proof of work: the work grows with the failures of
// this address and device in the last 15 minutes (x2 per 2 failures, at most x8)
// and triples while the deployment is under attack. Best effort: a store error
// leaves the base difficulty (never blocks issuing). It returns 0 for "keep the
// configured difficulty".
func (g *Gate) scalePow(ctx context.Context, r ChallengeRequest) int {
	base := g.kelid.PoWDifficulty()
	if base == 0 {
		return 0
	}
	factor := 1.0
	if r.Accessible {
		factor = accessiblePowFactor
	}
	if g.risk.IsUnderAttack(ctx) {
		factor *= 3
	}
	rctx := risk.Context{}
	if r.DeviceID != "" {
		rctx.Signals = &risk.ClientSignals{DeviceID: &r.DeviceID}
	}
	failures, err := g.risk.FailuresSince(ctx, risk.Keys{IP: r.IP}, rctx, g.clock().UnixMilli()-powScaleWindowMs)
	if err != nil {
		g.report(err)
	} else {
		factor *= math.Min(8, math.Pow(2, math.Floor(float64(failures)/2)))
	}
	// The scaled work is capped at pow.AdaptiveMax so a slow phone still finishes
	// within the client's time budget; a higher configured base is never lowered.
	if factor == 1 {
		return 0
	}
	return int(math.Max(float64(base), math.Min(pow.AdaptiveMax, float64(base)*factor)))
}

// Enforce is the call an endpoint makes first: it assesses the attempt; when the
// score demands a challenge it accepts the request only with a valid solution
// (otherwise it returns a challenge_required Error); when it demands a block it
// returns a blocked Error (429 + Retry-After). Store outages fail closed
// (unavailable, 503) when a solution has to be checked. Afterwards report the
// result with RecordOutcome.
func (g *Gate) Enforce(ctx context.Context, r Request) (Result, error) {
	rctx := risk.Context{Signals: r.Signals, UserAgent: r.UserAgent}
	assessment := g.risk.Assess(ctx, r.Action, r.Keys, rctx)
	level := assessment.Level
	// The checkbox band sits inside the pow band (and only exists when it is enabled).
	if g.kelid.CheckboxEnabled() && level == risk.LevelPow && float64(assessment.Score) >= g.risk.Config().Checkbox.Threshold {
		level = risk.LevelCheckbox
	}
	// Without the checkbox level the closest stricter one is the puzzle.
	minLevel := r.MinLevel
	if minLevel == risk.LevelCheckbox && !g.kelid.CheckboxEnabled() {
		minLevel = risk.LevelCaptcha
	}
	if minLevel != "" && level != risk.LevelBlock && minLevel.Order() > level.Order() {
		level = minLevel
	}
	// Without proof of work there is no invisible level.
	if level == risk.LevelPow && !g.kelid.PoWEnabled() {
		level = risk.LevelAllow
	}
	scope := g.scopeOf(r)

	if level == risk.LevelAllow {
		return Result{Level: level, Assessment: assessment}, nil
	}
	if level == risk.LevelBlock {
		// Block always wins, and a clearance does not outlive it.
		if g.clearance != nil {
			g.clearance.Revoke(ctx, scope, clearance.EndBlock)
		}
		return Result{}, &Error{Code: Blocked, RetryAfterSeconds: int(g.risk.Config().BlockRetryAfterSeconds)}
	}

	// A puzzle solved recently, with nothing suspicious since, waives the next one
	// (not the pow). It waives the checkbox too: a puzzle is the stronger proof.
	if (level == risk.LevelCaptcha || level == risk.LevelCheckbox) && r.Solution == nil && g.clearance != nil &&
		g.clearance.Check(ctx, scope, clearance.FromRisk(assessment), r.Cost) {
		return Result{Level: level, Assessment: assessment, Cleared: true}, nil
	}

	deviceID := deviceOf(r.Signals)
	// An escalation is not a failure: nothing is counted against the caller, a puzzle follows.
	escalate := func() (Result, error) {
		g.recordEscalation(ctx, r.Keys.IP, deviceID)
		return Result{}, &Error{Code: ChallengeRequired, Level: wire.LevelCaptcha, Action: r.Action}
	}

	if r.Solution == nil {
		if (level == risk.LevelPow || level == risk.LevelCheckbox) && r.Keys.Account != "" {
			// The out-of-band pass of this exact action, device and account (single use).
			_, used, err := g.store.GetDel(ctx, oobKey(r.Action, bindOf(r.Keys.IP, deviceID), r.Keys.Account))
			if err != nil {
				g.report(err)
			} else if used {
				return Result{Level: level, Assessment: assessment}, nil
			}
		}
		// Too many doubtful checkboxes recently: do not offer another one.
		ask := wire.Level(level)
		if level == risk.LevelCheckbox && g.escalationsReached(ctx, r.Keys.IP, deviceID) {
			ask = wire.LevelCaptcha
		}
		return Result{}, &Error{Code: ChallengeRequired, Level: ask, Action: r.Action}
	}

	solution := r.Solution
	if _, isNull := solution.(nullSolution); isNull {
		solution = nil
	}
	verdict, err := g.kelid.Verify(ctx, solution, kelid.VerifyContext{
		Action:      r.Action,
		BindTo:      bindOf(r.Keys.IP, deviceID),
		Required:    wire.Level(level),
		SoftContext: softContextOf(r.Keys.IP, r.UserAgent),
	})
	if err != nil {
		g.report(err)
		return Result{}, &Error{Code: Unavailable, RetryAfterSeconds: 5}
	}
	if !verdict.OK && verdict.Reason == wire.ReasonEscalate {
		return escalate()
	}
	if !verdict.OK {
		// A judged failure (wrong answer, bad PoW or trace) feeds the risk engine to
		// bound guessers; expired was never judged so it does not penalise the caller.
		if verdict.Reason == wire.ReasonInvalid {
			g.risk.RecordOutcome(ctx, r.Action, r.Keys, risk.Failure, risk.Context{Signals: r.Signals})
		}
		return Result{}, &Error{Code: ChallengeRequired, Level: wire.Level(level), Action: r.Action, Reason: verdict.Reason}
	}
	if verdict.Proof.Level() == wire.LevelCheckbox {
		// A valid checkbox that is still doubtful becomes a puzzle: an untrusted-event
		// or degraded-store or attack-time pass is not enough, and neither is an
		// unobserved (keyboard, touch) activation while the score is already high.
		// Nothing says which.
		cb := g.risk.Config().Checkbox
		sg := r.Signals
		isTrue := func(b *bool) bool { return b != nil && *b }
		if sg != nil && (isTrue(sg.Untrusted) || isTrue(sg.Webdriver) || isTrue(sg.Tampered) || isTrue(sg.Hidden)) ||
			assessment.Degraded || assessment.UnderAttack ||
			(verdict.Proof.Input() != wire.InputPointer && float64(assessment.Score) >= cb.Threshold+cb.AssistedMargin) {
			return escalate()
		}
	}
	// Only a solved puzzle earns a clearance; a checkbox pass never does.
	if level == risk.LevelCaptcha || (level == risk.LevelCheckbox && verdict.Proof.Level() == wire.LevelCaptcha) {
		if g.clearance != nil {
			g.clearance.Grant(ctx, verdict.Proof, scope, clearance.FromRisk(assessment), r.Cost)
		}
	}
	return Result{Level: level, Assessment: assessment}, nil
}

// RecordOutcome reports how the attempt ended (feeds the risk counters). It
// never fails.
func (g *Gate) RecordOutcome(ctx context.Context, r Request, outcome risk.Outcome) {
	g.risk.RecordOutcome(ctx, r.Action, r.Keys, outcome, risk.Context{Signals: r.Signals})
}

// PassOutOfBand is the accessibility alternative to the puzzle and the checkbox
// (WCAG 2.2 SC 3.3.8): for a person who cannot solve them and has just proven
// control of a channel you own (an SMS or e-mail code YOU sent and checked).
// Kelid cannot send or check a code itself: call this ONLY after your own
// out-of-band verification succeeded, never on a client's say-so.
//
// It leaves a single-use pass (5 minutes) for this action, this device (or
// address when there is no device id) and this account: the next Enforce of
// exactly that, asking for the pow or checkbox level and carrying no solution,
// is let through. It never covers a captcha level (a high score, MinLevel
// captcha) and is not a clearance. Rate limited to 3 per hour per account and
// per address (rate_limited otherwise). It returns a proof equivalent to a
// checkbox pass.
func (g *Gate) PassOutOfBand(ctx context.Context, r OutOfBandRequest) (*kelid.Proof, error) {
	if r.Action == "" || jsstr.Len16(r.Action) > 128 {
		return nil, kerr.Configf("action must be a non-empty string of at most 128 characters")
	}
	if r.IP == "" || jsstr.Trim(r.Account) == "" || jsstr.Len16(r.Account) > 256 {
		return nil, kerr.Configf("passOutOfBand needs the client address and the account")
	}
	res, err := g.limiter.ConsumeAll(ctx, []ratelimit.Pair{{Rule: ruleOOBAccount, Key: jsstr.Canonical(r.Account)}, {Rule: ruleOOBIP, Key: r.IP}})
	if err != nil {
		return nil, fmt.Errorf("gate: out-of-band limit: %w", err)
	}
	if !res.Allowed {
		return nil, &Error{Code: RateLimited, RetryAfterSeconds: res.RetryAfterSeconds}
	}
	bind := bindOf(r.IP, deviceOf(r.Signals))
	if _, err := g.store.Set(ctx, oobKey(r.Action, bind, r.Account), "1", oobPassTTLSeconds, false); err != nil {
		g.report(err)
		return nil, &Error{Code: Unavailable, RetryAfterSeconds: 5}
	}
	return proof.Mint(r.Action, wire.LevelCheckbox, "", bind, g.clock(), false, ""), nil
}

// Challenge issues a challenge, rate limited per IP, network prefix and device.
// Errors are *Error (rate_limited, unavailable) or a *kerr.Error with code
// Config for a bad request.
func (g *Gate) Challenge(ctx context.Context, r ChallengeRequest) (*kelid.Challenge, error) {
	if g.limited {
		res, err := g.limiter.ConsumeAll(ctx, []ratelimit.Pair{{Rule: ruleIP, Key: r.IP}, {Rule: rulePrefix, Key: ipprefix.Of(r.IP)}, {Rule: ruleDevice, Key: r.DeviceID}})
		if err != nil {
			return nil, fmt.Errorf("gate: challenge limit: %w", err)
		}
		if !res.Allowed {
			return nil, &Error{Code: RateLimited, RetryAfterSeconds: res.RetryAfterSeconds}
		}
	}
	if r.Accessible {
		res, err := g.limiter.ConsumeAll(ctx, []ratelimit.Pair{{Rule: ruleAccIP, Key: r.IP}, {Rule: ruleAccDevice, Key: r.DeviceID}})
		if err != nil {
			return nil, fmt.Errorf("gate: challenge limit: %w", err)
		}
		if !res.Allowed {
			return nil, &Error{Code: RateLimited, RetryAfterSeconds: res.RetryAfterSeconds}
		}
	}
	var device *string
	if r.DeviceID != "" {
		device = &r.DeviceID
	}
	level := r.Level
	if level == wire.LevelCheckbox && g.kelid.CheckboxEnabled() && g.escalationsReached(ctx, r.IP, device) {
		level = wire.LevelCaptcha
	}
	issue := kelid.IssueRequest{
		Action: r.Action, BindTo: bindOf(r.IP, device), Avoid: r.Avoid, Level: level, Accessible: r.Accessible,
		PowDifficulty: g.scalePow(ctx, r),
	}
	if level == wire.LevelCheckbox {
		issue.SoftContext = softContextOf(r.IP, r.UserAgent)
	}
	c, err := g.kelid.Issue(ctx, issue)
	if err != nil {
		var ke *kerr.Error
		if errors.As(err, &ke) && ke.Code == kerr.Config {
			return nil, err
		}
		g.report(err)
		retry := 5
		code := Unavailable
		if ke != nil {
			if ke.RetryAfterSeconds > 0 {
				retry = ke.RetryAfterSeconds
			}
			if ke.Code == kerr.Busy {
				code = RateLimited
			}
		}
		return nil, &Error{Code: code, RetryAfterSeconds: retry}
	}
	return c, nil
}
