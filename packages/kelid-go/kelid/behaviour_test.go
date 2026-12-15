package kelid_test

import (
	"context"
	"encoding/json"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/internal/testkit"
	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/kelid"
	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/store/memory"
	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/wire"
)

type world struct {
	k      *kelid.Kelid
	clock  *testkit.Clock
	events []kelid.Event
	mu     sync.Mutex
}

func newWorld(t *testing.T, mod func(*kelid.Options)) *world {
	t.Helper()
	w := &world{clock: testkit.NewClock(1_700_000_000_000)}
	o := kelid.Options{
		Secret:       []byte(testkit.Secret),
		Store:        memory.New(memory.Options{Clock: w.clock.Now}),
		Clock:        w.clock.Now,
		Random:       testkit.NewMulberry(42),
		PuzzleSource: testkit.KnownSource{},
		PoW:          kelid.PoWOptions{Difficulty: 300},
		Trace:        kelid.TraceOptions{Disabled: true}, // the behaviour under test is not the motion check
		OnEvent: func(e kelid.Event) {
			w.mu.Lock()
			w.events = append(w.events, e)
			w.mu.Unlock()
		},
	}
	if mod != nil {
		mod(&o)
	}
	k, err := kelid.New(o)
	if err != nil {
		t.Fatal(err)
	}
	w.k = k
	return w
}

func (w *world) issue(t *testing.T, r kelid.IssueRequest) *kelid.Challenge {
	t.Helper()
	ch, err := w.k.Issue(context.Background(), r)
	if err != nil {
		t.Fatal(err)
	}
	w.clock.Advance(5000) // a person needs a moment (MinSolve)
	return ch
}

func (w *world) verify(t *testing.T, sol any, vc kelid.VerifyContext) kelid.Verdict {
	t.Helper()
	// through JSON, like a request body
	b, _ := json.Marshal(sol)
	v, err := w.k.Verify(context.Background(), kelid.DecodeSolution(b), vc)
	if err != nil {
		t.Fatal(err)
	}
	return v
}

func TestSingleUseUnderParallelRedeem(t *testing.T) {
	for round := 0; round < 20; round++ {
		w := newWorld(t, nil)
		ch := w.issue(t, kelid.IssueRequest{Action: "login", Type: wire.Slider})
		b, _ := json.Marshal(testkit.Solution(ch))
		var ok, expired, other atomic.Int32
		var wg sync.WaitGroup
		start := make(chan struct{})
		for i := 0; i < 32; i++ {
			wg.Add(1)
			go func() {
				defer wg.Done()
				<-start
				v, err := w.k.Verify(context.Background(), kelid.DecodeSolution(b), kelid.VerifyContext{Action: "login"})
				switch {
				case err != nil:
					other.Add(1)
				case v.OK:
					ok.Add(1)
				case v.Reason == wire.ReasonExpired:
					expired.Add(1)
				default:
					other.Add(1)
				}
			}()
		}
		close(start)
		wg.Wait()
		if ok.Load() != 1 || expired.Load() != 31 || other.Load() != 0 {
			t.Fatalf("round %d: ok=%d expired=%d other=%d, want exactly one success", round, ok.Load(), expired.Load(), other.Load())
		}
	}
}

func TestWrongAnswerBurnsTheChallenge(t *testing.T) {
	for _, typ := range wire.DefaultTypes {
		w := newWorld(t, nil)
		ch := w.issue(t, kelid.IssueRequest{Action: "login", Type: typ})
		if v := w.verify(t, testkit.WrongSolution(ch), kelid.VerifyContext{Action: "login"}); v.OK || v.Reason != wire.ReasonInvalid || v.Proof != nil {
			t.Fatalf("%s: wrong answer gave %+v", typ, v)
		}
		// the right answer to the same challenge no longer works
		if v := w.verify(t, testkit.Solution(ch), kelid.VerifyContext{Action: "login"}); v.OK || v.Reason != wire.ReasonExpired {
			t.Fatalf("%s: burned challenge gave %+v", typ, v)
		}
	}
}

func TestEveryTypeIsAcceptedOnceWithTheRightAnswer(t *testing.T) {
	for _, typ := range wire.DefaultTypes {
		w := newWorld(t, nil)
		ch := w.issue(t, kelid.IssueRequest{Action: "login", Type: typ})
		v := w.verify(t, testkit.Solution(ch), kelid.VerifyContext{Action: "login"})
		if !v.OK || v.Proof == nil || !v.Proof.Verified() || v.Proof.Type() != typ || v.Proof.Action() != "login" {
			t.Fatalf("%s: %+v", typ, v)
		}
	}
}

func TestActionAndBindingMismatchAreExpired(t *testing.T) {
	cases := []struct {
		name string
		vc   kelid.VerifyContext
	}{
		{"other action", kelid.VerifyContext{Action: "signup", BindTo: "dev-1"}},
		{"other binding", kelid.VerifyContext{Action: "login", BindTo: "dev-2"}},
		{"missing binding", kelid.VerifyContext{Action: "login"}},
	}
	for _, c := range cases {
		w := newWorld(t, nil)
		ch := w.issue(t, kelid.IssueRequest{Action: "login", BindTo: "dev-1", Type: wire.Slider})
		v := w.verify(t, testkit.Solution(ch), c.vc)
		if v.OK || v.Reason != wire.ReasonExpired {
			t.Errorf("%s: %+v, want expired", c.name, v)
		}
		// consumed by the attempt: the right context no longer works either
		if v := w.verify(t, testkit.Solution(ch), kelid.VerifyContext{Action: "login", BindTo: "dev-1"}); v.OK {
			t.Errorf("%s: the challenge survived a mismatch", c.name)
		}
	}
}

// The client is only ever told "expired" or "invalid", whichever check fired.
func TestNeverRevealsWhichCheckFailed(t *testing.T) {
	type attempt struct {
		name   string
		mutate func(w *world, ch *kelid.Challenge, sol map[string]any) kelid.VerifyContext
		want   wire.FailureReason
	}
	ctx := kelid.VerifyContext{Action: "login"}
	attempts := []attempt{
		{"wrong answer", func(w *world, ch *kelid.Challenge, s map[string]any) kelid.VerifyContext {
			s["x"], s["y"] = 1.0, 1.0
			return ctx
		}, wire.ReasonInvalid},
		{"wrong proof of work", func(w *world, ch *kelid.Challenge, s map[string]any) kelid.VerifyContext {
			s["powNumber"] = s["powNumber"].(float64) + 1
			return ctx
		}, wire.ReasonInvalid},
		{"wrong type", func(w *world, ch *kelid.Challenge, s map[string]any) kelid.VerifyContext {
			s["type"] = "rotate"
			return ctx
		}, wire.ReasonInvalid},
		{"too fast", func(w *world, ch *kelid.Challenge, s map[string]any) kelid.VerifyContext {
			w.clock.Advance(-4900)
			return ctx
		}, wire.ReasonInvalid},
		{"other action", func(w *world, ch *kelid.Challenge, s map[string]any) kelid.VerifyContext {
			return kelid.VerifyContext{Action: "other"}
		}, wire.ReasonExpired},
		{"unknown id", func(w *world, ch *kelid.Challenge, s map[string]any) kelid.VerifyContext {
			s["id"] = "00000000000000000000000000000000"
			return ctx
		}, wire.ReasonExpired},
		{"expired", func(w *world, ch *kelid.Challenge, s map[string]any) kelid.VerifyContext {
			w.clock.Advance(200_000)
			return ctx
		}, wire.ReasonExpired},
		{"malformed", func(w *world, ch *kelid.Challenge, s map[string]any) kelid.VerifyContext {
			s["id"] = 5
			return ctx
		}, wire.ReasonInvalid},
	}
	for _, a := range attempts {
		w := newWorld(t, nil)
		ch := w.issue(t, kelid.IssueRequest{Action: "login", Type: wire.Slider})
		sol := testkit.Solution(ch)
		vc := a.mutate(w, ch, sol)
		v := w.verify(t, sol, vc)
		if v.OK || v.Reason != a.want || v.Proof != nil {
			t.Errorf("%s: %+v, want reason %s", a.name, v, a.want)
		}
		// the public shape of a refusal carries nothing but the reason
		if b, _ := json.Marshal(v); len(b) > 0 {
			var m map[string]any
			_ = json.Unmarshal(b, &m)
			for k := range m {
				if k != "OK" && k != "Reason" && k != "Proof" {
					t.Errorf("%s: verdict leaks field %q", a.name, k)
				}
			}
		}
	}
}

func TestProofCannotBeForged(t *testing.T) {
	var zero kelid.Proof
	if zero.Verified() {
		t.Fatal("the zero Proof must not be verified")
	}
	var nilProof *kelid.Proof
	if nilProof.Verified() {
		t.Fatal("a nil Proof must not be verified")
	}
	w := newWorld(t, nil)
	ch := w.issue(t, kelid.IssueRequest{Action: "login", Type: wire.Slider})
	v := w.verify(t, testkit.Solution(ch), kelid.VerifyContext{Action: "login"})
	if !v.OK || !v.Proof.Verified() {
		t.Fatalf("%+v", v)
	}
	cp := *v.Proof // a copy of a real proof stays a real proof, the zero one never is
	if !cp.Verified() {
		t.Fatal("copy lost the mark")
	}
}

func TestChallengeWireFormat(t *testing.T) {
	w := newWorld(t, nil)
	ch, err := w.k.Issue(context.Background(), kelid.IssueRequest{Action: "login", Type: wire.Slider})
	if err != nil {
		t.Fatal(err)
	}
	b, _ := json.Marshal(ch)
	var m map[string]any
	_ = json.Unmarshal(b, &m)
	if m["issuedAt"] != "2023-11-14T22:13:20.000Z" || m["expiresAt"] != "2023-11-14T22:15:20.000Z" {
		t.Errorf("timestamps: %v %v", m["issuedAt"], m["expiresAt"])
	}
	if _, leaks := m["puzzle"]; leaks {
		t.Error("the answer leaks")
	}
	if !json.Valid(b) || len(ch.ID) != 32 {
		t.Errorf("bad challenge %s", b)
	}
}

func TestTTLBoundary(t *testing.T) {
	w := newWorld(t, nil)
	ch, _ := w.k.Issue(context.Background(), kelid.IssueRequest{Action: "login", Type: wire.Slider})
	w.clock.Advance(120_000) // exactly the ttl: gone
	if v := w.verify(t, testkit.Solution(ch), kelid.VerifyContext{Action: "login"}); v.OK || v.Reason != wire.ReasonExpired {
		t.Fatalf("%+v", v)
	}
	ch, _ = w.k.Issue(context.Background(), kelid.IssueRequest{Action: "login", Type: wire.Slider})
	w.clock.Advance(119_000)
	if v := w.verify(t, testkit.Solution(ch), kelid.VerifyContext{Action: "login"}); !v.OK {
		t.Fatalf("a challenge one second before its end must work: %+v", v)
	}
}

func TestOptionsAreValidated(t *testing.T) {
	bad := []kelid.Options{
		{Secret: []byte("short"), Store: memory.New(memory.Options{})},
		{Secret: []byte(testkit.Secret)},
		{Secret: []byte(testkit.Secret), Store: memory.New(memory.Options{}), TTL: time.Second},
		{Secret: []byte(testkit.Secret), Store: memory.New(memory.Options{}), TTL: 2 * time.Hour},
		{Secret: []byte(testkit.Secret), Store: memory.New(memory.Options{}), Checkbox: kelid.CheckboxOptions{Enabled: true}, PoW: kelid.PoWOptions{Disabled: true}},
	}
	for i, o := range bad {
		o.PuzzleSource = testkit.KnownSource{}
		if _, err := kelid.New(o); err == nil {
			t.Errorf("#%d: expected a configuration error", i)
		}
	}
}
