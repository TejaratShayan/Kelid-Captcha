package httpkelid

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"net/http"

	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/gate"
	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/internal/jsstr"
	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/kelid"
	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/kerr"
	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/wire"
)

// Result is a framework-free response.
type Result struct {
	Status  int
	Headers map[string]string
	Body    any
}

var noStore = map[string]string{"Cache-Control": "no-store"}

func withNoStore(extra map[string]string) map[string]string {
	h := map[string]string{"Cache-Control": "no-store"}
	for k, v := range extra {
		h[k] = v
	}
	return h
}

type badRequestBody struct {
	Error   string `json:"error"`
	Message string `json:"message"`
}

type errorBody struct {
	Error string `json:"error"`
}

func bad(message string) Result {
	return Result{Status: 400, Headers: noStore, Body: badRequestBody{"bad_request", message}}
}

// Params is a validated challenge request.
type Params struct {
	Action     string
	IP         string
	DeviceID   string // "" is none
	UserAgent  string
	Avoid      wire.Type
	Level      wire.Level
	Accessible bool
}

// Source issues challenges for the endpoint: a *gate.Gate (see GateSource) or a
// bare *kelid.Kelid (see KelidSource).
type Source interface {
	Challenge(ctx context.Context, p Params) (*kelid.Challenge, error)
}

type gateSource struct{ g *gate.Gate }

func (s gateSource) Challenge(ctx context.Context, p Params) (*kelid.Challenge, error) {
	return s.g.Challenge(ctx, gate.ChallengeRequest{
		Action: p.Action, IP: p.IP, DeviceID: p.DeviceID, Avoid: p.Avoid, Level: p.Level, Accessible: p.Accessible, UserAgent: p.UserAgent,
	})
}

// GateSource serves challenges through a gate: rate limited per IP, network
// prefix and device.
func GateSource(g *gate.Gate) Source { return gateSource{g} }

type kelidSource struct{ k *kelid.Kelid }

func (s kelidSource) Challenge(ctx context.Context, p Params) (*kelid.Challenge, error) {
	bind := "ip:" + p.IP
	if p.DeviceID != "" {
		bind = "dev:" + p.DeviceID
	}
	return s.k.Issue(ctx, kelid.IssueRequest{Action: p.Action, BindTo: bind, Avoid: p.Avoid, Level: p.Level, Accessible: p.Accessible})
}

// KelidSource serves challenges straight from Kelid; they are not rate limited
// (rate limit it yourself).
func KelidSource(k *kelid.Kelid) Source { return kelidSource{k} }

// Options configures the endpoint and the guard.
type Options struct {
	// TrustProxy trusts X-Forwarded-For (its right-most entry). Enable only
	// behind a proxy you control that overwrites the header. Default false.
	TrustProxy bool
	// IP overrides the client address extraction (e.g. a platform context).
	IP func(*http.Request) string
	// MaxBodyBytes is the largest JSON body that is read. Default 65 536.
	MaxBodyBytes int
	// Actions are the actions a browser may request a challenge for; anything
	// else is refused (400). Empty: any non-empty action of at most 128 characters.
	Actions []string
	// OnError receives unexpected errors (logging); the client only ever sees
	// {"error":"internal"}.
	OnError func(error)
}

func (o Options) maxBody() int {
	if o.MaxBodyBytes > 0 {
		return o.MaxBodyBytes
	}
	return DefaultMaxBodyBytes
}

func (o Options) ip(r *http.Request) string {
	if o.IP != nil {
		return o.IP(r)
	}
	return RequestIP(r, o.TrustProxy)
}

// RequestInfo is what the endpoint needs to know about the client.
type RequestInfo struct {
	IP        string
	UserAgent string
}

// HandleChallenge is POST /kelid/challenge without HTTP: it validates the
// decoded body ({action, level?, avoid?, deviceId?, accessible?}) and returns the
// response to send. Every field is checked at this trust boundary; an invalid one
// is answered with 400 and a short message, never passed on.
func HandleChallenge(ctx context.Context, src Source, body any, info RequestInfo, o Options) Result {
	in, ok := body.(map[string]any)
	if !ok || in == nil {
		return bad("JSON object expected")
	}
	action, ok := in["action"].(string)
	if !ok || action == "" || jsstr.Len16(action) > 128 {
		return bad("action is required")
	}
	if len(o.Actions) > 0 {
		known := false
		for _, a := range o.Actions {
			known = known || a == action
		}
		if !known {
			return bad("unknown action")
		}
	}
	p := Params{Action: action, IP: info.IP, UserAgent: info.UserAgent}
	if v, has := in["avoid"]; has {
		s, _ := v.(string)
		if !wire.Type(s).Valid() {
			return bad("invalid avoid")
		}
		p.Avoid = wire.Type(s)
	}
	if v, has := in["level"]; has {
		s, _ := v.(string)
		if wire.Level(s).Rank() < 0 {
			return bad("invalid level")
		}
		p.Level = wire.Level(s)
	}
	if v, has := in["deviceId"]; has {
		// Empty is refused like in ParseSignals: it would bind every such client to one shared dev:.
		s, ok := v.(string)
		if !ok || s == "" || jsstr.Len16(s) > 128 {
			return bad("invalid deviceId")
		}
		p.DeviceID = s
	}
	if v, has := in["accessible"]; has {
		b, ok := v.(bool)
		if !ok {
			return bad("invalid accessible")
		}
		p.Accessible = b
	}
	c, err := src.Challenge(ctx, p)
	if err != nil {
		return ErrorResult(err, o.OnError)
	}
	return Result{Status: 200, Headers: noStore, Body: c}
}

// ErrorResult maps a gate or generator error to a response; anything else is a
// plain 500 without details (reported to onError).
func ErrorResult(err error, onError func(error)) Result {
	var ge *gate.Error
	if errors.As(err, &ge) {
		return Result{Status: ge.Status(), Headers: withNoStore(ge.Headers()), Body: ge.Body()}
	}
	var ke *kerr.Error
	if errors.As(err, &ke) {
		switch ke.Code {
		case kerr.Busy:
			retry := ke.RetryAfterSeconds
			if retry == 0 {
				retry = 2
			}
			return Result{Status: 429, Headers: withNoStore(map[string]string{"Retry-After": itoa(retry)}),
				Body: gate.ErrorBody{Error: gate.RateLimited, RetryAfterSeconds: retry}}
		case kerr.Config:
			return bad(ke.Message)
		}
	}
	if onError != nil {
		onError(err)
	}
	return Result{Status: 500, Headers: noStore, Body: errorBody{"internal"}}
}

// Write sends a Result as JSON (Content-Type first, then the headers).
func Write(w http.ResponseWriter, res Result) {
	var buf bytes.Buffer
	enc := json.NewEncoder(&buf)
	enc.SetEscapeHTML(false)
	if err := enc.Encode(res.Body); err != nil {
		res = Result{Status: 500, Headers: noStore, Body: errorBody{"internal"}}
		buf.Reset()
		_ = enc.Encode(res.Body)
	}
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	for k, v := range res.Headers {
		w.Header().Set(k, v)
	}
	w.WriteHeader(res.Status)
	_, _ = w.Write(bytes.TrimRight(buf.Bytes(), "\n"))
}

// ChallengeHandler is the endpoint the <kelid-captcha> element calls (mount it
// at POST /kelid/challenge). Anything but POST is answered with 405; a body over
// the limit with 413; invalid JSON with 400.
func ChallengeHandler(src Source, o Options) http.Handler {
	max := o.maxBody()
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost {
			Write(w, Result{Status: 405, Headers: withNoStore(map[string]string{"Allow": "POST"}), Body: errorBody{"method_not_allowed"}})
			return
		}
		if r.ContentLength > int64(max) {
			Write(w, bodyErrorResult(ErrBodyTooLarge))
			return
		}
		body, err := ReadBody(r.Body, max)
		if err != nil {
			Write(w, bodyErrorResult(err))
			return
		}
		Write(w, HandleChallenge(r.Context(), src, body, RequestInfo{IP: o.ip(r), UserAgent: r.UserAgent()}, o))
	})
}

func bodyErrorResult(err error) Result {
	if errors.Is(err, ErrBodyTooLarge) {
		return Result{Status: 413, Headers: noStore, Body: errorBody{"payload_too_large"}}
	}
	return Result{Status: 400, Headers: noStore, Body: errorBody{"bad_request"}}
}
