// Package clearance is the solve clearance: after a correct puzzle the device
// may skip the puzzle of the same action family for a while, instead of seeing
// one on every attempt. The invisible proof of work is not waived. It is a port
// of packages/kelid/src/clearance.ts.
//
// The record is keyed by action family + device + network prefix (/24, /48) +
// subject; it stores the grant time and the risk score at that time and is not
// consumed by use. Every Check ends it (deletes it, so the next attempt needs a
// new puzzle) when something suspicious happened since: new failures, a score
// rise, attack mode, automation signals, or the costly-action budget being used
// up. With the store degraded a clearance is not honoured (fail safe, nothing is
// deleted).
//
// Races: a grant is one INCR (its generation) and one SET (concurrent grants:
// last wins, both valid, each with its own budget); the budget is an atomic
// INCR, so of N concurrent costly actions exactly the budget pass; a revoke is
// one DEL.
package clearance

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"math"
	"slices"
	"strconv"
	"time"

	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/internal/jsstr"
	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/ipprefix"
	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/kelid"
	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/risk"
	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/store"
	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/wire"
)

// Scope says who a clearance belongs to. DeviceID is required: without a device
// there is no clearance.
type Scope struct {
	Action   string
	IP       string
	DeviceID *string
	// Subject is the username / phone number the action is about, when it has
	// one (part of the key).
	Subject string
	// Account is what failures are counted against (not part of the key).
	Account string
}

// EndReason is why a clearance ended.
type EndReason string

// End reasons.
const (
	EndAutomation EndReason = "automation"
	EndAttackMode EndReason = "attack-mode"
	EndScoreRise  EndReason = "score-rise"
	EndNewFailure EndReason = "new-failures"
	EndBudget     EndReason = "budget"
	EndBlock      EndReason = "block"
	EndManual     EndReason = "manual"
)

// Assessment is the part of a risk assessment a clearance looks at.
type Assessment struct {
	Score       float64
	UnderAttack bool
	Reasons     []string
	Degraded    bool
}

// FromRisk adapts a risk assessment.
func FromRisk(a risk.Assessment) Assessment {
	return Assessment{Score: float64(a.Score), UnderAttack: a.UnderAttack, Reasons: a.Reasons, Degraded: a.Degraded}
}

// Options configures a Clearance.
type Options struct {
	Store store.Store
	// Risk is used to see whether anything suspicious happened since the grant.
	Risk *risk.Risk
	// TTL is how long a solved puzzle stays valid. 0 means 30 minutes;
	// negative switches clearances off.
	TTL time.Duration
	// CostlyBudget is the number of costly actions (an SMS, an email, a payment)
	// a clearance may cover. The puzzle that earned it counts as the first one;
	// when the budget is used up the next costly action needs a new puzzle.
	// Cheap actions (cost 0) are not limited. 0 means 3.
	CostlyBudget int
	// Family maps an action to its family; a puzzle solved for one action clears
	// the whole family. Default: the action itself.
	Family func(action string) string
	// MaxNewFailures is the new failures (account/device/address) since the
	// grant that end the clearance. 0 means 2; negative means 0.
	MaxNewFailures int
	// ScoreMargin: a score this many points above the score at grant time ends
	// the clearance. 0 means 25; negative means 0.
	ScoreMargin float64
	Clock       func() time.Time
	OnError     func(error)
}

// Clearance grants, checks and revokes clearances. Safe for concurrent use.
type Clearance struct {
	store          store.Store
	risk           *risk.Risk
	ttl            int
	budget         int
	maxNewFailures int
	scoreMargin    float64
	family         func(string) string
	clock          func() time.Time
	onError        func(error)
}

type stored struct {
	GrantedAtMs int64 `json:"grantedAtMs"`
	// Gen is the unique generation of the grant (an atomic counter per scope),
	// so two grants in the same millisecond never share a budget. Absent in
	// older records: their budget stays keyed by GrantedAtMs alone.
	Gen         *int64  `json:"gen,omitempty"`
	Score       float64 `json:"score"`
	UnderAttack bool    `json:"underAttack"`
}

// automationReasons are signals that name a script rather than a person; a
// clearance never survives them.
var automationReasons = []string{"webdriver", "untrusted", "tampered", "automationUserAgent", "missingJs", "fastFill"}

// New returns a Clearance.
func New(o Options) *Clearance {
	c := &Clearance{store: o.Store, risk: o.Risk, family: o.Family, clock: o.Clock, onError: o.OnError,
		budget: o.CostlyBudget, maxNewFailures: o.MaxNewFailures, scoreMargin: o.ScoreMargin}
	switch {
	case o.TTL == 0:
		c.ttl = 1800
	case o.TTL > 0:
		c.ttl = int(o.TTL / time.Second)
	}
	if c.budget == 0 {
		c.budget = 3
	}
	if c.maxNewFailures == 0 {
		c.maxNewFailures = 2
	} else if c.maxNewFailures < 0 {
		c.maxNewFailures = 0
	}
	if c.scoreMargin == 0 {
		c.scoreMargin = 25
	} else if c.scoreMargin < 0 {
		c.scoreMargin = 0
	}
	if c.clock == nil {
		c.clock = time.Now
	}
	if c.family == nil {
		c.family = func(a string) string { return a }
	}
	return c
}

// Enabled reports whether clearances are switched on.
func (c *Clearance) Enabled() bool { return c.ttl > 0 }

func (c *Clearance) report(err error) {
	if c.onError != nil {
		c.onError(err)
	}
}

func hash(v string) string {
	sum := sha256.Sum256([]byte(v))
	return hex.EncodeToString(sum[:])[:24]
}

func (c *Clearance) keyOf(s Scope) (string, bool) {
	if s.DeviceID == nil {
		return "", false
	}
	subject := "-"
	if s.Subject != "" {
		subject = jsstr.Lower(jsstr.Trim(s.Subject))
	}
	return "clear:" + hash(c.family(s.Action)+"\x00"+*s.DeviceID+"\x00"+ipprefix.Of(s.IP)+"\x00"+subject), true
}

func isAutomated(reasons []string) bool {
	return slices.ContainsFunc(reasons, func(r string) bool { return slices.Contains(automationReasons, r) })
}

func (c *Clearance) riskArgs(s Scope) (risk.Keys, risk.Context) {
	ctx := risk.Context{}
	if s.DeviceID != nil {
		ctx.Signals = &risk.ClientSignals{DeviceID: s.DeviceID}
	}
	return risk.Keys{IP: s.IP, Account: s.Account, Subject: s.Subject}, ctx
}

func (c *Clearance) revokeKey(ctx context.Context, key string) {
	if _, err := c.store.Del(ctx, key); err != nil {
		c.report(fmt.Errorf("clearance: revoke: %w", err))
	}
}

func budgetKey(key string, s stored) string {
	k := key + ":budget:" + strconv.FormatInt(s.GrantedAtMs, 10)
	if s.Gen != nil {
		k += ":" + strconv.FormatInt(*s.Gen, 10)
	}
	return k
}

// spend consumes cost from the budget of this grant; false when it would exceed
// it. cost may come from request data: a non-finite or huge value must neither
// pass for free (NaN) nor spin the loop; anything beyond the budget is refused
// after budget+1 units.
func (c *Clearance) spend(ctx context.Context, key string, s stored, cost float64) (bool, error) {
	if !(cost > 0) && !math.IsNaN(cost) {
		return true, nil
	}
	units := c.budget + 1
	if !math.IsNaN(cost) && !math.IsInf(cost, 0) {
		units = int(math.Min(math.Ceil(cost), float64(c.budget+1)))
	}
	var used int64
	for range units {
		var err error
		if used, err = c.store.Incr(ctx, budgetKey(key, s), c.ttl+60); err != nil {
			return false, err
		}
	}
	return used <= int64(c.budget), nil
}

// Grant remembers that this device solved a puzzle. It needs a Proof (only a
// verified answer yields one) and never returns an error. It returns false when
// no clearance was granted (disabled, no device, automation signals, a proof
// that is not a solved non-accessible puzzle, store error). The proof's own use
// counts cost costly actions.
func (c *Clearance) Grant(ctx context.Context, p *kelid.Proof, scope Scope, a Assessment, cost float64) bool {
	if !p.Verified() || p.Level() != wire.LevelCaptcha || p.Accessible() {
		return false
	}
	key, ok := c.keyOf(scope)
	if !ok || c.ttl <= 0 || a.Degraded {
		return false
	}
	// A script that solves puzzles gains nothing from a clearance.
	if isAutomated(a.Reasons) {
		return false
	}
	// One atomic counter per scope: the grant's unique generation.
	gen, err := c.store.Incr(ctx, key+":gen", c.ttl+60)
	if err == nil {
		s := stored{GrantedAtMs: c.clock().UnixMilli(), Gen: &gen, Score: a.Score, UnderAttack: a.UnderAttack}
		var data []byte
		if data, err = json.Marshal(s); err == nil {
			if _, err = c.store.Set(ctx, key, string(data), c.ttl, false); err == nil && cost > 0 {
				// The puzzle just solved covers the action it was solved for.
				_, err = c.spend(ctx, key, s, cost)
			}
		}
	}
	if err != nil {
		c.report(fmt.Errorf("clearance: grant: %w", err))
		return false
	}
	return true
}

// Check reports whether there is a valid clearance for this attempt. cost is the
// number of costly actions the attempt represents (0 for an ordinary one). It
// ends the clearance (and answers false) when something suspicious happened
// since the grant or the budget is used up.
func (c *Clearance) Check(ctx context.Context, scope Scope, a Assessment, cost float64) bool {
	key, ok := c.keyOf(scope)
	if !ok || c.ttl <= 0 || a.Degraded {
		return false
	}
	raw, found, err := c.store.Get(ctx, key)
	if err != nil {
		c.report(fmt.Errorf("clearance: read: %w", err))
		return false
	}
	if !found {
		return false
	}
	var s stored
	if err := json.Unmarshal([]byte(raw), &s); err != nil {
		c.report(fmt.Errorf("clearance: decode: %w", err))
		return false
	}
	var ended EndReason
	switch {
	case isAutomated(a.Reasons):
		ended = EndAutomation
	case a.UnderAttack && !s.UnderAttack:
		ended = EndAttackMode
	case a.Score-s.Score > c.scoreMargin:
		ended = EndScoreRise
	case c.risk != nil:
		keys, rctx := c.riskArgs(scope)
		failures, err := c.risk.FailuresSince(ctx, keys, rctx, s.GrantedAtMs)
		if err != nil {
			// Cannot tell whether new failures happened: do not honour the clearance this time.
			c.report(err)
			return false
		}
		if failures > c.maxNewFailures {
			ended = EndNewFailure
		}
	}
	if ended == "" {
		within, err := c.spend(ctx, key, s, cost)
		if err != nil {
			c.report(fmt.Errorf("clearance: spend: %w", err))
			return false
		}
		if !within {
			ended = EndBudget
		}
	}
	if ended != "" {
		c.revokeKey(ctx, key)
		return false
	}
	return true
}

// Revoke ends the clearance of this scope (a block, a password change, a
// logout). Store errors are reported to OnError, never returned.
func (c *Clearance) Revoke(ctx context.Context, scope Scope, _ EndReason) {
	if key, ok := c.keyOf(scope); ok {
		c.revokeKey(ctx, key)
	}
}
