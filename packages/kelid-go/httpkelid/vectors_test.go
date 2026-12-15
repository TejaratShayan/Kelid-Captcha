package httpkelid_test

import (
	"bytes"
	"context"
	"encoding/json"
	"strings"
	"testing"

	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/httpkelid"
	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/internal/testkit"
	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/store/memory"
)

func encodeJSON(v any) string {
	var b bytes.Buffer
	enc := json.NewEncoder(&b)
	enc.SetEscapeHTML(false)
	if err := enc.Encode(v); err != nil {
		return "ERR " + err.Error()
	}
	return strings.TrimRight(b.String(), "\n")
}

func TestVectorsHTTPChallengeEndpoint(t *testing.T) {
	var v struct {
		T0   int64 `json:"t0"`
		HTTP []struct {
			Kind    string              `json:"kind"`
			Cfg     testkit.WorldConfig `json:"cfg"`
			Options struct {
				Actions []string `json:"actions"`
			} `json:"options"`
			Steps []struct {
				RawJSON       *string `json:"rawJson"`
				BodyUndefined bool    `json:"bodyUndefined"`
				Info          struct {
					IP        string  `json:"ip"`
					UserAgent *string `json:"userAgent"`
				} `json:"info"`
				Expect struct {
					Status  int               `json:"status"`
					Headers map[string]string `json:"headers"`
					Body    json.RawMessage   `json:"body"`
				} `json:"expect"`
				Calls   json.RawMessage `json:"calls"`
				Errors  int             `json:"errors"`
				Advance int64           `json:"advance"`
				Reseed  *uint32         `json:"reseed"`
			} `json:"steps"`
		} `json:"http"`
	}
	testkit.LoadJSON(t, gateFixture, &v)
	if len(v.HTTP) != 5 {
		t.Fatalf("expected 5 http cases, got %d", len(v.HTTP))
	}
	steps := 0
	for ci, c := range v.HTTP {
		clock := testkit.NewClock(v.T0)
		rec := testkit.NewRecordingStore(memory.New(memory.Options{Clock: clock.Now}))
		errs := 0
		w, err := testkit.Build(c.Cfg, rec, clock.Now, func(error) { errs++ })
		if err != nil {
			t.Fatalf("case %d: %v", ci, err)
		}
		src := httpkelid.GateSource(w.Gate)
		if strings.HasPrefix(c.Kind, "kelid") {
			src = httpkelid.KelidSource(w.Kelid)
		}
		opts := httpkelid.Options{Actions: c.Options.Actions, OnError: func(error) { errs++ }}
		for si, st := range c.Steps {
			steps++
			where := "http case " + itoa(ci) + " (" + c.Kind + ") step " + itoa(si)
			var body any
			if !st.BodyUndefined && st.RawJSON != nil {
				body, err = httpkelid.DecodeBody([]byte(*st.RawJSON), 1<<20)
				if err != nil {
					t.Fatalf("%s: decode: %v", where, err)
				}
			}
			info := httpkelid.RequestInfo{IP: st.Info.IP}
			if st.Info.UserAgent != nil {
				info.UserAgent = *st.Info.UserAgent
			}
			res := httpkelid.HandleChallenge(context.Background(), src, body, info, opts)
			if res.Status != st.Expect.Status {
				t.Errorf("%s: status %d, want %d", where, res.Status, st.Expect.Status)
			}
			if len(res.Headers) != len(st.Expect.Headers) {
				t.Errorf("%s: headers %v, want %v", where, res.Headers, st.Expect.Headers)
			}
			for k, want := range st.Expect.Headers {
				if res.Headers[k] != want {
					t.Errorf("%s: header %s = %q, want %q", where, k, res.Headers[k], want)
				}
			}
			var wb bytes.Buffer
			_ = json.Compact(&wb, st.Expect.Body)
			if got := encodeJSON(res.Body); got != wb.String() {
				t.Errorf("%s: body\n got %s\nwant %s", where, got, wb.String())
			}
			testkit.CallsEqual(t, where+": store calls", rec.TakeCalls(), st.Calls)
			if errs != st.Errors {
				t.Errorf("%s: %d reported errors, want %d", where, errs, st.Errors)
			}
			errs = 0
			clock.Advance(st.Advance)
			if st.Reseed != nil {
				w.Random.Reseed(*st.Reseed)
			}
		}
	}
	t.Logf("%d cases, %d steps", len(v.HTTP), steps)
}

func itoa(n int) string { return encodeJSON(n) }
