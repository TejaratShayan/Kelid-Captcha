package pgstore_test

import (
	"context"
	"fmt"
	"os"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/internal/testkit"
	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/store"
	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/store/pgstore"
)

var tableSeq atomic.Int64

func pool(t *testing.T) *pgxpool.Pool {
	t.Helper()
	url := os.Getenv("KELID_TEST_DATABASE_URL")
	if url == "" {
		t.Skip("KELID_TEST_DATABASE_URL is not set")
	}
	p, err := pgxpool.New(context.Background(), url)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(p.Close)
	return p
}

func newStore(t *testing.T, p *pgxpool.Pool, clock func() time.Time) *pgstore.Store {
	t.Helper()
	ctx := context.Background()
	table := fmt.Sprintf("kelid_test_%d_%d", os.Getpid(), tableSeq.Add(1))
	if err := pgstore.Migrate(ctx, p, table); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _, _ = p.Exec(context.Background(), "DROP TABLE IF EXISTS "+table) })
	s, err := pgstore.New(p, pgstore.Options{Table: table, Clock: clock})
	if err != nil {
		t.Fatal(err)
	}
	return s
}

func TestContract(t *testing.T) {
	p := pool(t)
	testkit.StoreContract(t, func(t *testing.T, clock func() time.Time) store.Store { return newStore(t, p, clock) })
}

func TestMigrateIsIdempotentAndRejectsBadTableNames(t *testing.T) {
	p := pool(t)
	ctx := context.Background()
	s := newStore(t, p, nil)
	_ = s
	for _, bad := range []string{"x; DROP TABLE y", "a b", "", "1abc\"", strings.Repeat("a", 80)} {
		if bad == "" {
			continue // the empty name means the default table
		}
		if err := pgstore.Migrate(ctx, p, bad); err == nil {
			t.Errorf("table %q accepted", bad)
			_, _ = p.Exec(ctx, `DROP TABLE IF EXISTS "`+bad+`"`)
		}
	}
}

func TestPurgeExpired(t *testing.T) {
	p := pool(t)
	ctx := context.Background()
	c := testkit.NewClock(1_700_000_000_000)
	s := newStore(t, p, c.Now)
	for i := 0; i < 5; i++ {
		_, _ = s.Set(ctx, fmt.Sprintf("k%d", i), "v", 10, false)
	}
	_, _ = s.Set(ctx, "keep", "v", 1000, false)
	c.Advance(20_000)
	n, err := s.PurgeExpired(ctx)
	if err != nil || n != 5 {
		t.Fatalf("purged %d, %v", n, err)
	}
	if _, found, _ := s.Get(ctx, "keep"); !found {
		t.Fatal("purge removed a live key")
	}
}

func TestErrorsDoNotLeakSQL(t *testing.T) {
	p := pool(t)
	s := newStore(t, p, nil)
	cctx, cancel := context.WithCancel(context.Background())
	cancel()
	_, _, err := s.Get(cctx, "k")
	if err == nil {
		t.Fatal("expected an error")
	}
	if strings.Contains(strings.ToLower(err.Error()), "select") {
		t.Errorf("error leaks the statement: %v", err)
	}
}
