// Package pgstore is a Kelid store on PostgreSQL (9.5 or newer; tested on 18),
// shared by any number of instances. It is a port of the PHP PdoStore with the
// same schema (migrations/pgsql.sql, identical to packages/kelid-php/migrations),
// so Go and PHP servers can share one database.
//
// Schema: one table (default kelid_kv) with k (key), v (value), kind (0 value or
// counter, 2 window, 3 distinct set) and expires_at (absolute unix milliseconds
// of the store clock). A window keeps its event times as a sorted comma separated
// list in v; a distinct set keeps the sha256 digests of its members. Windows and
// sets are one row per key, and that row is the lock.
//
// Atomicity: GetDel is a single DELETE ... RETURNING; Set with nx and Incr are
// single upserts that decide on the old row inside the statement (expired rows
// are taken over without a race); WindowHit, WindowAdd and DistinctAdd lock the
// key row (SELECT ... FOR UPDATE) so the limit can never be exceeded. Deadlocks,
// serialization failures and lock timeouts are retried a few times with jittered
// backoff.
//
// Expiry is lazy on read and removed in bulk by PurgeExpired (call it from a
// scheduler) plus an optional random purge after writes (PurgeOneIn). Expiry
// timestamps come from the Go clock, so hosts sharing one database need
// reasonably synchronised clocks. Every statement is parameterised; the table
// name is validated and quoted. Errors carry only the operation and SQLSTATE:
// server messages can contain keys or values, so the original error is attached
// only with Debug.
package pgstore

import (
	"context"
	_ "embed"
	"errors"
	"fmt"
	"math/rand/v2"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"

	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/kerr"
	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/store"
)

//go:embed migrations/pgsql.sql
var migrationSQL string

const (
	kindValue  = 0
	kindWindow = 2
	kindSet    = 3

	attempts    = 5
	maxKeyBytes = 255
	// DefaultTable is the table name used when Options.Table is empty.
	DefaultTable = "kelid_kv"
)

var tableRe = regexp.MustCompile(`^[A-Za-z_][A-Za-z0-9_]{0,62}$`)

// DB is the part of *pgxpool.Pool (or *pgx.Conn) the store uses.
type DB interface {
	Exec(ctx context.Context, sql string, args ...any) (pgconn.CommandTag, error)
	Query(ctx context.Context, sql string, args ...any) (pgx.Rows, error)
	QueryRow(ctx context.Context, sql string, args ...any) pgx.Row
	Begin(ctx context.Context) (pgx.Tx, error)
}

// Options configures a Store.
type Options struct {
	// Table is the table name (default kelid_kv).
	Table string
	// Clock is the time source (tests). Default time.Now.
	Clock func() time.Time
	// PurgeOneIn runs PurgeExpired after roughly one in this many writes. 0
	// means 1000; negative disables it.
	PurgeOneIn int
	// Debug attaches the original database error to the returned error (may expose keys).
	Debug bool
}

// Store is a PostgreSQL store.Store.
type Store struct {
	db    DB
	table string
	clock func() time.Time
	purge int
	debug bool
}

var _ store.Store = (*Store)(nil)

func quote(table string) (string, error) {
	if !tableRe.MatchString(table) {
		return "", kerr.Configf("Invalid pgstore table name.")
	}
	return pgx.Identifier{table}.Sanitize(), nil
}

// Migrate creates the table and index if missing (idempotent).
func Migrate(ctx context.Context, db DB, table string) error {
	if table == "" {
		table = DefaultTable
	}
	if _, err := quote(table); err != nil {
		return err
	}
	var lines []string
	for _, l := range strings.Split(migrationSQL, "\n") {
		if !strings.HasPrefix(strings.TrimSpace(l), "--") {
			lines = append(lines, l)
		}
	}
	script := strings.ReplaceAll(strings.Join(lines, "\n"), DefaultTable, table)
	for _, stmt := range strings.Split(script, ";") {
		if strings.TrimSpace(stmt) == "" {
			continue
		}
		if _, err := db.Exec(ctx, stmt); err != nil {
			return &kerr.Error{Code: kerr.Store, Message: fmt.Sprintf("pgstore migration failed (SQLSTATE %s)", sqlState(err))}
		}
	}
	return nil
}

// New returns a Store over db. Give it a pool, or a connection without an open transaction.
func New(db DB, o Options) (*Store, error) {
	table := o.Table
	if table == "" {
		table = DefaultTable
	}
	q, err := quote(table)
	if err != nil {
		return nil, err
	}
	s := &Store{db: db, table: q, clock: o.Clock, purge: o.PurgeOneIn, debug: o.Debug}
	if s.clock == nil {
		s.clock = time.Now
	}
	if s.purge == 0 {
		s.purge = 1000
	}
	return s, nil
}

func (s *Store) now() int64 { return s.clock().UnixMilli() }

func sqlState(err error) string {
	var pg *pgconn.PgError
	if errors.As(err, &pg) {
		return pg.Code
	}
	return "-"
}

func retryable(err error) bool {
	switch sqlState(err) {
	case "40001", "40P01", "55P03": // serialization_failure, deadlock_detected, lock_not_available
		return true
	}
	return false
}

func (s *Store) wrap(op string, err error) error {
	e := &kerr.Error{Code: kerr.Store, Message: fmt.Sprintf("pgstore %s failed (SQLSTATE %s)", op, sqlState(err))}
	if s.debug {
		e.Err = err
	}
	return e
}

var errRetry = errors.New("pgstore: lost the row lock")

// guard runs one operation with bounded retries on deadlock, serialization
// failure, lock timeout and vanished lock rows.
func (s *Store) guard(ctx context.Context, op string, unit func() error) error {
	for attempt := 1; ; attempt++ {
		err := unit()
		if err == nil {
			return nil
		}
		if ctx.Err() != nil {
			return ctx.Err()
		}
		if attempt >= attempts || (!errors.Is(err, errRetry) && !retryable(err)) {
			if errors.Is(err, errRetry) {
				return &kerr.Error{Code: kerr.Store, Message: fmt.Sprintf("pgstore %s kept losing its row lock", op)}
			}
			return s.wrap(op, err)
		}
		// Exponential backoff with full jitter: up to 1 ms, 4 ms, 16 ms, ...
		wait := time.Duration(rand.Int64N(int64(time.Millisecond) * int64(1<<(2*(attempt-1))))) //nolint:gosec // jitter only
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-time.After(wait):
		}
	}
}

func checkKey(key string) error {
	if key == "" || len(key) > maxKeyBytes {
		return kerr.Configf("A store key must be 1 to %d bytes long.", maxKeyBytes)
	}
	return nil
}

func (s *Store) maybePurge(ctx context.Context) {
	if s.purge > 0 && rand.IntN(s.purge) == 0 { //nolint:gosec // housekeeping lottery only
		_, _ = s.PurgeExpired(ctx) // housekeeping must never fail the request that triggered it
	}
}

// PurgeExpired deletes every expired row and returns how many. Call it from a scheduler.
func (s *Store) PurgeExpired(ctx context.Context) (int64, error) {
	var n int64
	err := s.guard(ctx, "purgeExpired", func() error {
		tag, err := s.db.Exec(ctx, "DELETE FROM "+s.table+" WHERE expires_at <= $1", s.now())
		n = tag.RowsAffected()
		return err
	})
	return n, err
}

// Set implements store.Store.
func (s *Store) Set(ctx context.Context, key, value string, ttlSeconds int, nx bool) (bool, error) {
	if err := checkKey(key); err != nil {
		return false, err
	}
	now := s.now()
	expires := now + int64(max(1, ttlSeconds))*1000
	sql := "INSERT INTO " + s.table + " (k, v, kind, expires_at) VALUES ($1, $2, 0, $3) " +
		"ON CONFLICT (k) DO UPDATE SET v = EXCLUDED.v, kind = 0, expires_at = EXCLUDED.expires_at"
	args := []any{key, value, expires}
	if nx {
		sql += " WHERE " + s.table + ".expires_at <= $4"
		args = append(args, now)
	}
	var stored bool
	err := s.guard(ctx, "set", func() error {
		tag, err := s.db.Exec(ctx, sql, args...)
		stored = tag.RowsAffected() > 0
		return err
	})
	if err != nil {
		return false, err
	}
	s.maybePurge(ctx)
	return stored, nil
}

// Get implements store.Store.
func (s *Store) Get(ctx context.Context, key string) (string, bool, error) {
	if err := checkKey(key); err != nil {
		return "", false, err
	}
	var v string
	var found bool
	err := s.guard(ctx, "get", func() error {
		e := s.db.QueryRow(ctx, "SELECT v FROM "+s.table+" WHERE k = $1 AND kind = $2 AND expires_at > $3", key, kindValue, s.now()).Scan(&v)
		found = e == nil
		if errors.Is(e, pgx.ErrNoRows) {
			return nil
		}
		return e
	})
	return v, found && err == nil, err
}

// GetDel implements store.Store: one DELETE ... RETURNING, so of any number of
// concurrent callers exactly one receives the value.
func (s *Store) GetDel(ctx context.Context, key string) (string, bool, error) {
	if err := checkKey(key); err != nil {
		return "", false, err
	}
	var v string
	var kind int16
	var expires int64
	var found bool
	err := s.guard(ctx, "getDel", func() error {
		e := s.db.QueryRow(ctx, "DELETE FROM "+s.table+" WHERE k = $1 RETURNING v, kind, expires_at", key).Scan(&v, &kind, &expires)
		found = e == nil
		if errors.Is(e, pgx.ErrNoRows) {
			return nil
		}
		return e
	})
	if err != nil || !found || kind != kindValue || expires <= s.now() {
		return "", false, err
	}
	return v, true, nil
}

// Del implements store.Store.
func (s *Store) Del(ctx context.Context, keys ...string) (int, error) {
	for _, k := range keys {
		if err := checkKey(k); err != nil {
			return 0, err
		}
	}
	if len(keys) == 0 {
		return 0, nil
	}
	now := s.now()
	removed := 0
	err := s.guard(ctx, "del", func() error {
		removed = 0
		rows, err := s.db.Query(ctx, "DELETE FROM "+s.table+" WHERE k = ANY($1) RETURNING expires_at", keys)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var expires int64
			if err := rows.Scan(&expires); err != nil {
				return err
			}
			if expires > now {
				removed++
			}
		}
		return rows.Err()
	})
	return removed, err
}

// Incr implements store.Store: one upsert that restarts an expired or foreign-kind row at 1.
func (s *Store) Incr(ctx context.Context, key string, ttlSeconds int) (int64, error) {
	if err := checkKey(key); err != nil {
		return 0, err
	}
	now := s.now()
	t := s.table
	restart := "(" + t + ".expires_at <= $3 OR " + t + ".kind <> 0)"
	sql := "INSERT INTO " + t + " (k, v, kind, expires_at) VALUES ($1, '1', 0, $2) ON CONFLICT (k) DO UPDATE SET " +
		"v = CASE WHEN " + restart + " THEN '1' ELSE CAST(CAST(" + t + ".v AS BIGINT) + 1 AS TEXT) END, " +
		"expires_at = CASE WHEN " + restart + " THEN EXCLUDED.expires_at ELSE " + t + ".expires_at END, kind = 0 RETURNING v"
	var v string
	err := s.guard(ctx, "incr", func() error {
		return s.db.QueryRow(ctx, sql, key, now+int64(max(1, ttlSeconds))*1000, now).Scan(&v)
	})
	if err != nil {
		return 0, err
	}
	n, perr := strconv.ParseInt(v, 10, 64)
	if perr != nil {
		return 0, &kerr.Error{Code: kerr.Store, Message: "pgstore incr found a corrupted counter"}
	}
	s.maybePurge(ctx)
	return n, nil
}

// lockedUpdate locks (creating if needed) the row of a window or set, lets
// compute produce the new content, and writes it in one transaction. compute
// returns the new value (nil means nothing to write) and its expiry.
func (s *Store) lockedUpdate(ctx context.Context, op, key string, kind int16, initialExpiry int64, compute func(raw string, present bool) (value *string, expiresAt int64)) error {
	return s.guard(ctx, op, func() error {
		// Autocommit insert-if-absent first: the locking SELECT below then always finds a row.
		if _, err := s.db.Exec(ctx, "INSERT INTO "+s.table+" (k, v, kind, expires_at) VALUES ($1, '', $2, $3) ON CONFLICT (k) DO NOTHING", key, kind, initialExpiry); err != nil {
			return err
		}
		tx, err := s.db.Begin(ctx)
		if err != nil {
			return err
		}
		defer func() { _ = tx.Rollback(ctx) }()
		var raw string
		var rowKind int16
		var expires int64
		err = tx.QueryRow(ctx, "SELECT v, kind, expires_at FROM "+s.table+" WHERE k = $1 FOR UPDATE", key).Scan(&raw, &rowKind, &expires)
		if errors.Is(err, pgx.ErrNoRows) {
			return errRetry // deleted between the insert and the lock
		}
		if err != nil {
			return err
		}
		present := rowKind == kind && expires > s.now()
		if !present {
			raw = ""
		}
		if value, exp := compute(raw, present); value != nil {
			if _, err := tx.Exec(ctx, "UPDATE "+s.table+" SET v = $1, kind = $2, expires_at = $3 WHERE k = $4", *value, kind, exp, key); err != nil {
				return err
			}
		}
		return tx.Commit(ctx)
	})
}

func parseEvents(raw string) []int64 {
	if raw == "" {
		return nil
	}
	parts := strings.Split(raw, ",")
	out := make([]int64, 0, len(parts))
	for _, p := range parts {
		n, _ := strconv.ParseInt(p, 10, 64)
		out = append(out, n)
	}
	return out
}

func joinEvents(ev []int64) string {
	parts := make([]string, len(ev))
	for i, e := range ev {
		parts[i] = strconv.FormatInt(e, 10)
	}
	return strings.Join(parts, ",")
}

// WindowHit implements store.Store.
func (s *Store) WindowHit(ctx context.Context, key string, nowMs, windowMs int64, limit int) (store.WindowResult, error) {
	if err := checkKey(key); err != nil {
		return store.WindowResult{}, err
	}
	var res store.WindowResult
	err := s.lockedUpdate(ctx, "windowHit", key, kindWindow, nowMs+windowMs, func(raw string, present bool) (*string, int64) {
		events := slices.DeleteFunc(parseEvents(raw), func(at int64) bool { return at <= nowMs-windowMs })
		if len(events) >= limit {
			oldest := nowMs
			if len(events) > 0 {
				oldest = events[0]
			}
			res = store.WindowResult{Count: len(events), RetryAfterMs: max(1, oldest+windowMs-nowMs)}
			return nil, 0
		}
		events = append(events, nowMs)
		slices.Sort(events)
		res = store.WindowResult{Allowed: true, Count: len(events)}
		v := joinEvents(events)
		return &v, nowMs + windowMs
	})
	if err != nil {
		return store.WindowResult{}, err
	}
	s.maybePurge(ctx)
	return res, nil
}

// WindowAdd implements store.Store.
func (s *Store) WindowAdd(ctx context.Context, key string, nowMs, retainMs int64, maxEntries int) error {
	if err := checkKey(key); err != nil {
		return err
	}
	err := s.lockedUpdate(ctx, "windowAdd", key, kindWindow, nowMs+retainMs, func(raw string, present bool) (*string, int64) {
		events := append(parseEvents(raw), nowMs)
		slices.Sort(events)
		events = slices.DeleteFunc(events, func(at int64) bool { return at <= nowMs-retainMs })
		if keep := max(1, maxEntries); len(events) > keep {
			events = events[len(events)-keep:]
		}
		v := joinEvents(events)
		return &v, nowMs + retainMs
	})
	if err == nil {
		s.maybePurge(ctx)
	}
	return err
}

// WindowCount implements store.Store.
func (s *Store) WindowCount(ctx context.Context, key string, sinceMs int64) (int, error) {
	if err := checkKey(key); err != nil {
		return 0, err
	}
	raw, ok, err := s.readKind(ctx, "windowCount", key, kindWindow)
	if err != nil || !ok {
		return 0, err
	}
	n := 0
	for _, at := range parseEvents(raw) {
		if at >= sinceMs {
			n++
		}
	}
	return n, nil
}

func (s *Store) readKind(ctx context.Context, op, key string, kind int16) (string, bool, error) {
	var raw string
	found := false
	err := s.guard(ctx, op, func() error {
		e := s.db.QueryRow(ctx, "SELECT v FROM "+s.table+" WHERE k = $1 AND kind = $2 AND expires_at > $3", key, kind, s.now()).Scan(&raw)
		found = e == nil
		if errors.Is(e, pgx.ErrNoRows) {
			return nil
		}
		return e
	})
	return raw, found && err == nil, err
}

func digest(member string) string { return sha256Hex(member) }

// DistinctAdd implements store.Store.
func (s *Store) DistinctAdd(ctx context.Context, key, member string, ttlSeconds, limit int) (int, error) {
	if err := checkKey(key); err != nil {
		return 0, err
	}
	d := digest(member)
	count := 0
	err := s.lockedUpdate(ctx, "distinctAdd", key, kindSet, s.now()+int64(max(1, ttlSeconds))*1000, func(raw string, present bool) (*string, int64) {
		var members []string
		if raw != "" {
			members = strings.Split(raw, ",")
		}
		if !slices.Contains(members, d) && len(members) < limit {
			members = append(members, d)
		}
		count = len(members)
		v := strings.Join(members, ",")
		return &v, s.now() + int64(max(1, ttlSeconds))*1000
	})
	if err != nil {
		return 0, err
	}
	s.maybePurge(ctx)
	return count, nil
}

// DistinctCount implements store.Store.
func (s *Store) DistinctCount(ctx context.Context, key string) (int, error) {
	if err := checkKey(key); err != nil {
		return 0, err
	}
	raw, ok, err := s.readKind(ctx, "distinct", key, kindSet)
	if err != nil || !ok || raw == "" {
		return 0, err
	}
	return strings.Count(raw, ",") + 1, nil
}

// DistinctHas implements store.Store.
func (s *Store) DistinctHas(ctx context.Context, key, member string) (bool, error) {
	if err := checkKey(key); err != nil {
		return false, err
	}
	raw, ok, err := s.readKind(ctx, "distinct", key, kindSet)
	if err != nil || !ok {
		return false, err
	}
	return slices.Contains(strings.Split(raw, ","), digest(member)), nil
}
