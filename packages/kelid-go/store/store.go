// Package store defines where Kelid keeps server-side state: pending
// challenges (the answer never leaves the server), rate-limit windows, risk
// counters and clearances. It is the port of packages/kelid/src/store.ts.
//
// Implementations: store/memory (one process, bounded) and store/pgstore
// (PostgreSQL, shared by many instances). A Redis store is out of scope for
// this port; implement this interface on top of the same atomic primitives
// (SET NX EX, GETDEL, INCR, a sorted set per window, a set per distinct set)
// if you need one.
//
// Keys are plain strings namespaced by the caller (at most 255 bytes); values
// are strings. Every method must be atomic on its own and safe for concurrent
// use.
package store

import "context"

// WindowResult is the outcome of Store.WindowHit.
type WindowResult struct {
	// Allowed is false when the window already held the limit.
	Allowed bool
	// Count is the number of events in the window after the call.
	Count int
	// RetryAfterMs is how long until the oldest event leaves a full window.
	RetryAfterMs int64
}

// Store is the storage contract.
type Store interface {
	// Set stores value for ttlSeconds. With nx it only stores when the key is
	// absent (or expired) and reports whether it stored.
	Set(ctx context.Context, key, value string, ttlSeconds int, nx bool) (bool, error)
	// Get returns the value and whether the key exists.
	Get(ctx context.Context, key string) (string, bool, error)
	// GetDel is the atomic read-and-delete that makes a challenge single use:
	// of any number of concurrent callers exactly one receives the value.
	GetDel(ctx context.Context, key string) (string, bool, error)
	// Del deletes keys and returns how many (live ones) existed.
	Del(ctx context.Context, keys ...string) (int, error)
	// Incr is an atomic counter: it increments (creating it at 1) and, when it
	// creates it, expires it after ttlSeconds. It returns the new value.
	Incr(ctx context.Context, key string, ttlSeconds int) (int64, error)
	// WindowHit is a sliding-window log. It adds an event at nowMs unless the
	// window already holds limit events (events older than windowMs are
	// dropped first). Concurrent callers can never exceed limit.
	WindowHit(ctx context.Context, key string, nowMs, windowMs int64, limit int) (WindowResult, error)
	// WindowAdd records an event unconditionally and keeps at most maxEntries
	// and retainMs of history.
	WindowAdd(ctx context.Context, key string, nowMs, retainMs int64, maxEntries int) error
	// WindowCount counts the events recorded at or after sinceMs.
	WindowCount(ctx context.Context, key string, sinceMs int64) (int, error)
	// DistinctAdd adds member to a bounded set that expires ttlSeconds after
	// the last add and returns the number of distinct members (the set stops
	// growing at limit).
	DistinctAdd(ctx context.Context, key, member string, ttlSeconds, limit int) (int, error)
	// DistinctCount is the size of a distinct set.
	DistinctCount(ctx context.Context, key string) (int, error)
	// DistinctHas reports whether member is in the distinct set.
	DistinctHas(ctx context.Context, key, member string) (bool, error)
}
