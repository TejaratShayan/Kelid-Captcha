// Package risk is the adaptive risk engine of Kelid: it turns recent behaviour
// around an action into a score and a level (allow, pow, captcha, block), see
// Config for the weights. It is a port of risk.ts, risk-score.ts and
// risk-config.ts.
//
// Store layout (all keys expire): failure windows per account, IP, /24 prefix
// and device; a velocity window per action and IP; sets of distinct subjects
// per IP and device; the known devices of an account; per-minute failure
// counters for the attack switch. Identifiers are hashed before they reach the
// store, and account and subject are canonicalised (NFKC, trimmed, lower-cased)
// so that respelling a name cannot dodge its own failure window.
package risk

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"math"
	"strconv"
	"time"

	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/internal/jsstr"
	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/ipprefix"
	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/store"
)

// Keys says who is acting. IP is required; the rest sharpens the picture when
// known (an empty string is absent).
type Keys struct {
	IP string
	// Account is the account being attacked or used (user id, or the username).
	Account string
	// Subject is what the client claims to try: username, phone number, ...
	// (enumeration detection).
	Subject string
}

// Context is the request context of an assessment.
type Context struct {
	Signals   *ClientSignals
	UserAgent string
}

// Outcome is how an attempt ended.
type Outcome string

// Outcomes.
const (
	Success Outcome = "success"
	Failure Outcome = "failure"
)

// Options configures a Risk.
type Options struct {
	Store store.Store
	// Config overrides the defaults; nil means DefaultConfig().
	Config *Config
	// Clock is the time source (tests). Default time.Now.
	Clock func() time.Time
	// OnError receives store errors (logging). Assessments never fail for store errors.
	OnError func(error)
}

const (
	minuteMs    = 60_000
	daySeconds  = 86_400
	window15m   = 15 * minuteMs
	window24h   = 24 * 60 * minuteMs
	deviceTTL   = 90 * daySeconds
	distinctCap = 1000
)

// Risk is the risk engine. It is safe for concurrent use.
type Risk struct {
	cfg     Config
	store   store.Store
	clock   func() time.Time
	onError func(error)
}

// New validates the configuration and returns the engine.
func New(o Options) (*Risk, error) {
	cfg := DefaultConfig()
	if o.Config != nil {
		cfg = *o.Config
	}
	if err := cfg.Validate(); err != nil {
		return nil, err
	}
	r := &Risk{cfg: cfg, store: o.Store, clock: o.Clock, onError: o.OnError}
	if r.clock == nil {
		r.clock = time.Now
	}
	return r, nil
}

// Config returns the effective configuration.
func (r *Risk) Config() Config { return r.cfg }

func (r *Risk) report(err error) {
	if r.onError != nil {
		r.onError(err)
	}
}

func hash(value string) string {
	sum := sha256.Sum256([]byte(value))
	return hex.EncodeToString(sum[:])[:24]
}

func (r *Risk) canonical(k Keys) Keys {
	k.Account = jsstr.Canonical(k.Account)
	k.Subject = jsstr.Canonical(k.Subject)
	return k
}

func deviceOf(c Context) string {
	if c.Signals != nil && c.Signals.DeviceID != nil {
		return *c.Signals.DeviceID
	}
	return ""
}

func hasDevice(c Context) bool { return c.Signals != nil && c.Signals.DeviceID != nil }

func clusterKey(timeMs int64) string { return "risk:cluster:" + strconv.FormatInt(timeMs/minuteMs, 10) }

// failureKeys are the failure windows one failed attempt is counted in.
func failureKeys(k Keys, device *string) []string {
	var out []string
	if k.Account != "" {
		out = append(out, "risk:fail:acct:"+hash(k.Account))
	}
	out = append(out, "risk:fail:ip:"+hash(k.IP), "risk:fail:prefix:"+hash(ipprefix.Of(k.IP)))
	if device != nil {
		out = append(out, "risk:fail:dev:"+hash(*device))
	}
	return out
}

// sumCluster adds the per-minute failure counters. A bucket that is not a
// finite non-negative number is corrupted (it can only come from outside this
// library): it counts as zero and is reported, so one bad bucket never turns
// the sum into NaN and silently disables attack mode.
func (r *Risk) sumCluster(items []string, found []bool) float64 {
	total := 0.0
	for i, item := range items {
		if !found[i] {
			continue
		}
		v, err := strconv.ParseFloat(item, 64)
		if err == nil && !math.IsNaN(v) && !math.IsInf(v, 0) && v >= 0 {
			total += v
		} else {
			r.report(errors.New("corrupted cluster failure counter"))
		}
	}
	return total
}

// snapshot reads the counters. This attempt counts towards velocity and the
// distinct-subject statistics. The calls are issued sequentially in a fixed order.
func (r *Risk) snapshot(ctx context.Context, action string, k Keys, c Context) (Snapshot, error) {
	var s Snapshot
	now := r.clock().UnixMilli()
	st := r.store
	velocityKey := "risk:vel:" + action + ":" + hash(k.IP)
	if err := st.WindowAdd(ctx, velocityKey, now, 2*minuteMs, 200); err != nil {
		return s, err
	}
	count := func(dim, id string, since int64) (float64, error) {
		n, err := st.WindowCount(ctx, "risk:fail:"+dim+":"+hash(id), since)
		return float64(n), err
	}
	var err error
	if k.Account != "" {
		if s.AccountFailures15m, err = count("acct", k.Account, now-window15m); err != nil {
			return s, err
		}
		if s.AccountFailures24h, err = count("acct", k.Account, now-window24h); err != nil {
			return s, err
		}
	}
	if s.IPFailures15m, err = count("ip", k.IP, now-window15m); err != nil {
		return s, err
	}
	if s.IPFailures24h, err = count("ip", k.IP, now-window24h); err != nil {
		return s, err
	}
	if s.IPPrefixFailures15m, err = count("prefix", ipprefix.Of(k.IP), now-window15m); err != nil {
		return s, err
	}
	if hasDevice(c) {
		if s.DeviceFailures15m, err = count("dev", deviceOf(c), now-window15m); err != nil {
			return s, err
		}
	}
	n, err := st.WindowCount(ctx, velocityKey, now-minuteMs)
	if err != nil {
		return s, err
	}
	s.IPVelocity1m = float64(n)
	distinct := func(dim, id string) (float64, error) {
		key := "risk:distinct:" + dim + ":" + hash(id)
		var n int
		var err error
		if k.Subject == "" {
			n, err = st.DistinctCount(ctx, key)
		} else {
			n, err = st.DistinctAdd(ctx, key, hash(k.Subject), daySeconds, distinctCap)
		}
		return float64(n), err
	}
	if s.DistinctSubjectsPerIP, err = distinct("ip", k.IP); err != nil {
		return s, err
	}
	if hasDevice(c) {
		if s.DistinctSubjectsPerDevice, err = distinct("dev", deviceOf(c)); err != nil {
			return s, err
		}
	}
	if k.Account != "" {
		devicesKey := "risk:devices:" + hash(k.Account)
		cnt, err := st.DistinctCount(ctx, devicesKey)
		if err != nil {
			return s, err
		}
		s.AccountHasDevices = cnt > 0
		if hasDevice(c) {
			if s.DeviceKnown, err = st.DistinctHas(ctx, devicesKey, hash(deviceOf(c))); err != nil {
				return s, err
			}
		}
	}
	cluster, err := r.readBuckets(ctx, now)
	if err != nil {
		return s, err
	}
	s.ClusterFailures = cluster
	return s, nil
}

func (r *Risk) readBuckets(ctx context.Context, now int64) (float64, error) {
	n := int(r.cfg.AttackMode.WindowMinutes)
	items := make([]string, n)
	found := make([]bool, n)
	for i := range n {
		v, ok, err := r.store.Get(ctx, clusterKey(now-int64(i)*minuteMs))
		if err != nil {
			return 0, err
		}
		items[i], found[i] = v, ok
	}
	return r.sumCluster(items, found), nil
}

// Assess scores the attempt and counts it (velocity and distinct-subject
// statistics include this request). Call it before doing the work and report
// the result with RecordOutcome. A store outage is not an error: the assessment
// is computed from the client signals alone, gets DegradedPenalty points
// (stricter) and is flagged Degraded.
func (r *Risk) Assess(ctx context.Context, action string, keys Keys, c Context) Assessment {
	keys = r.canonical(keys)
	var snap Snapshot
	degraded := false
	if s, err := r.snapshot(ctx, action, keys, c); err != nil {
		degraded = true
		r.report(fmt.Errorf("risk: read counters: %w", err))
	} else {
		snap = s
	}
	return Score(Input{Snapshot: snap, Signals: c.Signals, UserAgent: c.UserAgent, Degraded: degraded}, r.cfg)
}

// RecordOutcome reports how the attempt ended. A failure raises the future
// scores of the account, address, network prefix and device; a success forgets
// the failures counted against the account and remembers the device as trusted
// for it. Best effort: store errors are reported to OnError, never returned.
func (r *Risk) RecordOutcome(ctx context.Context, action string, keys Keys, outcome Outcome, c Context) {
	_ = action
	keys = r.canonical(keys)
	now := r.clock().UnixMilli()
	var errs []error
	if outcome == Failure {
		// The failure windows keep 24 h of history; counts above the cap add no score anyway.
		var device *string
		if hasDevice(c) {
			device = c.Signals.DeviceID
		}
		for _, key := range failureKeys(keys, device) {
			errs = append(errs, r.store.WindowAdd(ctx, key, now, window24h+minuteMs, int(r.cfg.MaxTrackedEntries)))
		}
		_, err := r.store.Incr(ctx, clusterKey(now), (int(r.cfg.AttackMode.WindowMinutes)+1)*60)
		errs = append(errs, err)
	} else if keys.Account != "" {
		// The legitimate owner got in: forget the failures counted against the
		// account and trust the device for it.
		_, err := r.store.Del(ctx, "risk:fail:acct:"+hash(keys.Account))
		errs = append(errs, err)
		if err == nil && hasDevice(c) {
			_, err = r.store.DistinctAdd(ctx, "risk:devices:"+hash(keys.Account), hash(deviceOf(c)), deviceTTL, int(r.cfg.MaxKnownDevices))
			errs = append(errs, err)
		}
	}
	if err := errors.Join(errs...); err != nil {
		r.report(fmt.Errorf("risk: record outcome: %w", err))
	}
}

// FailuresSince is the number of failed attempts counted against the account,
// device or address since sinceMs (Unix milliseconds): the largest of the three,
// because one failed attempt is counted in every dimension. Store errors are
// returned.
func (r *Risk) FailuresSince(ctx context.Context, keys Keys, c Context, sinceMs int64) (int, error) {
	keys = r.canonical(keys)
	best := 0
	dims := []struct{ dim, id string }{{"acct", keys.Account}, {"ip", keys.IP}}
	if hasDevice(c) {
		dims = append(dims, struct{ dim, id string }{"dev", deviceOf(c)})
	}
	for _, d := range dims {
		if d.dim == "acct" && d.id == "" {
			continue
		}
		n, err := r.store.WindowCount(ctx, "risk:fail:"+d.dim+":"+hash(d.id), sinceMs)
		if err != nil {
			return 0, fmt.Errorf("risk: count failures: %w", err)
		}
		best = max(best, n)
	}
	return best, nil
}

// IsUnderAttack reports whether cluster-wide failures in the attack window have
// crossed AttackMode.FailuresThreshold. A store error counts as "no".
func (r *Risk) IsUnderAttack(ctx context.Context) bool {
	total, err := r.readBuckets(ctx, r.clock().UnixMilli())
	return err == nil && total >= r.cfg.AttackMode.FailuresThreshold
}
