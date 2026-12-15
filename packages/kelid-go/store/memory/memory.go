// Package memory is the in-memory store of Kelid, for tests, development and
// single-process deployments. It is a port of packages/kelid/src/stores/memory.ts.
//
// It is NOT for several instances: every process would hold its own
// challenges, so a challenge issued by one instance could not be verified by
// another, and rate limits would multiply. Use store/pgstore there.
//
// The store is safe for concurrent use (one mutex makes every method atomic)
// and bounded: it holds at most MaxKeys keys and evicts the oldest first.
package memory

import (
	"container/list"
	"context"
	"slices"
	"strconv"
	"sync"
	"time"

	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/store"
)

// DefaultMaxKeys is the key cap when Options.MaxKeys is zero.
const DefaultMaxKeys = 100_000

// sweepEvery is how many mutating operations pass between sweeps of expired keys.
const sweepEvery = 256

// Options configures a Store.
type Options struct {
	// Clock is the time source (tests). Default time.Now.
	Clock func() time.Time
	// MaxKeys is the most keys held at once; the oldest key is evicted beyond
	// it. Default DefaultMaxKeys.
	MaxKeys int
}

type kind uint8

const (
	kindValue kind = iota
	kindCounter
	kindWindow
	kindSet
)

type entry struct {
	key       string
	kind      kind
	value     string
	counter   int64
	events    []int64
	members   map[string]struct{}
	expiresAt int64
	elem      *list.Element // position in the insertion order
}

// Store is an in-memory store.Store.
type Store struct {
	mu      sync.Mutex
	clock   func() time.Time
	maxKeys int
	entries map[string]*entry
	order   *list.List // *entry, oldest first
	ops     int
}

var _ store.Store = (*Store)(nil)

// New returns an empty store.
func New(opts Options) *Store {
	s := &Store{clock: opts.Clock, maxKeys: opts.MaxKeys, entries: map[string]*entry{}, order: list.New()}
	if s.clock == nil {
		s.clock = time.Now
	}
	if s.maxKeys <= 0 {
		s.maxKeys = DefaultMaxKeys
	}
	return s
}

// Len is the number of keys currently held (expired ones not yet swept included).
func (s *Store) Len() int {
	s.mu.Lock()
	defer s.mu.Unlock()
	return len(s.entries)
}

func (s *Store) now() int64 { return s.clock().UnixMilli() }

func (s *Store) remove(e *entry) {
	delete(s.entries, e.key)
	s.order.Remove(e.elem)
}

// live returns the unexpired entry of key, deleting an expired one.
func (s *Store) live(key string) *entry {
	e := s.entries[key]
	if e == nil {
		return nil
	}
	if e.expiresAt <= s.now() {
		s.remove(e)
		return nil
	}
	return e
}

// put stores a fresh entry for key at the most recently written end of the
// eviction order (a write refreshes a key, so hot keys such as rate-limit and
// risk windows are evicted last; the reference keeps the first-insert position,
// which evicts exactly those first).
func (s *Store) put(key string, e *entry) *entry {
	e.key = key
	if old := s.entries[key]; old != nil {
		e.elem = old.elem
		e.elem.Value = e
		s.order.MoveToBack(e.elem)
	} else {
		e.elem = s.order.PushBack(e)
	}
	s.entries[key] = e
	// The hard cap is enforced from the head of the order after the write.
	for len(s.entries) > s.maxKeys {
		s.remove(s.order.Front().Value.(*entry))
	}
	return e
}

// touch marks an in-place write of e as the most recent.
func (s *Store) touch(e *entry) { s.order.MoveToBack(e.elem) }

// housekeeping sweeps expired keys now and then and enforces the hard cap.
func (s *Store) housekeeping() {
	s.ops++
	// The full sweep runs every sweepEvery operations only; the cap is enforced
	// from the head of the eviction order, so a full store costs O(1) per write
	// amortised instead of a sweep per write.
	if s.ops%sweepEvery == 0 {
		now := s.now()
		for el := s.order.Front(); el != nil; {
			next := el.Next()
			if e := el.Value.(*entry); e.expiresAt <= now {
				s.remove(e)
			}
			el = next
		}
	}
}

// Set implements store.Store.
func (s *Store) Set(ctx context.Context, key, value string, ttlSeconds int, nx bool) (bool, error) {
	if err := ctx.Err(); err != nil {
		return false, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	s.housekeeping()
	if nx && s.live(key) != nil {
		return false, nil
	}
	s.put(key, &entry{kind: kindValue, value: value, expiresAt: s.now() + int64(ttlSeconds)*1000})
	return true, nil
}

// Get implements store.Store. A counter reads as its decimal text.
func (s *Store) Get(ctx context.Context, key string) (string, bool, error) {
	if err := ctx.Err(); err != nil {
		return "", false, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	switch e := s.live(key); {
	case e == nil:
		return "", false, nil
	case e.kind == kindValue:
		return e.value, true, nil
	case e.kind == kindCounter:
		return strconv.FormatInt(e.counter, 10), true, nil
	}
	return "", false, nil
}

// GetDel implements store.Store.
func (s *Store) GetDel(ctx context.Context, key string) (string, bool, error) {
	if err := ctx.Err(); err != nil {
		return "", false, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	e := s.live(key)
	if e == nil {
		return "", false, nil
	}
	s.remove(e)
	if e.kind != kindValue {
		return "", false, nil
	}
	return e.value, true, nil
}

// Del implements store.Store.
func (s *Store) Del(ctx context.Context, keys ...string) (int, error) {
	if err := ctx.Err(); err != nil {
		return 0, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	removed := 0
	for _, key := range keys {
		if e := s.live(key); e != nil {
			removed++
			s.remove(e)
		}
	}
	return removed, nil
}

// Incr implements store.Store.
func (s *Store) Incr(ctx context.Context, key string, ttlSeconds int) (int64, error) {
	if err := ctx.Err(); err != nil {
		return 0, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	s.housekeeping()
	if e := s.live(key); e != nil && e.kind == kindCounter {
		e.counter++
		s.touch(e)
		return e.counter, nil
	}
	s.put(key, &entry{kind: kindCounter, counter: 1, expiresAt: s.now() + int64(ttlSeconds)*1000})
	return 1, nil
}

// window returns the live window entry of key, or a fresh one expiring at expiresAt.
func (s *Store) window(key string, expiresAt int64) *entry {
	if e := s.live(key); e != nil && e.kind == kindWindow {
		return e
	}
	return s.put(key, &entry{kind: kindWindow, expiresAt: expiresAt})
}

// WindowHit implements store.Store.
func (s *Store) WindowHit(ctx context.Context, key string, nowMs, windowMs int64, limit int) (store.WindowResult, error) {
	if err := ctx.Err(); err != nil {
		return store.WindowResult{}, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	s.housekeeping()
	e := s.window(key, nowMs+windowMs)
	e.events = slices.DeleteFunc(e.events, func(at int64) bool { return at <= nowMs-windowMs })
	if len(e.events) >= limit {
		oldest := nowMs
		if len(e.events) > 0 {
			oldest = e.events[0]
		}
		return store.WindowResult{Count: len(e.events), RetryAfterMs: max(1, oldest+windowMs-nowMs)}, nil
	}
	e.events = append(e.events, nowMs)
	e.expiresAt = nowMs + windowMs
	s.touch(e)
	return store.WindowResult{Allowed: true, Count: len(e.events)}, nil
}

// WindowAdd implements store.Store.
func (s *Store) WindowAdd(ctx context.Context, key string, nowMs, retainMs int64, maxEntries int) error {
	if err := ctx.Err(); err != nil {
		return err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	s.housekeeping()
	e := s.window(key, nowMs+retainMs)
	e.events = append(e.events, nowMs)
	slices.Sort(e.events)
	e.events = slices.DeleteFunc(e.events, func(at int64) bool { return at <= nowMs-retainMs })
	if maxEntries < 0 {
		maxEntries = 0
	}
	if len(e.events) > maxEntries {
		e.events = slices.Clone(e.events[len(e.events)-maxEntries:])
	}
	e.expiresAt = nowMs + retainMs
	s.touch(e)
	return nil
}

// WindowCount implements store.Store.
func (s *Store) WindowCount(ctx context.Context, key string, sinceMs int64) (int, error) {
	if err := ctx.Err(); err != nil {
		return 0, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	e := s.live(key)
	if e == nil || e.kind != kindWindow {
		return 0, nil
	}
	n := 0
	for _, at := range e.events {
		if at >= sinceMs {
			n++
		}
	}
	return n, nil
}

// DistinctAdd implements store.Store.
func (s *Store) DistinctAdd(ctx context.Context, key, member string, ttlSeconds, limit int) (int, error) {
	if err := ctx.Err(); err != nil {
		return 0, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	s.housekeeping()
	e := s.live(key)
	if e == nil || e.kind != kindSet {
		e = s.put(key, &entry{kind: kindSet, members: map[string]struct{}{}})
	}
	if _, has := e.members[member]; has || len(e.members) < limit {
		e.members[member] = struct{}{}
	}
	e.expiresAt = s.now() + int64(ttlSeconds)*1000
	s.touch(e)
	return len(e.members), nil
}

// DistinctCount implements store.Store.
func (s *Store) DistinctCount(ctx context.Context, key string) (int, error) {
	if err := ctx.Err(); err != nil {
		return 0, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if e := s.live(key); e != nil && e.kind == kindSet {
		return len(e.members), nil
	}
	return 0, nil
}

// DistinctHas implements store.Store.
func (s *Store) DistinctHas(ctx context.Context, key, member string) (bool, error) {
	if err := ctx.Err(); err != nil {
		return false, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if e := s.live(key); e != nil && e.kind == kindSet {
		_, has := e.members[member]
		return has, nil
	}
	return false, nil
}
