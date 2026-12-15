package kelid

import (
	"encoding/json"
	"math"

	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/internal/jsstr"
	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/wire"
)

// DecodeSolution decodes a JSON body into the loosely typed value ParseSolution
// and Verify take. Invalid JSON gives nil, which Verify answers as malformed.
func DecodeSolution(data []byte) any {
	var v any
	if err := json.Unmarshal(data, &v); err != nil {
		return nil
	}
	return v
}

func isHex32(s string) bool {
	if len(s) != 32 {
		return false
	}
	for i := 0; i < len(s); i++ {
		c := s[i]
		if (c < '0' || c > '9') && (c < 'a' || c > 'f') {
			return false
		}
	}
	return true
}

// number reads a JSON number (a float64 from encoding/json, or any Go number
// type for programmatic callers).
func number(v any) (float64, bool) {
	switch n := v.(type) {
	case float64:
		return n, true
	case float32:
		return float64(n), true
	case int:
		return float64(n), true
	case int32:
		return float64(n), true
	case int64:
		return float64(n), true
	case uint:
		return float64(n), true
	case uint32:
		return float64(n), true
	case uint64:
		return float64(n), true
	case json.Number:
		f, err := n.Float64()
		return f, err == nil
	}
	return 0, false
}

func finite(v any) (float64, bool) {
	f, ok := number(v)
	return f, ok && !math.IsNaN(f) && !math.IsInf(f, 0)
}

func integer(v any) (float64, bool) {
	f, ok := finite(v)
	return f, ok && f == math.Floor(f)
}

// object returns a JSON object (not an array, not null).
func object(v any) (map[string]any, bool) {
	m, ok := v.(map[string]any)
	return m, ok && m != nil
}

// coordinate reads an optional coordinate: ok=false when present but not a
// number in [-1000, 4000]; nil when absent.
func coordinate(m map[string]any, key string) (*float64, bool) {
	v, has := m[key]
	if !has {
		return nil, true
	}
	f, ok := finite(v)
	if !ok || f < -1000 || f > 4000 {
		return nil, false
	}
	return &f, true
}

// point reads a required {x, y}.
func point(v any) (wire.Point, bool) {
	m, ok := object(v)
	if !ok {
		return wire.Point{}, false
	}
	x, okx := coordinate(m, "x")
	y, oky := coordinate(m, "y")
	if !okx || !oky || x == nil || y == nil {
		return wire.Point{}, false
	}
	return wire.Point{X: *x, Y: *y}, true
}

// ParseSolution validates the untrusted body of a solution (trust boundary): the
// decoded JSON as encoding/json produces it (map[string]any, []any, float64,
// string, bool, nil). It returns false for anything that does not have the
// documented shape and bounds, so the work done on hostile input is bounded: at
// most wire.MaxTraceSamples trace samples and wire.MaxTaps taps are ever read.
func ParseSolution(raw any) (*wire.Solution, bool) {
	body, ok := object(raw)
	if !ok {
		return nil, false
	}
	id, ok := body["id"].(string)
	if !ok || !isHex32(id) {
		return nil, false
	}
	s := &wire.Solution{ID: id}
	// powNumber ?? 0: absent and null both mean 0.
	if pv, has := body["powNumber"]; has && pv != nil {
		f, ok := integer(pv)
		if !ok || f < 0 {
			return nil, false
		}
		s.PowNumber = f
	}
	var okc bool
	if s.X, okc = coordinate(body, "x"); !okc {
		return nil, false
	}
	if s.Y, okc = coordinate(body, "y"); !okc {
		return nil, false
	}
	if v, has := body["angle"]; has {
		f, ok := finite(v)
		if !ok || math.Abs(f) > 720 {
			return nil, false
		}
		s.Angle = &f
	}
	if v, has := body["scale"]; has {
		f, ok := finite(v)
		if !ok || f < 0.2 || f > 3 {
			return nil, false
		}
		s.Scale = &f
	}
	if v, has := body["type"]; has {
		t, ok := v.(string)
		if !ok || (t != "checkbox" && !wire.Type(t).Valid()) {
			return nil, false
		}
		s.Type = t
	}
	if v, has := body["input"]; has {
		in, _ := v.(string)
		if in != string(wire.InputPointer) && in != string(wire.InputKeyboard) && in != string(wire.InputTouch) {
			return nil, false
		}
		s.Input = wire.Input(in)
	}
	if v, has := body["taps"]; has {
		list, ok := v.([]any)
		if !ok || len(list) > wire.MaxTaps {
			return nil, false
		}
		s.Taps = make([]wire.Point, 0, len(list))
		for _, t := range list {
			p, ok := point(t)
			if !ok {
				return nil, false
			}
			s.Taps = append(s.Taps, p)
		}
	}
	if v, has := body["trace"]; has {
		list, ok := v.([]any)
		if !ok || len(list) > wire.MaxTraceSamples {
			return nil, false
		}
		s.Trace = make([]wire.TraceSample, 0, len(list))
		for _, sm := range list {
			m, ok := object(sm)
			if !ok {
				return nil, false
			}
			t, okt := integer(m["t"])
			p, okp := point(m)
			if !okt || !okp || t < 0 || t > 3_600_000 {
				return nil, false
			}
			s.Trace = append(s.Trace, wire.TraceSample{T: t, X: p.X, Y: p.Y})
		}
	}
	if v, has := body["click"]; has {
		p, ok := point(v)
		if !ok {
			return nil, false
		}
		s.Click = &p
	}
	if v, has := body["box"]; has {
		m, ok := object(v)
		if !ok {
			return nil, false
		}
		w, okw := finite(m["width"])
		h, okh := finite(m["height"])
		if !okw || !okh || w < wire.CheckboxBoxMin || w > wire.CheckboxBoxMax || h < wire.CheckboxBoxMin || h > wire.CheckboxBoxMax {
			return nil, false
		}
		s.Box = &wire.Size{Width: w, Height: h}
	}
	if v, has := body["elapsedMs"]; has {
		f, ok := finite(v)
		if !ok || f < 0 || f > 3_600_000 {
			return nil, false
		}
		s.ElapsedMs = &f
	}
	if v, has := body["text"]; has {
		t, ok := v.(string)
		if !ok || jsstr.Len16(t) > 128 {
			return nil, false
		}
		s.Text = &t
	}
	return s, true
}
