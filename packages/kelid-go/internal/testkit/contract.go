package testkit

import (
	"context"
	"fmt"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/store"
)

// StoreContract runs the behavioural contract every store.Store must keep. mk
// returns a fresh, empty store reading time from the clock.
func StoreContract(t *testing.T, mk func(t *testing.T, clock func() time.Time) store.Store) {
	ctx := context.Background()
	fresh := func(t *testing.T) (store.Store, *Clock) {
		c := NewClock(1_700_000_000_000)
		return mk(t, c.Now), c
	}
	must := func(t *testing.T, err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	t.Run("set get del and ttl", func(t *testing.T) {
		s, c := fresh(t)
		ok, err := s.Set(ctx, "k", "v", 10, false)
		must(t, err)
		if !ok {
			t.Fatal("set refused")
		}
		v, found, err := s.Get(ctx, "k")
		must(t, err)
		if !found || v != "v" {
			t.Fatalf("get = %q %v", v, found)
		}
		c.Advance(9_999)
		if _, found, _ := s.Get(ctx, "k"); !found {
			t.Fatal("expired too early")
		}
		c.Advance(2)
		if _, found, _ := s.Get(ctx, "k"); found {
			t.Fatal("still there after the ttl")
		}
		_, _ = s.Set(ctx, "a", "1", 10, false)
		_, _ = s.Set(ctx, "b", "2", 10, false)
		n, err := s.Del(ctx, "a", "b", "missing")
		must(t, err)
		if n != 2 {
			t.Fatalf("del = %d", n)
		}
	})
	t.Run("set nx", func(t *testing.T) {
		s, c := fresh(t)
		if ok, _ := s.Set(ctx, "k", "1", 10, true); !ok {
			t.Fatal("first nx refused")
		}
		if ok, _ := s.Set(ctx, "k", "2", 10, true); ok {
			t.Fatal("second nx accepted")
		}
		if v, _, _ := s.Get(ctx, "k"); v != "1" {
			t.Fatalf("nx overwrote: %q", v)
		}
		c.Advance(11_000)
		if ok, _ := s.Set(ctx, "k", "3", 10, true); !ok {
			t.Fatal("nx after expiry refused")
		}
	})
	t.Run("getdel is atomic: one winner", func(t *testing.T) {
		s, _ := fresh(t)
		for round := 0; round < 10; round++ {
			key := fmt.Sprintf("once-%d", round)
			_, _ = s.Set(ctx, key, "secret", 60, false)
			var wins atomic.Int32
			var wg sync.WaitGroup
			for i := 0; i < 24; i++ {
				wg.Add(1)
				go func() {
					defer wg.Done()
					if v, found, err := s.GetDel(ctx, key); err == nil && found && v == "secret" {
						wins.Add(1)
					}
				}()
			}
			wg.Wait()
			if wins.Load() != 1 {
				t.Fatalf("round %d: %d winners", round, wins.Load())
			}
		}
	})
	t.Run("getdel of an expired key finds nothing", func(t *testing.T) {
		s, c := fresh(t)
		_, _ = s.Set(ctx, "k", "v", 5, false)
		c.Advance(6000)
		if _, found, _ := s.GetDel(ctx, "k"); found {
			t.Fatal("returned an expired value")
		}
	})
	t.Run("incr counts atomically", func(t *testing.T) {
		s, c := fresh(t)
		var wg sync.WaitGroup
		for i := 0; i < 20; i++ {
			wg.Add(1)
			go func() { defer wg.Done(); _, _ = s.Incr(ctx, "n", 60) }()
		}
		wg.Wait()
		n, err := s.Incr(ctx, "n", 60)
		must(t, err)
		if n != 21 {
			t.Fatalf("incr = %d", n)
		}
		c.Advance(61_000)
		if n, _ := s.Incr(ctx, "n", 60); n != 1 {
			t.Fatalf("counter did not expire: %d", n)
		}
	})
	t.Run("windowHit never exceeds the limit", func(t *testing.T) {
		s, c := fresh(t)
		now := c.Ms()
		var allowed atomic.Int32
		var wg sync.WaitGroup
		for i := 0; i < 30; i++ {
			wg.Add(1)
			go func() {
				defer wg.Done()
				if r, err := s.WindowHit(ctx, "w", now, 60_000, 5); err == nil && r.Allowed {
					allowed.Add(1)
				}
			}()
		}
		wg.Wait()
		if allowed.Load() != 5 {
			t.Fatalf("%d allowed, want 5", allowed.Load())
		}
		r, _ := s.WindowHit(ctx, "w", now+1000, 60_000, 5)
		if r.Allowed || r.Count != 5 || r.RetryAfterMs <= 0 || r.RetryAfterMs > 60_000 {
			t.Fatalf("full window: %+v", r)
		}
		r, _ = s.WindowHit(ctx, "w", now+60_001, 60_000, 5)
		if !r.Allowed || r.Count != 1 {
			t.Fatalf("window did not slide: %+v", r)
		}
	})
	t.Run("windowAdd and windowCount", func(t *testing.T) {
		s, c := fresh(t)
		now := c.Ms()
		for i := 0; i < 5; i++ {
			must(t, s.WindowAdd(ctx, "f", now+int64(i)*1000, 86_400_000, 3))
		}
		n, err := s.WindowCount(ctx, "f", 0)
		must(t, err)
		if n != 3 { // bounded by maxEntries, newest kept
			t.Fatalf("count = %d, want 3", n)
		}
		if n, _ := s.WindowCount(ctx, "f", now+4000); n != 1 {
			t.Fatalf("since: %d", n)
		}
		if n, _ := s.WindowCount(ctx, "nothing", 0); n != 0 {
			t.Fatalf("missing key: %d", n)
		}
	})
	t.Run("distinct sets", func(t *testing.T) {
		s, c := fresh(t)
		for _, m := range []string{"a", "b", "a", "c"} {
			_, err := s.DistinctAdd(ctx, "d", m, 60, 3)
			must(t, err)
		}
		if n, _ := s.DistinctCount(ctx, "d"); n != 3 {
			t.Fatalf("count %d", n)
		}
		// the set stops growing at the limit
		if n, _ := s.DistinctAdd(ctx, "d", "z", 60, 3); n != 3 {
			t.Fatalf("grew past the limit: %d", n)
		}
		if has, _ := s.DistinctHas(ctx, "d", "b"); !has {
			t.Fatal("member missing")
		}
		if has, _ := s.DistinctHas(ctx, "d", "nope"); has {
			t.Fatal("phantom member")
		}
		c.Advance(61_000)
		if n, _ := s.DistinctCount(ctx, "d"); n != 0 {
			t.Fatalf("set did not expire: %d", n)
		}
	})
	t.Run("hostile keys and values are data, not syntax", func(t *testing.T) {
		s, _ := fresh(t)
		for _, k := range []string{"a'; DROP TABLE x; --", "\u202e", "%_"} {
			if _, err := s.Set(ctx, k, "v'\"\\", 10, false); err != nil {
				t.Fatalf("%q: %v", k, err)
			}
			if v, found, _ := s.Get(ctx, k); !found || v != "v'\"\\" {
				t.Fatalf("%q round trip: %q %v", k, v, found)
			}
		}
	})
	t.Run("context is honoured", func(t *testing.T) {
		s, _ := fresh(t)
		cctx, cancel := context.WithCancel(ctx)
		cancel()
		if _, _, err := s.Get(cctx, "k"); err == nil {
			t.Fatal("a cancelled context must fail the call")
		}
	})
}
