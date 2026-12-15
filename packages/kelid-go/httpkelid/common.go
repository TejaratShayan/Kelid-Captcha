// Package httpkelid serves Kelid over net/http: the challenge endpoint the
// <kelid-captcha> element calls (POST /kelid/challenge), a guard for protected
// routes, and the parsing of untrusted request data (solution, client signals,
// client address). It is a port of packages/kelid/src/http/common.ts and web.ts
// with the same JSON shapes, status codes and headers.
package httpkelid

import (
	"encoding/json"
	"errors"
	"io"
	"net"
	"net/http"
	"net/netip"
	"regexp"
	"strconv"
	"strings"

	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/internal/jsstr"
	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/risk"
)

// DefaultMaxBodyBytes is the largest request body that is read (64 KiB).
const DefaultMaxBodyBytes = 65_536

// Body errors of ReadBody.
var (
	// ErrBodyTooLarge: the body is over the limit (answer 413).
	ErrBodyTooLarge = errors.New("httpkelid: request body too large")
	// ErrBodyMalformed: the body is not valid JSON (answer 400).
	ErrBodyMalformed = errors.New("httpkelid: request body is not valid JSON")
)

// ReadBody reads at most max bytes of r and decodes them as JSON. An empty body
// is an empty object, as in the reference. It never buffers more than max+1 bytes.
func ReadBody(r io.Reader, max int) (any, error) {
	if max <= 0 {
		max = DefaultMaxBodyBytes
	}
	raw, err := io.ReadAll(io.LimitReader(r, int64(max)+1))
	if err != nil {
		return nil, ErrBodyMalformed
	}
	return DecodeBody(raw, max)
}

// DecodeBody decodes an already read body (see ReadBody).
func DecodeBody(raw []byte, max int) (any, error) {
	if len(raw) > max {
		return nil, ErrBodyTooLarge
	}
	if len(raw) == 0 {
		return map[string]any{}, nil
	}
	var v any
	if err := json.Unmarshal(raw, &v); err != nil {
		return nil, ErrBodyMalformed
	}
	return v, nil
}

var (
	bracketRe  = regexp.MustCompile(`^\[([0-9a-fA-F:.]+)\](?::\d{1,5})?$`)
	hostPortRe = regexp.MustCompile(`^(\d{1,3}(?:\.\d{1,3}){3}):\d{1,5}$`)
)

// ClientIP is the client address. X-Forwarded-For is ignored unless trustProxy
// is true (set it only when your proxy overwrites the header; otherwise a client
// can pick its own address and defeat every per-address limit). With trustProxy
// the right-most entry is used: the one your own proxy appended, the only one
// the client could not have written. An entry that is not an IP address (garbage,
// a host name, an empty entry) is never used as a key: the address of the
// connection is used instead; ip:port and [ipv6]:port forms are reduced to the
// address. forwardedFor holds the header lines; remoteAddr is the connection
// address (a host:port from net/http is reduced to the host).
func ClientIP(forwardedFor []string, remoteAddr string, trustProxy bool) string {
	if trustProxy && len(forwardedFor) > 0 {
		parts := strings.Split(strings.Join(forwardedFor, ","), ",")
		if ip, ok := forwardedAddress(strings.Trim(parts[len(parts)-1], " \t\r\n\f\v")); ok {
			return ip
		}
	}
	if host, _, err := net.SplitHostPort(remoteAddr); err == nil {
		remoteAddr = host
	}
	if remoteAddr == "" {
		return "unknown"
	}
	return remoteAddr
}

func forwardedAddress(entry string) (string, bool) {
	if entry == "" {
		return "", false
	}
	if m := bracketRe.FindStringSubmatch(entry); m != nil {
		entry = m[1]
	} else if m := hostPortRe.FindStringSubmatch(entry); m != nil {
		entry = m[1]
	}
	a, err := netip.ParseAddr(entry)
	if err != nil || a.Zone() != "" {
		return "", false
	}
	return entry, true
}

// RequestIP is ClientIP for a net/http request.
func RequestIP(r *http.Request, trustProxy bool) string {
	return ClientIP(r.Header.Values("X-Forwarded-For"), r.RemoteAddr, trustProxy)
}

func asBool(v any) *bool {
	if b, ok := v.(bool); ok {
		return &b
	}
	return nil
}

// ParseSignals validates the untrusted kelidSignals of a request body (trust
// boundary). It drops fields of the wrong type or size instead of crashing
// downstream hashing or scoring, and returns nil when nothing valid is left.
func ParseSignals(raw any) *risk.ClientSignals {
	obj, ok := raw.(map[string]any)
	if !ok || obj == nil {
		return nil
	}
	s := &risk.ClientSignals{}
	if d, ok := obj["deviceId"].(string); ok && d != "" && jsstr.Len16(d) <= 128 {
		s.DeviceID = &d
	}
	if f, ok := obj["fillTimeMs"].(float64); ok && f >= 0 && f <= 86_400_000 {
		s.FillTimeMs = &f
	}
	s.Webdriver = asBool(obj["webdriver"])
	s.Untrusted = asBool(obj["untrusted"])
	s.Tampered = asBool(obj["tampered"])
	s.Hidden = asBool(obj["hidden"])
	s.JSOK = asBool(obj["jsOk"])
	if *s == (risk.ClientSignals{}) {
		return nil
	}
	return s
}

func itoa(n int) string { return strconv.Itoa(n) }
