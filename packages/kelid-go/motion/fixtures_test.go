package motion

import (
	"encoding/json"
	"math"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/wire"
)

// num is a JSON number, or one of the strings the fixtures use for a
// non-finite value.
type num float64

func (n *num) UnmarshalJSON(b []byte) error {
	var s string
	if json.Unmarshal(b, &s) == nil {
		switch s {
		case "NaN":
			*n = num(math.NaN())
		case "Infinity":
			*n = num(math.Inf(1))
		case "-Infinity":
			*n = num(math.Inf(-1))
		default:
			return json.Unmarshal([]byte(s), (*float64)(n))
		}
		return nil
	}
	return json.Unmarshal(b, (*float64)(n))
}

type fixturePoint struct{ X, Y num }

type fixtureInput struct {
	Type  string `json:"type"`
	Input string `json:"input"`
	Trace *[]struct {
		T float64 `json:"t"`
		X num     `json:"x"`
		Y num     `json:"y"`
	} `json:"trace"`
	Piece *struct {
		Size, StartX, StartY float64
	} `json:"piece"`
	Taps      *[]fixturePoint `json:"taps"`
	Angle     *num            `json:"angle"`
	Scale     *num            `json:"scale"`
	Click     *fixturePoint   `json:"click"`
	ElapsedMs *float64        `json:"elapsedMs"`
}

type xy struct {
	X *num `json:"x"`
	Y *num `json:"y"`
}

func ptr(n *num) *float64 {
	if n == nil {
		return nil
	}
	f := float64(*n)
	return &f
}

func toInput(t *testing.T, raw json.RawMessage) Input {
	t.Helper()
	var f fixtureInput
	if err := json.Unmarshal(raw, &f); err != nil {
		t.Fatal(err)
	}
	var pos xy
	if err := json.Unmarshal(raw, &pos); err != nil {
		t.Fatal(err)
	}
	in := Input{
		Type: wire.Type(f.Type), Input: wire.Input(f.Input),
		X: ptr(pos.X), Y: ptr(pos.Y), Angle: ptr(f.Angle), Scale: ptr(f.Scale), ElapsedMs: f.ElapsedMs,
	}
	if f.Trace != nil {
		in.Trace = make([]wire.TraceSample, 0, len(*f.Trace))
		for _, s := range *f.Trace {
			in.Trace = append(in.Trace, wire.TraceSample{T: s.T, X: float64(s.X), Y: float64(s.Y)})
		}
	}
	if f.Piece != nil {
		in.Piece = &Piece{Size: f.Piece.Size, StartX: f.Piece.StartX, StartY: f.Piece.StartY}
	}
	if f.Taps != nil {
		in.Taps = make([]wire.Point, 0, len(*f.Taps))
		for _, p := range *f.Taps {
			in.Taps = append(in.Taps, wire.Point{X: float64(p.X), Y: float64(p.Y)})
		}
	}
	if f.Click != nil {
		in.Click = &wire.Point{X: float64(f.Click.X), Y: float64(f.Click.Y)}
	}
	return in
}

func TestTraceVectors(t *testing.T) {
	data, err := os.ReadFile(filepath.Join("..", "..", "kelid-php", "tests", "Fixtures", "trace-answer-vectors.json"))
	if err != nil {
		t.Fatal(err)
	}
	var file struct {
		Cases []json.RawMessage `json:"cases"`
	}
	if err := json.Unmarshal(data, &file); err != nil {
		t.Fatal(err)
	}
	seen, mismatches := 0, 0
	for index, raw := range file.Cases {
		var c struct {
			Kind     string             `json:"kind"`
			Input    json.RawMessage    `json:"input"`
			Limits   map[string]float64 `json:"limits"`
			Expected json.RawMessage    `json:"expected"`
		}
		if err := json.Unmarshal(raw, &c); err != nil {
			t.Fatalf("case %d: %v", index, err)
		}
		if c.Kind != "trace" {
			continue
		}
		seen++
		limits, err := DefaultLimits.WithOverrides(c.Limits)
		if err != nil {
			t.Fatalf("case %d: %v", index, err)
		}
		// The reference faults on an empty trace when a minimum is overridden to 0; Go refuses it.
		want := ""
		if string(c.Expected) != "null" {
			if err := json.Unmarshal(c.Expected, &want); err != nil {
				t.Fatalf("case %d: %v", index, err)
			}
			if strings.HasPrefix(want, "THROWS:") {
				want = ReasonTooFewSamples
			}
		}
		reason, ok := Check(toInput(t, c.Input), limits)
		if reason != want || ok != (want == "") {
			mismatches++
			if mismatches <= 15 {
				t.Errorf("case %d: got %q (ok=%v), want %q\n%.300s", index, reason, ok, want, raw)
			}
		}
	}
	if seen < 2900 {
		t.Fatalf("only %d trace cases", seen)
	}
	t.Logf("%d trace cases, %d mismatches", seen, mismatches)
}

func TestEmptyTraceNeverPanics(t *testing.T) {
	empty := []wire.TraceSample{}
	zero := DefaultLimits
	zero.MinDragSamples, zero.MinKeySamples, zero.MinCheckboxSamples = 0, 0, 0
	one, two := wire.Point{X: 1, Y: 1}, wire.Point{X: 2, Y: 2}
	click := wire.Point{X: 1, Y: 1}
	cases := []Input{
		{Type: wire.Slider, Input: wire.InputPointer, Trace: empty},
		{Type: wire.Slider, Input: wire.InputKeyboard, Trace: empty},
		{Type: wire.Rotate, Input: wire.InputKeyboard, Trace: empty},
		{Type: wire.Scale, Input: wire.InputKeyboard, Trace: empty},
		{Type: wire.Swap, Input: wire.InputPointer, Trace: empty, Taps: []wire.Point{one, two}},
		{Type: wire.Swap, Input: wire.InputKeyboard, Trace: empty, Taps: []wire.Point{one, two}},
		{Type: TypeCheckbox, Input: wire.InputPointer, Trace: empty, Click: &click},
	}
	for _, in := range cases {
		reason, ok := Check(in, zero)
		if ok || reason != ReasonTooFewSamples {
			t.Errorf("%s/%s: got %q ok=%v, want %q", in.Type, in.Input, reason, ok, ReasonTooFewSamples)
		}
	}
	if reason, ok := Check(Input{Type: wire.Slider, Input: wire.InputPointer}, zero); ok || reason != ReasonNoTrace {
		t.Errorf("nil trace: got %q ok=%v", reason, ok)
	}
}

func TestOverridesRefuseTyposAndNonFinite(t *testing.T) {
	if _, err := DefaultLimits.WithOverrides(map[string]float64{"minDragSample": 1}); err == nil {
		t.Error("unknown limit accepted")
	}
	if _, err := DefaultLimits.WithOverrides(map[string]float64{"maxSpeed": math.NaN()}); err == nil {
		t.Error("NaN limit accepted")
	}
	got, err := DefaultLimits.WithOverrides(map[string]float64{"maxSpeed": 3})
	if err != nil || got.MaxSpeed != 3 || got.MinDragSamples != 8 || DefaultLimits.MaxSpeed != 10 {
		t.Errorf("override: %+v %v", got, err)
	}
}
