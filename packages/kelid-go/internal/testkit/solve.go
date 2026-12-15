package testkit

import (
	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/kelid"
	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/pow"
	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/wire"
)

func pts(p ...[2]float64) []any {
	out := make([]any, len(p))
	for i, q := range p {
		out[i] = map[string]any{"x": q[0], "y": q[1]}
	}
	return out
}

// PowNumber solves the proof of work of a challenge (0 when it has none).
func PowNumber(ch *kelid.Challenge) float64 {
	if ch.Pow == nil {
		return 0
	}
	n, _ := pow.Solve(ch.Pow.Salt, ch.Pow.Challenge, ch.Pow.MaxNumber)
	return float64(n)
}

// Answer is the answer of a person for the known puzzle of type t, without id,
// powNumber or trace (use it with the trace check switched off).
func Answer(t wire.Type) map[string]any {
	a := map[string]any{"type": string(t)}
	switch t {
	case wire.Slider:
		a["x"], a["y"] = 182.0, 62.0
	case wire.Rotate:
		a["angle"] = 262.0
	case wire.Icons:
		a["taps"] = pts([2]float64{62, 91}, [2]float64{198, 121}, [2]float64{131, 168})
	case wire.Swap:
		a["taps"] = pts([2]float64{100, 30}, [2]float64{250, 170})
	case wire.Pair:
		a["taps"] = pts([2]float64{62, 72}, [2]float64{278, 178})
	case wire.Shadow:
		a["taps"] = pts([2]float64{128, 188}, [2]float64{222, 62})
	case wire.Ring:
		a["angle"] = 240.0
	case wire.Gobang:
		a["taps"] = pts([2]float64{30, 210}, [2]float64{150, 30})
	case wire.Odd:
		a["taps"] = pts([2]float64{212, 109})
	case wire.Scale:
		a["scale"] = 1.3
	case wire.Keypath:
		a["taps"] = pts([2]float64{44, 110}, [2]float64{316, 176})
	}
	return a
}

// Solution is the full solution body of a solved known puzzle challenge.
func Solution(ch *kelid.Challenge) map[string]any {
	s := map[string]any{"id": ch.ID, "powNumber": PowNumber(ch)}
	if ch.Type != "" {
		for k, v := range Answer(ch.Type) {
			s[k] = v
		}
	}
	return s
}

// WrongSolution is the solution of the challenge with a wrong puzzle answer.
func WrongSolution(ch *kelid.Challenge) map[string]any {
	s := Solution(ch)
	switch ch.Type {
	case wire.Slider:
		s["x"], s["y"] = 300.0, 100.0
	case wire.Rotate, wire.Ring:
		s["angle"] = 0.0
	case wire.Scale:
		s["scale"] = 0.5
	default:
		s["taps"] = pts([2]float64{1, 1}, [2]float64{2, 2}, [2]float64{3, 3})
		if ch.Type == wire.Odd {
			s["taps"] = pts([2]float64{1, 1})
		}
	}
	return s
}
