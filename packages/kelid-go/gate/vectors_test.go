package gate_test

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"reflect"
	"testing"

	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/gate"
	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/internal/testkit"
	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/kerr"
	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/risk"
	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/store/memory"
	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/wire"
)

const fixture = "../../kelid-php/tests/Fixtures/gate-vectors.json"

type keysJSON struct {
	IP      string `json:"ip"`
	Account string `json:"account"`
	Subject string `json:"subject"`
}

type requestJSON struct {
	Action      string               `json:"action"`
	Keys        keysJSON             `json:"keys"`
	Signals     *testkit.SignalsJSON `json:"signals"`
	UserAgent   *string              `json:"userAgent"`
	HasSolution bool                 `json:"hasSolution"`
	Solution    json.RawMessage      `json:"solution"`
	Cost        *testkit.Num         `json:"cost"`
	MinLevel    *string              `json:"minLevel"`
	// out of band / challenge requests
	IP         string  `json:"ip"`
	DeviceID   *string `json:"deviceId"`
	Avoid      string  `json:"avoid"`
	Level      string  `json:"level"`
	Accessible bool    `json:"accessible"`
}

func (r requestJSON) gateRequest() gate.Request {
	out := gate.Request{
		Action:  r.Action,
		Keys:    risk.Keys{IP: r.Keys.IP, Account: r.Keys.Account, Subject: r.Keys.Subject},
		Signals: r.Signals.Signals(),
	}
	if r.UserAgent != nil {
		out.UserAgent = *r.UserAgent
	}
	if r.HasSolution {
		if string(r.Solution) == "null" {
			out.Solution = gate.NullSolution
		} else {
			var v any
			_ = json.Unmarshal(r.Solution, &v)
			out.Solution = testkit.Revive(v)
		}
	}
	if r.Cost != nil {
		out.Cost = r.Cost.F()
	}
	if r.MinLevel != nil {
		out.MinLevel = risk.Level(*r.MinLevel)
	}
	return out
}

type step struct {
	Op      string               `json:"op"`
	Request requestJSON          `json:"request"`
	Outcome string               `json:"outcome"`
	Ms      int64                `json:"ms"`
	Down    bool                 `json:"down"`
	Keys    keysJSON             `json:"keys"`
	Signals *testkit.SignalsJSON `json:"signals"`
	Expect  struct {
		OK         bool            `json:"ok"`
		Level      string          `json:"level"`
		Cleared    bool            `json:"cleared"`
		Assessment json.RawMessage `json:"assessment"`
		Count      int             `json:"count"`
		Proof      json.RawMessage `json:"proof"`
		Challenge  json.RawMessage `json:"challenge"`
		Gate       *struct {
			Code    string            `json:"code"`
			Status  int               `json:"status"`
			Body    json.RawMessage   `json:"body"`
			Headers map[string]string `json:"headers"`
		} `json:"gate"`
		Kelid *struct {
			Code    string `json:"code"`
			Message string `json:"message"`
		} `json:"kelid"`
		Other json.RawMessage `json:"other"`
	} `json:"expect"`
	Calls  json.RawMessage `json:"calls"`
	Errors int             `json:"errors"`
	Reseed *uint32         `json:"reseed"`
}

type vectors struct {
	T0        int64 `json:"t0"`
	Scenarios []struct {
		Name           string              `json:"name"`
		Cfg            testkit.WorldConfig `json:"cfg"`
		ConstructError *struct {
			Code    string `json:"code"`
			Message string `json:"message"`
		} `json:"constructError"`
		Steps []step `json:"steps"`
	} `json:"scenarios"`
}

func compact(t *testing.T, raw json.RawMessage) string {
	t.Helper()
	var b bytes.Buffer
	if err := json.Compact(&b, raw); err != nil {
		t.Fatalf("compact %s: %v", raw, err)
	}
	return b.String()
}

func encode(v any) string {
	var b bytes.Buffer
	enc := json.NewEncoder(&b)
	enc.SetEscapeHTML(false)
	if err := enc.Encode(v); err != nil {
		return "ERR " + err.Error()
	}
	return string(bytes.TrimRight(b.Bytes(), "\n"))
}

func TestVectorsScenarios(t *testing.T) {
	var v vectors
	testkit.LoadJSON(t, fixture, &v)
	if len(v.Scenarios) != 86 {
		t.Fatalf("expected 86 scenarios, got %d", len(v.Scenarios))
	}
	total := 0
	for si, sc := range v.Scenarios {
		clock := testkit.NewClock(v.T0)
		rec := testkit.NewRecordingStore(memory.New(memory.Options{Clock: clock.Now}))
		errs := 0
		w, err := testkit.Build(sc.Cfg, rec, clock.Now, func(error) { errs++ })
		name := "scenario " + itoa(si) + " (" + sc.Name + ")"
		if err != nil {
			var ke *kerr.Error
			if sc.ConstructError == nil || !errors.As(err, &ke) || ke.Message != sc.ConstructError.Message || string(ke.Code) != sc.ConstructError.Code {
				t.Errorf("%s: construction error %v, want %+v", name, err, sc.ConstructError)
			}
			continue
		}
		if sc.ConstructError != nil {
			t.Errorf("%s: Node refused the configuration, Go accepted it", name)
			continue
		}
		ctx := context.Background()
		for i, st := range sc.Steps {
			where := name + " step " + itoa(i) + " (" + st.Op + ")"
			errs = 0
			total++
			switch st.Op {
			case "advance":
				clock.Advance(st.Ms)
				continue
			case "storeDown":
				rec.SetDown(st.Down)
				continue
			case "enforce":
				res, err := w.Gate.Enforce(ctx, st.Request.gateRequest())
				if err != nil {
					checkError(t, where, err, st)
					break
				}
				if !st.Expect.OK {
					t.Errorf("%s: expected a refusal", where)
					break
				}
				got := map[string]any{"level": string(res.Level), "cleared": res.Cleared, "assessment": map[string]any{
					"score": res.Assessment.Score, "level": string(res.Assessment.Level), "reasons": reasons(res.Assessment.Reasons),
					"underAttack": res.Assessment.UnderAttack, "degraded": res.Assessment.Degraded,
				}}
				want := map[string]any{"level": st.Expect.Level, "cleared": st.Expect.Cleared}
				var wa any
				_ = json.Unmarshal(st.Expect.Assessment, &wa)
				want["assessment"] = wa
				if !jsonEqual(got, want) {
					t.Errorf("%s: got %s want %s", where, encode(got), encode(want))
				}
			case "recordOutcome":
				w.Gate.RecordOutcome(ctx, st.Request.gateRequest(), risk.Outcome(st.Outcome))
			case "challenge":
				r := st.Request
				req := gate.ChallengeRequest{Action: r.Action, IP: r.IP, Avoid: wire.Type(r.Avoid), Level: wire.Level(r.Level), Accessible: r.Accessible}
				if r.DeviceID != nil {
					req.DeviceID = *r.DeviceID
				}
				if r.UserAgent != nil {
					req.UserAgent = *r.UserAgent
				}
				ch, err := w.Gate.Challenge(ctx, req)
				if err != nil {
					checkError(t, where, err, st)
					break
				}
				if !st.Expect.OK {
					t.Errorf("%s: expected a refusal", where)
				} else if got, want := encode(ch), compact(t, st.Expect.Challenge); got != want {
					t.Errorf("%s: challenge\n got %s\nwant %s", where, got, want)
				}
			case "passOutOfBand":
				r := st.Request
				req := gate.OutOfBandRequest{Action: r.Action, IP: r.Keys.IP, Account: r.Keys.Account, Signals: r.Signals.Signals()}
				p, err := w.Gate.PassOutOfBand(ctx, req)
				if err != nil {
					checkError(t, where, err, st)
					break
				}
				if !st.Expect.OK {
					t.Errorf("%s: expected a refusal", where)
					break
				}
				got := map[string]any{"action": p.Action(), "level": string(p.Level()), "type": nilIfEmpty(string(p.Type())),
					"bindTo": nilIfEmpty(p.BindTo()), "verifiedAt": float64(p.VerifiedAt().UnixMilli()), "accessible": p.Accessible(),
					"input": nilIfEmpty(string(p.Input()))}
				var want any
				_ = json.Unmarshal(st.Expect.Proof, &want)
				if !jsonEqual(got, want) {
					t.Errorf("%s: proof %s want %s", where, encode(got), st.Expect.Proof)
				}
			case "failuresSince":
				n, err := w.Risk.FailuresSince(ctx, risk.Keys{IP: st.Keys.IP, Account: st.Keys.Account, Subject: st.Keys.Subject}, risk.Context{Signals: st.Signals.Signals()}, 0)
				if err != nil {
					checkError(t, where, err, st)
				} else if !st.Expect.OK || n != st.Expect.Count {
					t.Errorf("%s: count %d, want %+v", where, n, st.Expect)
				}
			default:
				t.Fatalf("%s: unknown op", where)
			}
			testkit.CallsEqual(t, where+": store calls", rec.TakeCalls(), st.Calls)
			if errs != st.Errors {
				t.Errorf("%s: %d reported errors, want %d", where, errs, st.Errors)
			}
			if st.Reseed != nil {
				w.Random.Reseed(*st.Reseed)
			}
		}
	}
	if total < 1000 {
		t.Errorf("only %d steps replayed", total)
	}
	t.Logf("%d scenarios, %d steps", len(v.Scenarios), total)
}

func checkError(t *testing.T, where string, err error, st step) {
	t.Helper()
	var ge *gate.Error
	var ke *kerr.Error
	switch {
	case errors.As(err, &ge):
		w := st.Expect.Gate
		if st.Expect.OK || w == nil {
			t.Errorf("%s: unexpected gate refusal %v", where, ge.Code)
			return
		}
		if string(ge.Code) != w.Code || ge.Status() != w.Status || encode(ge.Body()) != compact(t, w.Body) || !reflect.DeepEqual(emptyIfNil(ge.Headers()), emptyIfNil(w.Headers)) {
			t.Errorf("%s: refusal %s %d %s %v\nwant %s %d %s %v", where, ge.Code, ge.Status(), encode(ge.Body()), ge.Headers(), w.Code, w.Status, w.Body, w.Headers)
		}
	case errors.As(err, &ke):
		w := st.Expect.Kelid
		if st.Expect.OK || w == nil {
			t.Errorf("%s: unexpected kelid error %v", where, ke)
			return
		}
		if string(ke.Code) != w.Code || ke.Message != w.Message {
			t.Errorf("%s: kelid error %s %q, want %s %q", where, ke.Code, ke.Message, w.Code, w.Message)
		}
	default:
		t.Errorf("%s: unexpected error %v", where, err)
	}
}

func emptyIfNil(m map[string]string) map[string]string {
	if m == nil {
		return map[string]string{}
	}
	return m
}

func reasons(r []string) []string {
	if r == nil {
		return []string{}
	}
	return r
}

func nilIfEmpty(s string) any {
	if s == "" {
		return nil
	}
	return s
}

func jsonEqual(a, b any) bool {
	var x, y any
	ab, _ := json.Marshal(a)
	bb, _ := json.Marshal(b)
	_ = json.Unmarshal(ab, &x)
	_ = json.Unmarshal(bb, &y)
	return reflect.DeepEqual(x, y)
}

func itoa(n int) string { b, _ := json.Marshal(n); return string(b) }
