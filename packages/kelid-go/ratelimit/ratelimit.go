// Package ratelimit is a sliding-window rate limiter on the Kelid store, a
// port of packages/kelid/src/rate-limit.ts. Keys are hashed before they are
// stored, so the store holds no raw addresses or identifiers.
package ratelimit

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"math"
	"time"

	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/ipprefix"
	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/store"
)

// Rule allows at most Limit events per sliding window of WindowSeconds.
type Rule struct {
	Limit         int
	WindowSeconds int
}

// StoreError is what to do when the store fails.
type StoreError int

// Store failure policies.
const (
	// Deny (the default) fails safe: the event is refused.
	Deny StoreError = iota
	// Allow prefers availability over protection.
	Allow
)

// Result is the outcome of a consume.
type Result struct {
	Allowed bool
	// RetryAfterSeconds is how long until one more event is allowed (0 when allowed).
	RetryAfterSeconds int
	// Remaining is the number of events left in the current window (+Inf when
	// ConsumeAll had nothing to count).
	Remaining float64
	// Rule is the rule that decided.
	Rule string
}

// Pair is one (rule, key) of ConsumeAll. An empty Key is skipped.
type Pair struct {
	Rule string
	Key  string
}

// ErrUnknownRule is returned for a rule name that was not configured.
var ErrUnknownRule = errors.New("ratelimit: unknown rule")

// Options configures a Limiter.
type Options struct {
	Store store.Store
	// Rules are the named rules, e.g. "sms:ip": {Limit: 5, WindowSeconds: 3600}.
	Rules map[string]Rule
	// OnStoreError is the policy when the store fails (default Deny). Either
	// way Consume does not return an error for it.
	OnStoreError StoreError
	// Clock is the time source (tests). Default time.Now.
	Clock func() time.Time
	// OnError receives store errors (logging).
	OnError func(error)
}

// Limiter is a rate limiter. It is safe for concurrent use.
type Limiter struct {
	store   store.Store
	rules   map[string]Rule
	onStore StoreError
	clock   func() time.Time
	onError func(error)
}

// New validates the rules and returns a Limiter.
func New(o Options) (*Limiter, error) {
	for name, r := range o.Rules {
		if r.Limit < 1 || r.WindowSeconds < 1 {
			return nil, fmt.Errorf("rate limit rule %q needs limit >= 1 and windowSeconds >= 1", name)
		}
	}
	l := &Limiter{store: o.Store, rules: o.Rules, onStore: o.OnStoreError, clock: o.Clock, onError: o.OnError}
	if l.clock == nil {
		l.clock = time.Now
	}
	return l, nil
}

// Consume counts one event of rule for key (an IP, a device id, an account,
// ...) unless the window is full. It is atomic across processes when the store
// is shared. Refused events are not counted, so a client that keeps hammering
// does not extend its own lock-out. The error is only ErrUnknownRule.
func (l *Limiter) Consume(ctx context.Context, rule, key string) (Result, error) {
	r, ok := l.rules[rule]
	if !ok {
		return Result{}, fmt.Errorf("%w %q", ErrUnknownRule, rule)
	}
	res, err := l.store.WindowHit(ctx, "rl:"+rule+":"+hash(key), l.clock().UnixMilli(), int64(r.WindowSeconds)*1000, r.Limit)
	if err != nil {
		if l.onError != nil {
			l.onError(err)
		}
		allow := l.onStore == Allow
		retry := min(30, r.WindowSeconds)
		if allow {
			retry = 0
		}
		return Result{Allowed: allow, RetryAfterSeconds: retry, Rule: rule}, nil
	}
	out := Result{Allowed: res.Allowed, Remaining: float64(max(0, r.Limit-res.Count)), Rule: rule}
	if !res.Allowed {
		out.RetryAfterSeconds = int(max(1, math.Ceil(float64(res.RetryAfterMs)/1000)))
	}
	return out, nil
}

// ConsumeAll consumes every pair in order and stops at the first refusal.
func (l *Limiter) ConsumeAll(ctx context.Context, pairs []Pair) (Result, error) {
	last := Result{Allowed: true, Remaining: math.Inf(1)}
	for _, p := range pairs {
		if p.Key == "" {
			continue
		}
		var err error
		if last, err = l.Consume(ctx, p.Rule, p.Key); err != nil || !last.Allowed {
			return last, err
		}
	}
	return last, nil
}

// RequestKeys are the dimensions of a request a limit can be keyed on. An
// empty field is absent.
type RequestKeys struct {
	IP      string
	Device  string
	Account string
}

// DimensionKeys returns the address, its /24 (IPv4) or /48 (IPv6) prefix, the
// device and the account as separate keys; absent dimensions are left out.
func DimensionKeys(k RequestKeys) map[string]string {
	out := map[string]string{}
	if k.IP != "" {
		out["ip"] = k.IP
		out["ipPrefix"] = ipprefix.Of(k.IP)
	}
	if k.Device != "" {
		out["device"] = k.Device
	}
	if k.Account != "" {
		out["account"] = k.Account
	}
	return out
}

func hash(value string) string {
	sum := sha256.Sum256([]byte(value))
	return hex.EncodeToString(sum[:])[:24]
}
