package ratelimit_test

import (
	"context"
	"errors"
	"testing"

	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/internal/testkit"
	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/ratelimit"
	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/store/memory"
)

func limiter(t *testing.T, policy ratelimit.StoreError) (*ratelimit.Limiter, *testkit.Clock, *testkit.RecordingStore) {
	clock := testkit.NewClock(1_700_000_000_000)
	rec := testkit.NewRecordingStore(memory.New(memory.Options{Clock: clock.Now}))
	l, err := ratelimit.New(ratelimit.Options{Store: rec, Clock: clock.Now, OnStoreError: policy,
		Rules: map[string]ratelimit.Rule{"sms": {Limit: 3, WindowSeconds: 60}, "ip": {Limit: 5, WindowSeconds: 30}}})
	if err != nil {
		t.Fatal(err)
	}
	return l, clock, rec
}

func TestWindowSlides(t *testing.T) {
	l, clock, _ := limiter(t, ratelimit.Deny)
	ctx := context.Background()
	for i := 0; i < 3; i++ {
		r, err := l.Consume(ctx, "sms", "u")
		if err != nil || !r.Allowed || r.Remaining != float64(2-i) {
			t.Fatalf("hit %d: %+v %v", i, r, err)
		}
		clock.Advance(10_000)
	}
	r, _ := l.Consume(ctx, "sms", "u")
	if r.Allowed || r.RetryAfterSeconds != 30 {
		t.Fatalf("4th hit at +30s: %+v (the oldest leaves in 30s)", r)
	}
	clock.Advance(30_001)
	if r, _ := l.Consume(ctx, "sms", "u"); !r.Allowed {
		t.Fatalf("window did not slide: %+v", r)
	}
	// keys are independent
	if r, _ := l.Consume(ctx, "sms", "other"); !r.Allowed || r.Remaining != 2 {
		t.Fatalf("%+v", r)
	}
}

func TestStoreFailurePolicy(t *testing.T) {
	ctx := context.Background()
	for _, tc := range []struct {
		policy ratelimit.StoreError
		want   bool
	}{{ratelimit.Deny, false}, {ratelimit.Allow, true}} {
		l, _, rec := limiter(t, tc.policy)
		rec.SetDown(true)
		r, err := l.Consume(ctx, "sms", "u")
		if err != nil || r.Allowed != tc.want {
			t.Errorf("policy %v: %+v %v, want allowed=%v", tc.policy, r, err, tc.want)
		}
	}
}

func TestUnknownRuleAndEmptyKeys(t *testing.T) {
	l, _, rec := limiter(t, ratelimit.Deny)
	ctx := context.Background()
	if _, err := l.Consume(ctx, "nope", "k"); !errors.Is(err, ratelimit.ErrUnknownRule) {
		t.Fatalf("%v", err)
	}
	r, err := l.ConsumeAll(ctx, []ratelimit.Pair{{Rule: "sms"}, {Rule: "ip"}})
	if err != nil || !r.Allowed {
		t.Fatalf("%+v %v", r, err)
	}
	if len(rec.TakeCalls()) != 0 {
		t.Fatal("empty keys must not touch the store")
	}
}

// Known limitation, kept for byte-identical store traffic with the reference and
// the PHP port (the vectors assert one windowHit per pair): ConsumeAll counts the
// pairs before a refusing one, so a refused attempt still uses up earlier rules.
func TestConsumeAllIsNotAtomicAcrossRules(t *testing.T) {
	l, _, _ := limiter(t, ratelimit.Deny)
	ctx := context.Background()
	for i := 0; i < 3; i++ {
		_, _ = l.Consume(ctx, "sms", "u") // sms is full
	}
	r, _ := l.ConsumeAll(ctx, []ratelimit.Pair{{Rule: "ip", Key: "1.1.1.1"}, {Rule: "sms", Key: "u"}})
	if r.Allowed || r.Rule != "sms" {
		t.Fatalf("%+v", r)
	}
	if again, _ := l.Consume(ctx, "ip", "1.1.1.1"); again.Remaining != 3 { // 5 - 1 (consumed by the refused attempt) - 1
		t.Fatalf("ip rule remaining %v: the refused attempt no longer counts earlier rules (update the docs and vectors)", again.Remaining)
	}
}
