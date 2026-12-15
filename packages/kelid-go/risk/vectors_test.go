package risk_test

import (
	"context"
	"encoding/json"
	"errors"
	"reflect"
	"testing"
	"time"

	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/internal/testkit"
	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/kerr"
	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/ratelimit"
	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/risk"
	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/store/memory"
)

const fixture = "../../kelid-php/tests/Fixtures/risk-vectors.json"

type expectAssessment struct {
	Score       int      `json:"score"`
	Level       string   `json:"level"`
	Reasons     []string `json:"reasons"`
	UnderAttack bool     `json:"underAttack"`
	Degraded    bool     `json:"degraded"`
}

type vectors struct {
	T0         int64                            `json:"t0"`
	IPPrefix   []struct{ Input, Expect string } `json:"ipPrefix"`
	RiskConfig []struct {
		Overrides json.RawMessage `json:"overrides"`
		Expect    struct {
			Config json.RawMessage `json:"config"`
			Error  string          `json:"error"`
			Code   string          `json:"code"`
		} `json:"expect"`
	} `json:"riskConfig"`
	LevelFor []struct {
		Overrides json.RawMessage `json:"overrides"`
		Score     testkit.Num     `json:"score"`
		Expect    string          `json:"expect"`
	} `json:"levelFor"`
	Score []struct {
		Overrides json.RawMessage      `json:"overrides"`
		Snapshot  snapshotJSON         `json:"snapshot"`
		Signals   *testkit.SignalsJSON `json:"signals"`
		UserAgent *string              `json:"userAgent"`
		Degraded  bool                 `json:"degraded"`
		Expect    expectAssessment     `json:"expect"`
	} `json:"score"`
	Risk []struct {
		Config json.RawMessage `json:"config"`
		Steps  []riskStep      `json:"steps"`
	} `json:"risk"`
	RateLimit []struct {
		Rules        map[string][2]int `json:"rules"`
		OnStoreError string            `json:"onStoreError"`
		Steps        []rlStep          `json:"steps"`
	} `json:"rateLimit"`
	DimensionKeys []struct {
		Keys   map[string]string `json:"keys"`
		Expect map[string]string `json:"expect"`
	} `json:"dimensionKeys"`
}

type snapshotJSON struct {
	AccountFailures15m, AccountFailures24h, IPFailures15m, IPFailures24h testkit.Num
	IPPrefixFailures15m, DeviceFailures15m, IPVelocity1m                 testkit.Num
	DistinctSubjectsPerIP, DistinctSubjectsPerDevice, ClusterFailures    testkit.Num
	AccountHasDevices, DeviceKnown                                       bool
}

func (s *snapshotJSON) UnmarshalJSON(b []byte) error {
	var m struct {
		A15 testkit.Num `json:"accountFailures15m"`
		A24 testkit.Num `json:"accountFailures24h"`
		I15 testkit.Num `json:"ipFailures15m"`
		I24 testkit.Num `json:"ipFailures24h"`
		P15 testkit.Num `json:"ipPrefixFailures15m"`
		D15 testkit.Num `json:"deviceFailures15m"`
		V1  testkit.Num `json:"ipVelocity1m"`
		DSI testkit.Num `json:"distinctSubjectsPerIp"`
		DSD testkit.Num `json:"distinctSubjectsPerDevice"`
		CF  testkit.Num `json:"clusterFailures"`
		AHD bool        `json:"accountHasDevices"`
		DK  bool        `json:"deviceKnown"`
	}
	if err := json.Unmarshal(b, &m); err != nil {
		return err
	}
	*s = snapshotJSON{m.A15, m.A24, m.I15, m.I24, m.P15, m.D15, m.V1, m.DSI, m.DSD, m.CF, m.AHD, m.DK}
	return nil
}

func (s snapshotJSON) snapshot() risk.Snapshot {
	return risk.Snapshot{
		AccountFailures15m: s.AccountFailures15m.F(), AccountFailures24h: s.AccountFailures24h.F(),
		IPFailures15m: s.IPFailures15m.F(), IPFailures24h: s.IPFailures24h.F(),
		IPPrefixFailures15m: s.IPPrefixFailures15m.F(), DeviceFailures15m: s.DeviceFailures15m.F(),
		IPVelocity1m: s.IPVelocity1m.F(), DistinctSubjectsPerIP: s.DistinctSubjectsPerIP.F(),
		DistinctSubjectsPerDevice: s.DistinctSubjectsPerDevice.F(), ClusterFailures: s.ClusterFailures.F(),
		AccountHasDevices: s.AccountHasDevices, DeviceKnown: s.DeviceKnown,
	}
}

type riskStep struct {
	Op      string                                `json:"op"`
	Action  string                                `json:"action"`
	Keys    struct{ IP, Account, Subject string } `json:"keys"`
	Outcome string                                `json:"outcome"`
	Context struct {
		Signals   *testkit.SignalsJSON `json:"signals"`
		UserAgent *string              `json:"userAgent"`
	} `json:"context"`
	Ms     int64           `json:"ms"`
	Since  int64           `json:"since"`
	Down   bool            `json:"down"`
	Expect json.RawMessage `json:"expect"`
	Calls  json.RawMessage `json:"calls"`
	Errors int             `json:"errors"`
}

type rlStep struct {
	Op     string       `json:"op"`
	Rule   string       `json:"rule"`
	Key    *string      `json:"key"`
	Pairs  [][2]*string `json:"pairs"`
	Ms     int64        `json:"ms"`
	Down   bool         `json:"down"`
	Expect struct {
		Allowed           bool        `json:"allowed"`
		RetryAfterSeconds int         `json:"retryAfterSeconds"`
		Remaining         testkit.Num `json:"remaining"`
		Rule              *string     `json:"rule"`
	} `json:"expect"`
	Calls  json.RawMessage `json:"calls"`
	Errors int             `json:"errors"`
}

func load(t *testing.T) vectors {
	t.Helper()
	var v vectors
	testkit.LoadJSON(t, fixture, &v)
	return v
}

func cfg(t *testing.T, raw json.RawMessage) risk.Config {
	t.Helper()
	c, err := risk.ResolveConfig(testkit.ReviveMap(raw))
	if err != nil {
		t.Fatalf("ResolveConfig: %v", err)
	}
	return c
}

func norm(a []string) []string {
	if a == nil {
		return []string{}
	}
	return a
}

func TestVectorsRiskConfig(t *testing.T) {
	v := load(t)
	if len(v.RiskConfig) != 37 {
		t.Fatalf("expected 37 riskConfig vectors, got %d", len(v.RiskConfig))
	}
	for i, c := range v.RiskConfig {
		got, err := risk.ResolveConfig(testkit.ReviveMap(c.Overrides))
		if c.Expect.Error != "" {
			var ke *kerr.Error
			if err == nil || !errors.As(err, &ke) {
				t.Errorf("#%d: want config error %q, got %v", i, c.Expect.Error, err)
				continue
			}
			if ke.Message != c.Expect.Error || string(ke.Code) != c.Expect.Code {
				t.Errorf("#%d: got %q (%s), want %q (%s)", i, ke.Message, ke.Code, c.Expect.Error, c.Expect.Code)
			}
			continue
		}
		if err != nil {
			t.Errorf("#%d: %v", i, err)
			continue
		}
		var want, have any
		_ = json.Unmarshal(c.Expect.Config, &want)
		b, _ := json.Marshal(got)
		_ = json.Unmarshal(b, &have)
		if !reflect.DeepEqual(want, have) {
			t.Errorf("#%d: config differs\n got %s\nwant %s", i, b, c.Expect.Config)
		}
	}
}

func TestVectorsLevelFor(t *testing.T) {
	v := load(t)
	if len(v.LevelFor) != 34 {
		t.Fatalf("expected 34 levelFor vectors, got %d", len(v.LevelFor))
	}
	for i, c := range v.LevelFor {
		if got := risk.LevelFor(c.Score.F(), cfg(t, c.Overrides)); string(got) != c.Expect {
			t.Errorf("#%d: levelFor(%v) = %s, want %s", i, c.Score.F(), got, c.Expect)
		}
	}
}

func TestVectorsScore(t *testing.T) {
	v := load(t)
	if len(v.Score) != 220 {
		t.Fatalf("expected 220 score vectors, got %d", len(v.Score))
	}
	for i, c := range v.Score {
		in := risk.Input{Snapshot: c.Snapshot.snapshot(), Signals: c.Signals.Signals(), Degraded: c.Degraded}
		if c.UserAgent != nil {
			in.UserAgent = *c.UserAgent
		}
		got := risk.Score(in, cfg(t, c.Overrides))
		want := c.Expect
		if got.Score != want.Score || string(got.Level) != want.Level || got.UnderAttack != want.UnderAttack ||
			got.Degraded != want.Degraded || !reflect.DeepEqual(norm(got.Reasons), norm(want.Reasons)) {
			t.Errorf("#%d: got %+v, want %+v", i, got, want)
		}
	}
}

func TestVectorsDimensionKeys(t *testing.T) {
	v := load(t)
	if len(v.DimensionKeys) != 6 {
		t.Fatalf("expected 6 dimensionKeys vectors, got %d", len(v.DimensionKeys))
	}
	for i, c := range v.DimensionKeys {
		got := ratelimit.DimensionKeys(ratelimit.RequestKeys{IP: c.Keys["ip"], Device: c.Keys["device"], Account: c.Keys["account"]})
		if len(got) == 0 {
			got = map[string]string{}
		}
		if !reflect.DeepEqual(got, c.Expect) {
			t.Errorf("#%d: got %v, want %v", i, got, c.Expect)
		}
	}
}

func TestVectorsRisk(t *testing.T) {
	v := load(t)
	if len(v.Risk) != 9 {
		t.Fatalf("expected 9 risk scenarios, got %d", len(v.Risk))
	}
	for si, sc := range v.Risk {
		clock := testkit.NewClock(v.T0)
		rec := testkit.NewRecordingStore(memory.New(memory.Options{Clock: clock.Now}))
		errs := 0
		c := cfg(t, sc.Config)
		r, err := risk.New(risk.Options{Store: rec, Config: &c, Clock: clock.Now, OnError: func(error) { errs++ }})
		if err != nil {
			t.Fatal(err)
		}
		ctx := context.Background()
		for i, st := range sc.Steps {
			label := func() string { return "scenario " + itoa(si) + " step " + itoa(i) + " " + st.Op }
			keys := risk.Keys{IP: st.Keys.IP, Account: st.Keys.Account, Subject: st.Keys.Subject}
			rc := risk.Context{Signals: st.Context.Signals.Signals()}
			if st.Context.UserAgent != nil {
				rc.UserAgent = *st.Context.UserAgent
			}
			errs = 0
			switch st.Op {
			case "advance":
				clock.Advance(st.Ms)
				continue
			case "storeDown":
				rec.SetDown(st.Down)
				continue
			case "assess":
				got := r.Assess(ctx, st.Action, keys, rc)
				var want expectAssessment
				_ = json.Unmarshal(st.Expect, &want)
				if got.Score != want.Score || string(got.Level) != want.Level || got.UnderAttack != want.UnderAttack ||
					got.Degraded != want.Degraded || !reflect.DeepEqual(norm(got.Reasons), norm(want.Reasons)) {
					t.Errorf("%s: got %+v, want %+v", label(), got, want)
				}
			case "record":
				r.RecordOutcome(ctx, st.Action, keys, risk.Outcome(st.Outcome), rc)
			case "underAttack":
				var want bool
				_ = json.Unmarshal(st.Expect, &want)
				if got := r.IsUnderAttack(ctx); got != want {
					t.Errorf("%s: got %v, want %v", label(), got, want)
				}
			case "failuresSince":
				var want struct {
					Value *int  `json:"value"`
					Error *bool `json:"error"`
				}
				_ = json.Unmarshal(st.Expect, &want)
				got, err := r.FailuresSince(ctx, keys, rc, st.Since)
				switch {
				case want.Value != nil && (err != nil || got != *want.Value):
					t.Errorf("%s: got %d, %v, want %d", label(), got, err, *want.Value)
				case want.Value == nil && err == nil:
					t.Errorf("%s: want an error, got %d", label(), got)
				}
			default:
				t.Fatalf("%s: unknown op", label())
			}
			testkit.CallsEqual(t, label(), rec.TakeCalls(), st.Calls)
			if errs != st.Errors {
				t.Errorf("%s: %d reported errors, want %d", label(), errs, st.Errors)
			}
		}
	}
}

func itoa(n int) string { b, _ := json.Marshal(n); return string(b) }

func TestVectorsRateLimit(t *testing.T) {
	v := load(t)
	if len(v.RateLimit) != 9 {
		t.Fatalf("expected 9 rateLimit scenarios, got %d", len(v.RateLimit))
	}
	for si, sc := range v.RateLimit {
		clock := testkit.NewClock(v.T0)
		rec := testkit.NewRecordingStore(memory.New(memory.Options{Clock: clock.Now}))
		rules := map[string]ratelimit.Rule{}
		for k, r := range sc.Rules {
			rules[k] = ratelimit.Rule{Limit: r[0], WindowSeconds: r[1]}
		}
		policy := ratelimit.Deny
		if sc.OnStoreError == "allow" {
			policy = ratelimit.Allow
		}
		errs := 0
		l, err := ratelimit.New(ratelimit.Options{Store: rec, Rules: rules, OnStoreError: policy, Clock: clock.Now, OnError: func(error) { errs++ }})
		if err != nil {
			t.Fatal(err)
		}
		for i, st := range sc.Steps {
			label := "scenario " + itoa(si) + " step " + itoa(i) + " " + st.Op
			errs = 0
			var res ratelimit.Result
			switch st.Op {
			case "advance":
				clock.Advance(st.Ms)
				continue
			case "storeDown":
				rec.SetDown(st.Down)
				continue
			case "consume":
				key := ""
				if st.Key != nil {
					key = *st.Key
				}
				res, err = l.Consume(context.Background(), st.Rule, key)
			case "consumeAll":
				var pairs []ratelimit.Pair
				for _, p := range st.Pairs {
					pr := ratelimit.Pair{}
					if p[0] != nil {
						pr.Rule = *p[0]
					}
					if p[1] != nil {
						pr.Key = *p[1]
					}
					pairs = append(pairs, pr)
				}
				res, err = l.ConsumeAll(context.Background(), pairs)
			default:
				t.Fatalf("%s: unknown op", label)
			}
			if err != nil {
				t.Errorf("%s: unexpected error %v", label, err)
			}
			wantRule := ""
			if st.Expect.Rule != nil {
				wantRule = *st.Expect.Rule
			}
			if res.Allowed != st.Expect.Allowed || res.RetryAfterSeconds != st.Expect.RetryAfterSeconds ||
				res.Rule != wantRule || !sameFloat(res.Remaining, st.Expect.Remaining.F()) {
				t.Errorf("%s: got %+v, want %+v", label, res, st.Expect)
			}
			testkit.CallsEqual(t, label, rec.TakeCalls(), st.Calls)
			if errs != st.Errors {
				t.Errorf("%s: %d reported errors, want %d", label, errs, st.Errors)
			}
		}
	}
}

func sameFloat(a, b float64) bool { return a == b || (a != a && b != b) }

func TestVectorsIPPrefix(t *testing.T) {
	v := load(t)
	if len(v.IPPrefix) != 304 {
		t.Fatalf("expected 304 ipPrefix vectors, got %d", len(v.IPPrefix))
	}
	for i, c := range v.IPPrefix {
		if got := ipprefixOf(c.Input); got != c.Expect {
			t.Errorf("#%d: ipPrefix(%q) = %q, want %q", i, c.Input, got, c.Expect)
		}
	}
}

var _ = time.Second
