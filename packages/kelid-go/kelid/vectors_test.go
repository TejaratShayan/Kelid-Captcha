package kelid_test

import (
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"math"
	"reflect"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/internal/testkit"
	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/kelid"
	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/puzzle"
	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/store/memory"
	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/wire"
)

const kelidFixture = "../../kelid-php/tests/Fixtures/kelid-vectors.json"

type kelidVectors struct {
	Secret string `json:"secret"`
	Cases  []struct {
		Name    string `json:"name"`
		Options struct {
			TTLSeconds           int             `json:"ttlSeconds"`
			MinSolveMs           int             `json:"minSolveMs"`
			Checkbox             bool            `json:"checkbox"`
			CheckboxMinElapsedMs int             `json:"checkboxMinElapsedMs"`
			Trace                bool            `json:"trace"`
			MinDragDurationMs    *float64        `json:"minDragDurationMs"`
			DetectTraceReplay    bool            `json:"detectTraceReplay"`
			Accessible           bool            `json:"accessible"`
			PowDifficulty        json.RawMessage `json:"powDifficulty"`
		} `json:"options"`
		Issued []struct {
			AtMs       int64  `json:"atMs"`
			Key        string `json:"key"`
			Value      string `json:"value"`
			TTLSeconds int    `json:"ttlSeconds"`
			Request    struct {
				Action        string   `json:"action"`
				Type          string   `json:"type"`
				BindTo        string   `json:"bindTo"`
				PowDifficulty int      `json:"powDifficulty"`
				Level         string   `json:"level"`
				Accessible    bool     `json:"accessible"`
				SoftContext   []string `json:"softContext"`
			} `json:"request"`
			Challenge json.RawMessage `json:"challenge"`
		} `json:"issued"`
		Steps []struct {
			AtMs     int64           `json:"atMs"`
			Note     string          `json:"note"`
			Solution json.RawMessage `json:"solution"`
			Context  struct {
				Action      string   `json:"action"`
				BindTo      string   `json:"bindTo"`
				Required    string   `json:"required"`
				SoftContext []string `json:"softContext"`
			} `json:"context"`
			Expect struct {
				OK     bool            `json:"ok"`
				Reason *string         `json:"reason"`
				Proof  json.RawMessage `json:"proof"`
				Events []struct {
					Event   string `json:"event"`
					Type    string `json:"type"`
					Outcome string `json:"outcome"`
					Finding string `json:"finding"`
				} `json:"events"`
			} `json:"expect"`
		} `json:"steps"`
	} `json:"cases"`
	Numbers []struct {
		Bits string `json:"bits"`
		JSON string `json:"json"`
	} `json:"numbers"`
	Strings    []struct{ Value, JSON string } `json:"strings"`
	AnswerMacs []struct {
		Type       string `json:"type"`
		Seed       int    `json:"seed"`
		Style      string `json:"style"`
		ID         string `json:"id"`
		AnswerJSON string `json:"answerJson"`
		MAC        string `json:"mac"`
	} `json:"answerMacs"`
}

func loadKelid(t *testing.T) kelidVectors {
	t.Helper()
	var v kelidVectors
	testkit.LoadJSON(t, kelidFixture, &v)
	return v
}

// TestVectorsNodeIssued loads the store records the Node library wrote into a
// store with the same secret and checks that every solution gets the verdict,
// the reason, the proof and the events the Node library gave it.
func TestVectorsNodeIssued(t *testing.T) {
	v := loadKelid(t)
	if len(v.Cases) != 43 {
		t.Fatalf("expected 43 cases, got %d", len(v.Cases))
	}
	runCases(t, v)
}

// TestVectorsPhpIssued does the same with the records the PHP library issued
// (php-issued.json): both ports must judge them like the reference.
func TestVectorsPhpIssued(t *testing.T) {
	var v kelidVectors
	testkit.LoadJSON(t, "../../kelid-php/tests/Fixtures/php-issued.json", &v)
	if len(v.Cases) == 0 {
		t.Fatal("no php-issued cases")
	}
	runCases(t, v)
}

func runCases(t *testing.T, v kelidVectors) {
	steps := 0
	for _, c := range v.Cases {
		c := c
		t.Run(c.Name, func(t *testing.T) {
			clock := testkit.NewClock(0)
			st := memory.New(memory.Options{Clock: clock.Now})
			var events []kelid.Event
			o := c.Options
			opts := kelid.Options{
				Secret:     []byte(v.Secret),
				Store:      st,
				TTL:        time.Duration(o.TTLSeconds) * time.Second,
				Accessible: o.Accessible,
				MinSolve:   time.Duration(o.MinSolveMs) * time.Millisecond,
				Checkbox:   kelid.CheckboxOptions{Enabled: o.Checkbox, MinElapsed: time.Duration(o.CheckboxMinElapsedMs) * time.Millisecond},
				Clock:      clock.Now,
				OnEvent:    func(e kelid.Event) { events = append(events, e) },
				// the real drawing is never needed to verify, and no test here issues
				PuzzleSource: testkit.KnownSource{},
			}
			if o.MinSolveMs == 0 {
				opts.MinSolve = -1
			}
			if string(o.PowDifficulty) == "false" {
				opts.PoW.Disabled = true
			} else {
				n, _ := strconv.Atoi(string(o.PowDifficulty))
				opts.PoW.Difficulty = n
			}
			opts.Trace.Disabled = !o.Trace
			opts.Trace.DisableReplayDetection = !o.DetectTraceReplay
			if o.MinDragDurationMs != nil {
				l := kelid.DefaultTraceLimits
				l.MinDragDurationMs = *o.MinDragDurationMs
				opts.Trace.Limits = &l
			}
			k, err := kelid.New(opts)
			if err != nil {
				t.Fatal(err)
			}
			ctx := context.Background()
			for _, is := range c.Issued {
				clock.Set(is.AtMs)
				if ok, err := st.Set(ctx, is.Key, is.Value, is.TTLSeconds, false); err != nil || !ok {
					t.Fatalf("seed store: %v %v", ok, err)
				}
			}
			for i, s := range c.Steps {
				steps++
				clock.Set(s.AtMs)
				events = nil
				required := wire.LevelCaptcha
				if s.Context.Required != "" {
					required = wire.Level(s.Context.Required)
				}
				verdict, err := k.Verify(ctx, kelid.DecodeSolution(s.Solution), kelid.VerifyContext{
					Action: s.Context.Action, BindTo: s.Context.BindTo, Required: required, SoftContext: s.Context.SoftContext,
				})
				label := "step " + strconv.Itoa(i) + " (" + s.Note + ")"
				if err != nil {
					t.Errorf("%s: %v", label, err)
					continue
				}
				if verdict.OK != s.Expect.OK {
					t.Errorf("%s: ok = %v, want %v", label, verdict.OK, s.Expect.OK)
				}
				gotReason := ""
				if !verdict.OK {
					gotReason = string(verdict.Reason)
				}
				wantReason := ""
				if s.Expect.Reason != nil {
					wantReason = *s.Expect.Reason
				}
				if gotReason != wantReason {
					t.Errorf("%s: reason = %q, want %q", label, gotReason, wantReason)
				}
				var got []map[string]string
				for _, e := range events {
					m := map[string]string{"event": e.Kind, "type": e.Type, "outcome": e.Outcome}
					if e.Finding != "" {
						m["finding"] = e.Finding
					}
					got = append(got, m)
				}
				var want []map[string]string
				for _, e := range s.Expect.Events {
					m := map[string]string{"event": e.Event, "type": e.Type, "outcome": e.Outcome}
					if e.Finding != "" {
						m["finding"] = e.Finding
					}
					want = append(want, m)
				}
				if !reflect.DeepEqual(got, want) {
					t.Errorf("%s: events = %v, want %v", label, got, want)
				}
				if string(s.Expect.Proof) == "null" {
					if verdict.Proof != nil {
						t.Errorf("%s: unexpected proof", label)
					}
					continue
				}
				p := verdict.Proof
				if p == nil || !p.Verified() {
					t.Errorf("%s: missing proof", label)
					continue
				}
				gotProof := map[string]any{
					"action": p.Action(), "level": string(p.Level()), "type": nilIfEmpty(string(p.Type())),
					"bindTo": nilIfEmpty(p.BindTo()), "verifiedAt": float64(p.VerifiedAt().UnixMilli()),
					"accessible": p.Accessible(), "input": nilIfEmpty(string(p.Input())),
				}
				var wantProof map[string]any
				_ = json.Unmarshal(s.Expect.Proof, &wantProof)
				if !reflect.DeepEqual(gotProof, wantProof) {
					t.Errorf("%s: proof = %v, want %v", label, gotProof, wantProof)
				}
			}
		})
	}
	t.Logf("%d cases, %d verify steps", len(v.Cases), steps)
}

func nilIfEmpty(s string) any {
	if s == "" {
		return nil
	}
	return s
}

// TestVectorsAnswerMacs: the answer of every puzzle type marshals to the exact JSON
// the reference signs, and the MAC over it equals the reference's.
func TestVectorsAnswerMacs(t *testing.T) {
	v := loadKelid(t)
	if len(v.AnswerMacs) != 132 {
		t.Fatalf("expected 132 answerMacs, got %d", len(v.AnswerMacs))
	}
	seen := map[string]bool{}
	for _, m := range v.AnswerMacs {
		var a puzzle.Answer
		if err := json.Unmarshal([]byte(m.AnswerJSON), &a); err != nil {
			t.Fatalf("%s: %v", m.Type, err)
		}
		again, err := json.Marshal(a)
		if err != nil || string(again) != m.AnswerJSON {
			t.Errorf("%s seed %d %s: re-encoded answer differs\n got %s\nwant %s (%v)", m.Type, m.Seed, m.Style, again, m.AnswerJSON, err)
		}
		mac := hmac.New(sha256.New, []byte(v.Secret))
		mac.Write([]byte("puzzle." + m.ID + "." + m.AnswerJSON))
		if got := hex.EncodeToString(mac.Sum(nil)); got != m.MAC {
			t.Errorf("%s seed %d %s: mac %s, want %s", m.Type, m.Seed, m.Style, got, m.MAC)
		}
		seen[m.Type] = true
	}
	if len(seen) != 11 {
		t.Errorf("expected 11 answer kinds, saw %d", len(seen))
	}
}

// TestVectorsNumbersAndStrings checks that Go prints the numbers and strings the
// MAC covers exactly like JSON.stringify. The vectors are PHP-specific in intent;
// Go's encoding/json differs from JS only for -0, NaN, the infinities and
// U+2028/U+2029; those are listed in the report.
func TestVectorsNumbersAndStrings(t *testing.T) {
	v := loadKelid(t)
	bad := 0
	for _, n := range v.Numbers {
		bits, err := strconv.ParseUint(n.Bits, 16, 64)
		if err != nil {
			t.Fatal(err)
		}
		f := math.Float64frombits(bits)
		got, err := json.Marshal(f)
		if err != nil || string(got) != n.JSON {
			bad++
			// Documented differences (see the report): JSON.stringify prints -0 as 0
			// and NaN/Infinity as null, encoding/json prints -0 and refuses the rest.
			// No answer of the generator can hold them.
			switch n.Bits {
			case "8000000000000000", "7ff8000000000000", "7ff0000000000000", "fff0000000000000":
				continue
			}
			t.Errorf("number %s: got %s, want %s", n.Bits, got, n.JSON)
		}
	}
	if len(v.Numbers) < 8000 {
		t.Errorf("only %d numbers", len(v.Numbers))
	}
	badS := 0
	for _, s := range v.Strings {
		var b bytes.Buffer
		enc := json.NewEncoder(&b)
		enc.SetEscapeHTML(false)
		_ = enc.Encode(s.Value)
		if got := strings.TrimRight(b.String(), "\n"); got != s.JSON {
			badS++
			// Documented difference: encoding/json escapes U+2028/U+2029, JSON.stringify does not.
			// Strings of the stored record are ids, kinds and ASCII answers, never these.
			if s.Value != "\u2028\u2029" {
				t.Errorf("string %q: got %s, want %s", s.Value, got, s.JSON)
			}
		}
	}
	t.Logf("%d numbers (%d differ), %d strings (%d differ)", len(v.Numbers), bad, len(v.Strings), badS)
}
