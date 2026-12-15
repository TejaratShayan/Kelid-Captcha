package httpkelid

import (
	"bytes"
	"context"
	"io"
	"net/http"

	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/gate"
	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/risk"
)

// OutcomeForStatus maps the HTTP status of a protected handler to what to report
// to the risk engine: 2xx and 3xx are a success, 401, 403 and 422 are a failure,
// anything else (400, 404, 429, 5xx, ...) reports nothing. Reporting a success
// for every other status would wipe the failure history of the account.
func OutcomeForStatus(status int) (risk.Outcome, bool) {
	switch {
	case status >= 200 && status < 400:
		return risk.Success, true
	case status == http.StatusUnauthorized || status == http.StatusForbidden || status == http.StatusUnprocessableEntity:
		return risk.Failure, true
	}
	return "", false
}

// GuardOptions configures a Guard for one protected route.
type GuardOptions struct {
	Options
	Gate   *gate.Gate
	Action string
	// MinLevel is never asking for less than this (e.g. captcha before an SMS).
	MinLevel risk.Level
	// Cost is the costly actions an attempt represents (an SMS = 1); Cost, when
	// set, overrides CostValue.
	CostValue float64
	Cost      func(body map[string]any) float64
	// Keys returns the account and subject of the request from the body.
	Keys func(body map[string]any) (account, subject string)
	// Solution says where the solution lives in the body; default body["kelid"].
	Solution func(body map[string]any) any
	// Signals says where the client signals live; default body["kelidSignals"].
	Signals func(body map[string]any) *risk.ClientSignals
}

// Guard runs Gate.Enforce for one protected route and answers a refusal with the
// response to send (403 challenge_required, 429 blocked with Retry-After, 503).
type Guard struct{ o GuardOptions }

// NewGuard returns a Guard.
func NewGuard(o GuardOptions) *Guard { return &Guard{o} }

// GuardOutcome is the verdict of a Guard: either the request may proceed (Allowed)
// or Response is what to send instead. Request is what was enforced; hand it to
// Guard.Record when the protected work is done.
type GuardOutcome struct {
	Allowed  bool
	Result   gate.Result
	Response *Result
	Request  gate.Request
}

// Write sends the refusal; it does nothing for an allowed request.
func (o GuardOutcome) Write(w http.ResponseWriter) {
	if o.Response != nil {
		Write(w, *o.Response)
	}
}

// CheckBody enforces the gate for a decoded body. Errors that are not a refusal
// are returned, not swallowed.
func (g *Guard) CheckBody(ctx context.Context, body map[string]any, info RequestInfo) (GuardOutcome, error) {
	if body == nil {
		body = map[string]any{}
	}
	req := gate.Request{Action: g.o.Action, Keys: risk.Keys{IP: info.IP}, UserAgent: info.UserAgent, MinLevel: g.o.MinLevel, Cost: g.o.CostValue}
	if g.o.Keys != nil {
		req.Keys.Account, req.Keys.Subject = g.o.Keys(body)
	}
	if g.o.Signals != nil {
		req.Signals = g.o.Signals(body)
	} else {
		req.Signals = ParseSignals(body["kelidSignals"])
	}
	switch {
	case g.o.Solution != nil:
		req.Solution = g.o.Solution(body)
	default:
		if v, has := body["kelid"]; has {
			req.Solution = v
			if v == nil {
				req.Solution = gate.NullSolution
			}
		}
	}
	if g.o.Cost != nil {
		req.Cost = g.o.Cost(body)
	}
	res, err := g.o.Gate.Enforce(ctx, req)
	if err != nil {
		r := ErrorResult(err, nil)
		if r.Status == http.StatusInternalServerError {
			return GuardOutcome{Request: req}, err
		}
		return GuardOutcome{Response: &r, Request: req}, nil
	}
	return GuardOutcome{Allowed: true, Result: res, Request: req}, nil
}

// Check reads the client address (honouring TrustProxy), the user agent and the
// JSON body (within MaxBodyBytes) of r and enforces the gate. A body that is too
// large or not JSON is answered with 413 or 400 without reaching the gate. The
// body is restored on r so the protected handler can read it again.
func (g *Guard) Check(r *http.Request) (GuardOutcome, error) {
	max := g.o.maxBody()
	var raw []byte
	if r.Body != nil {
		if r.ContentLength > int64(max) {
			res := bodyErrorResult(ErrBodyTooLarge)
			return GuardOutcome{Response: &res}, nil
		}
		var err error
		if raw, err = io.ReadAll(io.LimitReader(r.Body, int64(max)+1)); err != nil {
			res := bodyErrorResult(ErrBodyMalformed)
			return GuardOutcome{Response: &res}, nil
		}
		r.Body = io.NopCloser(bytes.NewReader(raw))
	}
	decoded, err := DecodeBody(raw, max)
	if err != nil {
		res := bodyErrorResult(err)
		return GuardOutcome{Response: &res}, nil
	}
	body, _ := decoded.(map[string]any)
	return g.CheckBody(r.Context(), body, RequestInfo{IP: g.o.ip(r), UserAgent: r.UserAgent()})
}

// Record reports how the protected work ended.
func (g *Guard) Record(ctx context.Context, o GuardOutcome, outcome risk.Outcome) {
	g.o.Gate.RecordOutcome(ctx, o.Request, outcome)
}

type statusWriter struct {
	http.ResponseWriter
	status int
}

func (s *statusWriter) WriteHeader(code int) {
	if s.status == 0 {
		s.status = code
	}
	s.ResponseWriter.WriteHeader(code)
}

func (s *statusWriter) Write(b []byte) (int, error) {
	if s.status == 0 {
		s.status = http.StatusOK
	}
	return s.ResponseWriter.Write(b)
}

// Unwrap lets http.ResponseController reach the real writer.
func (s *statusWriter) Unwrap() http.ResponseWriter { return s.ResponseWriter }

// Middleware guards next: a refused request is answered here; an allowed one runs
// next, and its status is reported to the risk engine with OutcomeForStatus.
func (g *Guard) Middleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		out, err := g.Check(r)
		if err != nil {
			if g.o.OnError != nil {
				g.o.OnError(err)
			}
			Write(w, Result{Status: 500, Headers: noStore, Body: errorBody{"internal"}})
			return
		}
		if !out.Allowed {
			out.Write(w)
			return
		}
		sw := &statusWriter{ResponseWriter: w}
		next.ServeHTTP(sw, r)
		status := sw.status
		if status == 0 {
			status = http.StatusOK
		}
		if outcome, ok := OutcomeForStatus(status); ok {
			g.Record(context.WithoutCancel(r.Context()), out, outcome)
		}
	})
}
