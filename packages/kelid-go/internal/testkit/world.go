package testkit

import (
	"encoding/json"
	"time"

	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/clearance"
	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/gate"
	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/kelid"
	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/ratelimit"
	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/risk"
	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/store"
)

// Secret is the secret of every test world (and of the vectors).
const Secret = "test-secret-of-sufficient-length-000"

// WorldConfig is the "cfg" of a gate vector scenario.
type WorldConfig struct {
	Seed            uint32          `json:"seed"`
	TTLSeconds      *int            `json:"ttlSeconds"`
	Accessible      bool            `json:"accessible"`
	Pow             json.RawMessage `json:"pow"`
	Checkbox        bool            `json:"checkbox"`
	Clearance       *bool           `json:"clearance"`
	Budget          *int            `json:"budget"`
	Risk            json.RawMessage `json:"risk"`
	ChallengeLimits json.RawMessage `json:"challengeLimits"`
	// NoTrace switches the motion check off (behaviour tests that send no trace).
	NoTrace bool `json:"-"`
}

// World is a gate on a manual clock, a seeded random source and known puzzles.
type World struct {
	Gate   *gate.Gate
	Kelid  *kelid.Kelid
	Random *Mulberry
	Risk   *risk.Risk
}

// Build assembles a world over st with the clock and onError given. The error is
// the construction error the reference also throws for some configurations.
func Build(c WorldConfig, st store.Store, clock func() time.Time, onError func(error)) (*World, error) {
	w := &World{Random: NewMulberry(c.Seed)}
	opts := kelid.Options{
		Secret:           []byte(Secret),
		Store:            st,
		Accessible:       c.Accessible,
		Checkbox:         kelid.CheckboxOptions{Enabled: c.Checkbox},
		Clock:            clock,
		Trace:            kelid.TraceOptions{Disabled: c.NoTrace},
		Random:           w.Random,
		PuzzleSource:     KnownSource{},
		AccessibleSource: func(r kelid.Random) (string, string) { return Accessible(r) },
	}
	if c.TTLSeconds != nil {
		opts.TTL = time.Duration(*c.TTLSeconds) * time.Second
	}
	switch string(c.Pow) {
	case "", "null":
		opts.PoW.Difficulty = 300
	case "false":
		opts.PoW.Disabled = true
	default:
		var n int
		if err := json.Unmarshal(c.Pow, &n); err != nil {
			return nil, err
		}
		opts.PoW.Difficulty = n
	}
	k, err := kelid.New(opts)
	if err != nil {
		return nil, err
	}
	w.Kelid = k
	rcfg, err := risk.ResolveConfig(ReviveMap(c.Risk))
	if err != nil {
		return nil, err
	}
	r, err := risk.New(risk.Options{Store: st, Config: &rcfg, Clock: clock, OnError: onError})
	if err != nil {
		return nil, err
	}
	w.Risk = r
	var cl *clearance.Clearance
	if c.Clearance == nil || *c.Clearance {
		budget := 3
		if c.Budget != nil {
			budget = *c.Budget
		}
		cl = clearance.New(clearance.Options{Store: st, Risk: r, CostlyBudget: budget, Clock: clock}) // the vectors give the clearance no error hook
	}
	g := gate.Options{Kelid: k, Risk: r, Store: st, Clearance: cl, Clock: clock, OnError: onError}
	if string(c.ChallengeLimits) == "false" {
		g.NoChallengeLimits = true
	} else if len(c.ChallengeLimits) > 0 && string(c.ChallengeLimits) != "null" {
		var given map[string]struct {
			Limit         int `json:"limit"`
			WindowSeconds int `json:"windowSeconds"`
		}
		if err := json.Unmarshal(c.ChallengeLimits, &given); err != nil {
			return nil, err
		}
		l := gate.Limits{}
		rule := func(k string) ratelimit.Rule {
			return ratelimit.Rule{Limit: given[k].Limit, WindowSeconds: given[k].WindowSeconds}
		}
		l.PerIP, l.PerIPPrefix, l.PerDevice = rule("perIp"), rule("perIpPrefix"), rule("perDevice")
		g.ChallengeLimits = &l
	}
	w.Gate, err = gate.New(g)
	if err != nil {
		return nil, err
	}
	return w, nil
}
