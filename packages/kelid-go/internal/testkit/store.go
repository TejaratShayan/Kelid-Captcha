package testkit

import (
	"context"
	"errors"
	"sync"
	"time"

	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/store"
)

// ErrDown is what a RecordingStore returns while it is down.
var ErrDown = errors.New("store down")

// RecordingStore wraps a store, logs every call as [name, args...] (the shape of
// the golden vectors; Set is logged without its nx flag) and can be switched
// "down": while down every call fails and nothing is logged.
type RecordingStore struct {
	Inner store.Store

	mu    sync.Mutex
	calls [][]any
	down  bool
}

// NewRecordingStore wraps inner.
func NewRecordingStore(inner store.Store) *RecordingStore { return &RecordingStore{Inner: inner} }

// SetDown switches an outage on or off.
func (r *RecordingStore) SetDown(down bool) {
	r.mu.Lock()
	r.down = down
	r.mu.Unlock()
}

// Down reports whether the store is down.
func (r *RecordingStore) Down() bool {
	r.mu.Lock()
	defer r.mu.Unlock()
	return r.down
}

// TakeCalls returns and clears the logged calls.
func (r *RecordingStore) TakeCalls() [][]any {
	r.mu.Lock()
	defer r.mu.Unlock()
	out := r.calls
	r.calls = nil
	return out
}

func (r *RecordingStore) log(call ...any) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.down {
		return ErrDown
	}
	r.calls = append(r.calls, call)
	return nil
}

// Set implements store.Store.
func (r *RecordingStore) Set(ctx context.Context, key, value string, ttl int, nx bool) (bool, error) {
	if err := r.log("set", key, value, ttl); err != nil {
		return false, err
	}
	return r.Inner.Set(ctx, key, value, ttl, nx)
}

// Get implements store.Store.
func (r *RecordingStore) Get(ctx context.Context, key string) (string, bool, error) {
	if err := r.log("get", key); err != nil {
		return "", false, err
	}
	return r.Inner.Get(ctx, key)
}

// GetDel implements store.Store.
func (r *RecordingStore) GetDel(ctx context.Context, key string) (string, bool, error) {
	if err := r.log("getDel", key); err != nil {
		return "", false, err
	}
	return r.Inner.GetDel(ctx, key)
}

// Del implements store.Store.
func (r *RecordingStore) Del(ctx context.Context, keys ...string) (int, error) {
	call := []any{"del"}
	for _, k := range keys {
		call = append(call, k)
	}
	if err := r.log(call...); err != nil {
		return 0, err
	}
	return r.Inner.Del(ctx, keys...)
}

// Incr implements store.Store.
func (r *RecordingStore) Incr(ctx context.Context, key string, ttl int) (int64, error) {
	if err := r.log("incr", key, ttl); err != nil {
		return 0, err
	}
	return r.Inner.Incr(ctx, key, ttl)
}

// WindowHit implements store.Store.
func (r *RecordingStore) WindowHit(ctx context.Context, key string, now, window int64, limit int) (store.WindowResult, error) {
	if err := r.log("windowHit", key, now, window, limit); err != nil {
		return store.WindowResult{}, err
	}
	return r.Inner.WindowHit(ctx, key, now, window, limit)
}

// WindowAdd implements store.Store.
func (r *RecordingStore) WindowAdd(ctx context.Context, key string, now, retain int64, maxEntries int) error {
	if err := r.log("windowAdd", key, now, retain, maxEntries); err != nil {
		return err
	}
	return r.Inner.WindowAdd(ctx, key, now, retain, maxEntries)
}

// WindowCount implements store.Store.
func (r *RecordingStore) WindowCount(ctx context.Context, key string, since int64) (int, error) {
	if err := r.log("windowCount", key, since); err != nil {
		return 0, err
	}
	return r.Inner.WindowCount(ctx, key, since)
}

// DistinctAdd implements store.Store.
func (r *RecordingStore) DistinctAdd(ctx context.Context, key, member string, ttl, limit int) (int, error) {
	if err := r.log("distinctAdd", key, member, ttl, limit); err != nil {
		return 0, err
	}
	return r.Inner.DistinctAdd(ctx, key, member, ttl, limit)
}

// DistinctCount implements store.Store.
func (r *RecordingStore) DistinctCount(ctx context.Context, key string) (int, error) {
	if err := r.log("distinctCount", key); err != nil {
		return 0, err
	}
	return r.Inner.DistinctCount(ctx, key)
}

// DistinctHas implements store.Store.
func (r *RecordingStore) DistinctHas(ctx context.Context, key, member string) (bool, error) {
	if err := r.log("distinctHas", key, member); err != nil {
		return false, err
	}
	return r.Inner.DistinctHas(ctx, key, member)
}

var _ store.Store = (*RecordingStore)(nil)

// Clock is a manual clock in Unix milliseconds, safe for concurrent use.
type Clock struct {
	mu  sync.Mutex
	now int64
}

// NewClock starts a clock at ms.
func NewClock(ms int64) *Clock { return &Clock{now: ms} }

// Now is the time.Time form, usable as an Options.Clock.
func (c *Clock) Now() time.Time {
	c.mu.Lock()
	defer c.mu.Unlock()
	return time.UnixMilli(c.now)
}

// Ms is the current time in milliseconds.
func (c *Clock) Ms() int64 {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.now
}

// Advance moves the clock forward.
func (c *Clock) Advance(ms int64) {
	c.mu.Lock()
	c.now += ms
	c.mu.Unlock()
}

// Set jumps to ms.
func (c *Clock) Set(ms int64) {
	c.mu.Lock()
	c.now = ms
	c.mu.Unlock()
}
