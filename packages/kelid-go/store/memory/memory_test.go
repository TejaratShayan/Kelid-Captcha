package memory_test

import (
	"context"
	"fmt"
	"testing"
	"time"

	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/internal/testkit"
	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/store"
	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/store/memory"
)

func TestContract(t *testing.T) {
	testkit.StoreContract(t, func(_ *testing.T, clock func() time.Time) store.Store {
		return memory.New(memory.Options{Clock: clock})
	})
}

// Deviation 1 (coordinator): the store is bounded, evicts by LAST WRITE from the
// head only until it is back at MaxKeys, and sweeps expired keys only every N
// operations, so a full store does not pay a full scan per write.
func TestBoundedAndEvictsLeastRecentlyWritten(t *testing.T) {
	ctx := context.Background()
	clock := testkit.NewClock(1_000_000)
	s := memory.New(memory.Options{Clock: clock.Now, MaxKeys: 100})
	for i := 0; i < 1000; i++ {
		_, _ = s.Set(ctx, fmt.Sprintf("k%d", i), "v", 3600, false)
		if s.Len() > 100 {
			t.Fatalf("store grew to %d keys", s.Len())
		}
	}
	if s.Len() != 100 {
		t.Fatalf("len = %d, want 100", s.Len())
	}
	if _, found, _ := s.Get(ctx, "k999"); !found {
		t.Fatal("newest key evicted")
	}
	if _, found, _ := s.Get(ctx, "k0"); found {
		t.Fatal("oldest key kept")
	}
}

func TestRewriteRefreshesPosition(t *testing.T) {
	ctx := context.Background()
	s := memory.New(memory.Options{Clock: testkit.NewClock(1).Now, MaxKeys: 3})
	for _, k := range []string{"a", "b", "c"} {
		_, _ = s.Set(ctx, k, "1", 60, false)
	}
	_, _ = s.Set(ctx, "a", "2", 60, false) // a is now the most recently written
	_, _ = s.Set(ctx, "d", "1", 60, false) // evicts the head: b
	for k, want := range map[string]bool{"a": true, "b": false, "c": true, "d": true} {
		if _, found, _ := s.Get(ctx, k); found != want {
			t.Errorf("%s present = %v, want %v", k, found, want)
		}
	}
	// counters and windows count as writes too
	s2 := memory.New(memory.Options{Clock: testkit.NewClock(1).Now, MaxKeys: 3})
	_, _ = s2.Incr(ctx, "n", 60)
	_, _ = s2.Set(ctx, "x", "1", 60, false)
	_, _ = s2.Set(ctx, "y", "1", 60, false)
	_, _ = s2.Incr(ctx, "n", 60)
	_, _ = s2.Set(ctx, "z", "1", 60, false) // evicts x, not the freshly bumped counter
	if n, _ := s2.Incr(ctx, "n", 60); n != 3 {
		t.Errorf("counter lost its place: %d", n)
	}
}

func TestExpiredKeysAreSweptAndOnlyAsMuchAsNeededIsEvicted(t *testing.T) {
	ctx := context.Background()
	clock := testkit.NewClock(1_000_000)
	s := memory.New(memory.Options{Clock: clock.Now, MaxKeys: 50})
	for i := 0; i < 50; i++ {
		_, _ = s.Set(ctx, fmt.Sprintf("old%d", i), "v", 1, false)
	}
	clock.Advance(5000)
	for i := 0; i < 600; i++ { // enough operations to trigger a sweep
		_, _ = s.Set(ctx, fmt.Sprintf("new%d", i%10), "v", 3600, false)
	}
	if s.Len() > 10 {
		t.Errorf("expired keys were not swept: %d keys", s.Len())
	}
	for i := 0; i < 10; i++ {
		if _, found, _ := s.Get(ctx, fmt.Sprintf("new%d", i)); !found {
			t.Errorf("live key new%d evicted", i)
		}
	}
}

func TestWritesStayCheapWhenFull(t *testing.T) {
	ctx := context.Background()
	s := memory.New(memory.Options{Clock: testkit.NewClock(1).Now, MaxKeys: 20_000})
	for i := 0; i < 20_000; i++ {
		_, _ = s.Set(ctx, fmt.Sprintf("k%d", i), "v", 3600, false)
	}
	start := time.Now()
	for i := 0; i < 20_000; i++ { // each write at a full store: must be O(1) amortised
		_, _ = s.Set(ctx, fmt.Sprintf("n%d", i), "v", 3600, false)
	}
	if d := time.Since(start); d > 5*time.Second {
		t.Fatalf("20k writes into a full store took %v: the full-store path is not O(1)", d)
	}
}
