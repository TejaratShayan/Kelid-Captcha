package httpkelid_test

import (
	"encoding/json"
	"net/http"
	"reflect"
	"testing"

	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/httpkelid"
	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/internal/testkit"
	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/risk"
)

const gateFixture = "../../kelid-php/tests/Fixtures/gate-vectors.json"

func TestVectorsClientIP(t *testing.T) {
	var v struct {
		ClientIP []struct {
			Headers    map[string]json.RawMessage `json:"headers"`
			RemoteAddr *string                    `json:"remoteAddr"`
			TrustProxy bool                       `json:"trustProxy"`
			Expect     string                     `json:"expect"`
		} `json:"clientIp"`
	}
	testkit.LoadJSON(t, gateFixture, &v)
	if len(v.ClientIP) != 36 {
		t.Fatalf("expected 36 clientIp vectors, got %d", len(v.ClientIP))
	}
	for i, c := range v.ClientIP {
		var lines []string
		if raw, ok := c.Headers["x-forwarded-for"]; ok {
			var one string
			if json.Unmarshal(raw, &one) == nil {
				lines = []string{one}
			} else if err := json.Unmarshal(raw, &lines); err != nil {
				t.Fatalf("#%d: bad header fixture", i)
			}
		}
		remote := ""
		if c.RemoteAddr != nil {
			remote = *c.RemoteAddr
		}
		if got := httpkelid.ClientIP(lines, remote, c.TrustProxy); got != c.Expect {
			t.Errorf("#%d: ClientIP(%q, %q, %v) = %q, want %q", i, lines, remote, c.TrustProxy, got, c.Expect)
		}
	}
}

// Deviation 2 (coordinator): the right-most X-Forwarded-For entry is reduced to
// its address (port and brackets stripped) and validated; anything that is not an
// IP address falls back to the address of the connection instead of becoming a
// rate-limit key.
func TestClientIPPortsBracketsAndGarbage(t *testing.T) {
	cases := []struct {
		name, xff, remote string
		trust             bool
		want              string
	}{
		{"ipv4 with port", "1.1.1.1, 203.0.113.9:4711", "10.0.0.1:5555", true, "203.0.113.9"},
		{"bracketed ipv6", "[2001:db8::7]", "10.0.0.1:5555", true, "2001:db8::7"},
		{"bracketed ipv6 with port", "[2001:db8::7]:443", "10.0.0.1:5555", true, "2001:db8::7"},
		{"garbage falls back", "1.1.1.1, evil.example", "10.0.0.1:5555", true, "10.0.0.1"},
		{"empty entry falls back", "1.1.1.1,", "10.0.0.1:5555", true, "10.0.0.1"},
		{"out of range octet falls back", "300.1.1.1", "10.0.0.1:5555", true, "10.0.0.1"},
		{"zone is refused", "fe80::1%eth0", "10.0.0.1:5555", true, "10.0.0.1"},
		{"very long garbage falls back", string(make([]byte, 5000)), "10.0.0.1:5555", true, "10.0.0.1"},
		{"untrusted ignores the header", "6.6.6.6", "10.0.0.1:5555", false, "10.0.0.1"},
		{"no remote", "garbage", "", true, "unknown"},
		{"ipv6 remote with port", "", "[2001:db8::1]:80", false, "2001:db8::1"},
	}
	for _, c := range cases {
		var lines []string
		if c.xff != "" {
			lines = []string{c.xff}
		}
		if got := httpkelid.ClientIP(lines, c.remote, c.trust); got != c.want {
			t.Errorf("%s: got %q, want %q", c.name, got, c.want)
		}
	}
	r, _ := http.NewRequest(http.MethodPost, "/", nil)
	r.RemoteAddr = "10.0.0.2:1234"
	r.Header.Add("X-Forwarded-For", "1.1.1.1")
	r.Header.Add("X-Forwarded-For", "2.2.2.2, 3.3.3.3")
	if got := httpkelid.RequestIP(r, true); got != "3.3.3.3" {
		t.Errorf("RequestIP trusted = %q", got)
	}
	if got := httpkelid.RequestIP(r, false); got != "10.0.0.2" {
		t.Errorf("RequestIP untrusted = %q", got)
	}
}

func TestVectorsSignals(t *testing.T) {
	var v struct {
		Signals []struct {
			Raw    any             `json:"raw"`
			Expect json.RawMessage `json:"expect"`
		} `json:"signals"`
	}
	testkit.LoadJSON(t, gateFixture, &v)
	if len(v.Signals) != 22 {
		t.Fatalf("expected 22 signals vectors, got %d", len(v.Signals))
	}
	for i, c := range v.Signals {
		got := httpkelid.ParseSignals(c.Raw)
		var want *testkit.SignalsJSON
		if string(c.Expect) != "null" {
			want = &testkit.SignalsJSON{}
			if err := json.Unmarshal(c.Expect, want); err != nil {
				t.Fatal(err)
			}
		}
		if !reflect.DeepEqual(got, want.Signals()) {
			t.Errorf("#%d: ParseSignals(%v) = %+v, want %s", i, c.Raw, got, c.Expect)
		}
	}
	_ = risk.ClientSignals{}
}

// Deviation 3 (coordinator): only 2xx/3xx count as success, only 401/403/422 as
// failure, everything else reports nothing (so a 404 or 500 cannot wipe the
// failure history of an account).
func TestOutcomeForStatus(t *testing.T) {
	for status := 100; status < 600; status++ {
		got, ok := httpkelid.OutcomeForStatus(status)
		switch {
		case status >= 200 && status < 400:
			if !ok || got != risk.Success {
				t.Errorf("%d: want success, got %q %v", status, got, ok)
			}
		case status == 401 || status == 403 || status == 422:
			if !ok || got != risk.Failure {
				t.Errorf("%d: want failure, got %q %v", status, got, ok)
			}
		default:
			if ok {
				t.Errorf("%d: want no report, got %q", status, got)
			}
		}
	}
}
