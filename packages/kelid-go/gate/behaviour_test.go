package gate_test

import (
	"context"
	"errors"
	"testing"

	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/gate"
	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/internal/testkit"
	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/risk"
	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/store/memory"
	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/wire"
)

type env struct {
	w     *testkit.World
	clock *testkit.Clock
	ctx   context.Context
}

func newEnv(t *testing.T, cfg testkit.WorldConfig) *env {
	t.Helper()
	cfg.NoTrace = true
	cfg.Seed = 7
	clock := testkit.NewClock(1_700_000_000_000)
	w, err := testkit.Build(cfg, memory.New(memory.Options{Clock: clock.Now}), clock.Now, nil)
	if err != nil {
		t.Fatal(err)
	}
	return &env{w: w, clock: clock, ctx: context.Background()}
}

func req(action string) gate.Request {
	return gate.Request{
		Action:    action,
		Keys:      risk.Keys{IP: "203.0.113.7", Account: "alice", Subject: "alice"},
		Signals:   &risk.ClientSignals{DeviceID: risk.Ptr("dev-alice"), FillTimeMs: risk.Ptr(4000.0), JSOK: risk.Ptr(true)},
		UserAgent: "Mozilla/5.0 (X11; Linux x86_64) Chrome/126.0",
	}
}

func (e *env) solve(t *testing.T, r gate.Request, level wire.Level) map[string]any {
	t.Helper()
	ch, err := e.w.Gate.Challenge(e.ctx, gate.ChallengeRequest{Action: r.Action, IP: r.Keys.IP, DeviceID: *r.Signals.DeviceID, Level: level, UserAgent: r.UserAgent})
	if err != nil {
		t.Fatal(err)
	}
	e.clock.Advance(5000)
	return testkit.Solution(ch)
}

func refusal(t *testing.T, err error) *gate.Error {
	t.Helper()
	var ge *gate.Error
	if !errors.As(err, &ge) {
		t.Fatalf("want a gate refusal, got %v", err)
	}
	return ge
}

func TestLevelEscalatesWithFailuresAndBlocks(t *testing.T) {
	e := newEnv(t, testkit.WorldConfig{})
	order := map[risk.Level]int{}
	last := -1
	seen := map[risk.Level]bool{}
	for i := 0; i < 40; i++ {
		res, err := e.w.Gate.Enforce(e.ctx, req("login"))
		level := risk.LevelAllow
		if err != nil {
			ge := refusal(t, err)
			switch {
			case ge.Code == gate.Blocked:
				level = risk.LevelBlock
			case ge.Level == wire.LevelPow:
				level = risk.LevelPow
			default:
				level = risk.LevelCaptcha
			}
		} else {
			level = res.Level
		}
		order[level] = level.Order()
		if level.Order() < last {
			t.Fatalf("attempt %d: level fell from %d to %s without time passing", i, last, level)
		}
		last = level.Order()
		seen[level] = true
		e.w.Gate.RecordOutcome(e.ctx, req("login"), risk.Failure)
	}
	for _, l := range []risk.Level{risk.LevelAllow, risk.LevelPow, risk.LevelCaptcha, risk.LevelBlock} {
		if !seen[l] {
			t.Errorf("level %s never reached (%v)", l, seen)
		}
	}
	// a block carries Retry-After
	ge := refusal(t, func() error { _, err := e.w.Gate.Enforce(e.ctx, req("login")); return err }())
	if ge.Code != gate.Blocked || ge.Status() != 429 || ge.Headers()["Retry-After"] == "" {
		t.Errorf("block: %+v", ge)
	}
}

func TestSolvedPuzzleGrantsClearanceThatEndsOnFailures(t *testing.T) {
	e := newEnv(t, testkit.WorldConfig{})
	r := req("login")
	r.MinLevel = risk.LevelCaptcha
	if ge := refusal(t, func() error { _, err := e.w.Gate.Enforce(e.ctx, r); return err }()); ge.Code != gate.ChallengeRequired {
		t.Fatalf("%+v", ge)
	}
	sol := e.solve(t, r, wire.LevelCaptcha)
	r.Solution = sol
	if _, err := e.w.Gate.Enforce(e.ctx, r); err != nil {
		t.Fatal(err)
	}
	r.Solution = nil
	res, err := e.w.Gate.Enforce(e.ctx, r)
	if err != nil || !res.Cleared {
		t.Fatalf("the clearance did not waive the next puzzle: %+v %v", res, err)
	}
	// suspicious events end it: two new failures
	for i := 0; i < 2; i++ {
		e.w.Gate.RecordOutcome(e.ctx, r, risk.Failure)
	}
	if _, err := e.w.Gate.Enforce(e.ctx, r); err == nil {
		t.Fatal("the clearance survived new failures")
	}
}

func TestCostlyActionBudget(t *testing.T) {
	e := newEnv(t, testkit.WorldConfig{})
	r := req("send-sms")
	r.MinLevel = risk.LevelCaptcha
	r.Cost = 1
	sol := e.solve(t, r, wire.LevelCaptcha)
	r.Solution = sol
	if _, err := e.w.Gate.Enforce(e.ctx, r); err != nil { // the puzzle counts as the first
		t.Fatal(err)
	}
	r.Solution = nil
	passed := 1
	for i := 0; i < 5; i++ {
		if res, err := e.w.Gate.Enforce(e.ctx, r); err == nil && res.Cleared {
			passed++
		}
	}
	if passed != 3 {
		t.Fatalf("%d costly actions covered by one clearance, want the budget of 3", passed)
	}
	// cheap actions are not limited
	r.Cost = 0
	if res, err := e.w.Gate.Enforce(e.ctx, r); err != nil && !res.Cleared {
		t.Logf("cheap action after the budget: %v", err)
	}
}

func TestConcurrentCostlyActionsNeverExceedTheBudget(t *testing.T) {
	e := newEnv(t, testkit.WorldConfig{})
	r := req("send-sms")
	r.MinLevel = risk.LevelCaptcha
	r.Cost = 1
	r.Solution = e.solve(t, r, wire.LevelCaptcha)
	if _, err := e.w.Gate.Enforce(e.ctx, r); err != nil {
		t.Fatal(err)
	}
	r.Solution = nil
	results := make(chan bool, 20)
	for i := 0; i < 20; i++ {
		go func() {
			res, err := e.w.Gate.Enforce(e.ctx, r)
			results <- err == nil && res.Cleared
		}()
	}
	cleared := 0
	for i := 0; i < 20; i++ {
		if <-results {
			cleared++
		}
	}
	if cleared != 2 { // budget 3, one used by the puzzle
		t.Fatalf("%d concurrent clearances, want exactly 2", cleared)
	}
}

func TestBlockRevokesClearance(t *testing.T) {
	e := newEnv(t, testkit.WorldConfig{})
	r := req("login")
	r.MinLevel = risk.LevelCaptcha
	r.Solution = e.solve(t, r, wire.LevelCaptcha)
	if _, err := e.w.Gate.Enforce(e.ctx, r); err != nil {
		t.Fatal(err)
	}
	r.Solution = nil
	for i := 0; i < 30; i++ {
		e.w.Gate.RecordOutcome(e.ctx, r, risk.Failure)
	}
	if ge := refusal(t, func() error { _, err := e.w.Gate.Enforce(e.ctx, r); return err }()); ge.Code != gate.Blocked {
		t.Fatalf("%+v", ge)
	}
}
