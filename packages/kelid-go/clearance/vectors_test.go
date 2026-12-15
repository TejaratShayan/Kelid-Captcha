package clearance_test

import (
	"context"
	"encoding/json"
	"testing"
	"time"

	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/clearance"
	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/internal/proof"
	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/internal/testkit"
	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/risk"
	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/store/memory"
	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/wire"
)

const fixture = "../../kelid-php/tests/Fixtures/risk-vectors.json"

type scopeJSON struct {
	Action   string  `json:"action"`
	IP       string  `json:"ip"`
	DeviceID *string `json:"deviceId"`
	Subject  string  `json:"subject"`
	Account  string  `json:"account"`
}

func (s scopeJSON) scope() clearance.Scope {
	return clearance.Scope{Action: s.Action, IP: s.IP, DeviceID: s.DeviceID, Subject: s.Subject, Account: s.Account}
}

func TestVectorsClearance(t *testing.T) {
	var v struct {
		T0        int64 `json:"t0"`
		Clearance []struct {
			Options struct {
				CostlyBudget   *int     `json:"costlyBudget"`
				TTLSeconds     *int     `json:"ttlSeconds"`
				MaxNewFailures *int     `json:"maxNewFailures"`
				ScoreMargin    *float64 `json:"scoreMargin"`
			} `json:"options"`
			Risk   bool              `json:"risk"`
			Family map[string]string `json:"family"`
			Steps  []struct {
				Op     string `json:"op"`
				Ms     int64  `json:"ms"`
				Down   bool   `json:"down"`
				Scope  scopeJSON
				Action string `json:"action"`
				Keys   struct {
					IP, Account, Subject string
				} `json:"keys"`
				Outcome string `json:"outcome"`
				Context struct {
					Signals   *testkit.SignalsJSON `json:"signals"`
					UserAgent *string              `json:"userAgent"`
				} `json:"context"`
				Proof struct {
					Level      string `json:"level"`
					Accessible bool   `json:"accessible"`
					Action     string `json:"action"`
				} `json:"proof"`
				Assessment struct {
					Score       float64  `json:"score"`
					UnderAttack bool     `json:"underAttack"`
					Reasons     []string `json:"reasons"`
					Degraded    bool     `json:"degraded"`
				} `json:"assessment"`
				Cost   testkit.Num     `json:"cost"`
				Expect bool            `json:"expect"`
				Calls  json.RawMessage `json:"calls"`
				Errors int             `json:"errors"`
			} `json:"steps"`
		} `json:"clearance"`
	}
	testkit.LoadJSON(t, fixture, &v)
	if len(v.Clearance) != 8 {
		t.Fatalf("expected 8 clearance scenarios, got %d", len(v.Clearance))
	}
	// "scope" collides with the embedded field name; decode it separately.
	var raw struct {
		Clearance []struct {
			Steps []struct {
				Scope scopeJSON `json:"scope"`
			} `json:"steps"`
		} `json:"clearance"`
	}
	testkit.LoadJSON(t, fixture, &raw)

	steps := 0
	for si, sc := range v.Clearance {
		clock := testkit.NewClock(v.T0)
		rec := testkit.NewRecordingStore(memory.New(memory.Options{Clock: clock.Now}))
		errs := 0
		onError := func(error) { errs++ }
		r, err := risk.New(risk.Options{Store: rec, Clock: clock.Now, OnError: onError})
		if err != nil {
			t.Fatal(err)
		}
		o := clearance.Options{Store: rec, Clock: clock.Now, OnError: onError}
		if sc.Risk {
			o.Risk = r
		}
		// In the reference an explicit 0 switches the feature off / to zero; in Go
		// the zero value means "default", so a negative value says "zero".
		zeroed := func(n int) int {
			if n == 0 {
				return -1
			}
			return n
		}
		if sc.Options.CostlyBudget != nil {
			o.CostlyBudget = *sc.Options.CostlyBudget
		}
		if sc.Options.TTLSeconds != nil {
			o.TTL = time.Duration(zeroed(*sc.Options.TTLSeconds)) * time.Second
		}
		if sc.Options.MaxNewFailures != nil {
			o.MaxNewFailures = zeroed(*sc.Options.MaxNewFailures)
		}
		if sc.Options.ScoreMargin != nil {
			o.ScoreMargin = *sc.Options.ScoreMargin
			if o.ScoreMargin == 0 {
				o.ScoreMargin = -1
			}
		}
		if sc.Family != nil {
			fam := sc.Family
			o.Family = func(a string) string {
				if f, ok := fam[a]; ok {
					return f
				}
				return a
			}
		}
		c := clearance.New(o)
		ctx := context.Background()
		for i, st := range sc.Steps {
			where := "scenario " + itoa(si) + " step " + itoa(i) + " " + st.Op
			errs = 0
			steps++
			scope := raw.Clearance[si].Steps[i].Scope.scope()
			as := clearance.Assessment{Score: st.Assessment.Score, UnderAttack: st.Assessment.UnderAttack, Reasons: st.Assessment.Reasons, Degraded: st.Assessment.Degraded}
			switch st.Op {
			case "advance":
				clock.Advance(st.Ms)
				continue
			case "storeDown":
				rec.SetDown(st.Down)
				continue
			case "grant":
				p := proof.Mint(st.Proof.Action, wire.Level(st.Proof.Level), "", "", clock.Now(), st.Proof.Accessible, "")
				if got := c.Grant(ctx, p, scope, as, st.Cost.F()); got != st.Expect {
					t.Errorf("%s: grant = %v, want %v", where, got, st.Expect)
				}
			case "check":
				if got := c.Check(ctx, scope, as, st.Cost.F()); got != st.Expect {
					t.Errorf("%s: check = %v, want %v", where, got, st.Expect)
				}
			case "revoke":
				c.Revoke(ctx, scope, clearance.EndManual)
			case "record":
				rc := risk.Context{Signals: st.Context.Signals.Signals()}
				if st.Context.UserAgent != nil {
					rc.UserAgent = *st.Context.UserAgent
				}
				r.RecordOutcome(ctx, st.Action, risk.Keys{IP: st.Keys.IP, Account: st.Keys.Account, Subject: st.Keys.Subject}, risk.Outcome(st.Outcome), rc)
			default:
				t.Fatalf("%s: unknown op", where)
			}
			testkit.CallsEqual(t, where, rec.TakeCalls(), st.Calls)
			if errs != st.Errors {
				t.Errorf("%s: %d reported errors, want %d", where, errs, st.Errors)
			}
		}
	}
	t.Logf("%d scenarios, %d steps", len(v.Clearance), steps)
}

func itoa(n int) string { b, _ := json.Marshal(n); return string(b) }

func TestOnlyAVerifiedPuzzleProofGrantsAClearance(t *testing.T) {
	ctx := context.Background()
	clock := testkit.NewClock(1_700_000_000_000)
	st := memory.New(memory.Options{Clock: clock.Now})
	r, _ := risk.New(risk.Options{Store: st, Clock: clock.Now})
	c := clearance.New(clearance.Options{Store: st, Risk: r, Clock: clock.Now})
	scope := clearance.Scope{Action: "login", IP: "1.2.3.4", DeviceID: risk.Ptr("d")}
	var zero *proof.Proof
	if c.Grant(ctx, zero, scope, clearance.Assessment{}, 0) || c.Grant(ctx, &proof.Proof{}, scope, clearance.Assessment{}, 0) {
		t.Fatal("a nil or zero proof granted a clearance")
	}
	pow := proof.Mint("login", wire.LevelPow, "", "", clock.Now(), false, "")
	if c.Grant(ctx, pow, scope, clearance.Assessment{}, 0) {
		t.Fatal("a proof-of-work proof granted a clearance")
	}
	acc := proof.Mint("login", wire.LevelCaptcha, "", "", clock.Now(), true, "")
	if c.Grant(ctx, acc, scope, clearance.Assessment{}, 0) {
		t.Fatal("an accessible proof granted a clearance")
	}
	ok := proof.Mint("login", wire.LevelCaptcha, wire.Slider, "", clock.Now(), false, "")
	if !c.Grant(ctx, ok, scope, clearance.Assessment{}, 0) {
		t.Fatal("a solved puzzle did not grant")
	}
}
