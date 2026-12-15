package puzzle

import (
	"encoding/json"
	"math"
	"os"
	"path/filepath"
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

func numPtr(n *num) *float64 {
	if n == nil {
		return nil
	}
	f := float64(*n)
	return &f
}

type answerCase struct {
	Kind     string          `json:"kind"`
	Answer   json.RawMessage `json:"answer"`
	Solution struct {
		X     *num
		Y     *num
		Angle *num
		Scale *num
		Taps  *[]struct{ X, Y num }
		Text  *string
	} `json:"solution"`
	A        *num            `json:"a"`
	B        *num            `json:"b"`
	Raw      string          `json:"raw"`
	Expected json.RawMessage `json:"expected"`
}

func TestAnswerVectors(t *testing.T) {
	data, err := os.ReadFile(filepath.Join(fixtureDir, "trace-answer-vectors.json"))
	if err != nil {
		t.Fatal(err)
	}
	var file struct {
		Cases []json.RawMessage `json:"cases"`
	}
	if err := json.Unmarshal(data, &file); err != nil {
		t.Fatal(err)
	}
	counts := map[string]int{}
	for index, raw := range file.Cases {
		var c answerCase
		if err := json.Unmarshal(raw, &c); err != nil {
			t.Fatalf("case %d: %v", index, err)
		}
		switch c.Kind {
		case "answer":
			var a Answer
			if err := json.Unmarshal(c.Answer, &a); err != nil {
				t.Fatalf("case %d answer: %v", index, err)
			}
			s := &wire.Solution{
				X: numPtr(c.Solution.X), Y: numPtr(c.Solution.Y),
				Angle: numPtr(c.Solution.Angle), Scale: numPtr(c.Solution.Scale), Text: c.Solution.Text,
			}
			if c.Solution.Taps != nil {
				s.Taps = []wire.Point{}
				for _, p := range *c.Solution.Taps {
					s.Taps = append(s.Taps, wire.Point{X: float64(p.X), Y: float64(p.Y)})
				}
			}
			var want bool
			if err := json.Unmarshal(c.Expected, &want); err != nil {
				t.Fatalf("case %d: %v", index, err)
			}
			if got := CheckAnswer(a, s); got != want {
				t.Errorf("case %d (%s): got %v, want %v\n%.300s", index, a.Kind, got, want, raw)
			}
		case "angle":
			var a, b, want num
			if c.A != nil {
				a = *c.A
			}
			if c.B != nil {
				b = *c.B
			}
			if err := json.Unmarshal(c.Expected, &want); err != nil {
				t.Fatalf("case %d: %v", index, err)
			}
			got := AngleDistance(float64(a), float64(b))
			if !(got == float64(want) || math.IsNaN(got) && math.IsNaN(float64(want))) {
				t.Errorf("case %d: AngleDistance(%v, %v) = %v, want %v", index, a, b, got, want)
			}
		case "normalize":
			var want string
			if err := json.Unmarshal(c.Expected, &want); err != nil {
				t.Fatal(err)
			}
			if got := NormalizeAccessibleAnswer(c.Raw); got != want {
				t.Errorf("case %d: normalize(%q) = %q, want %q", index, c.Raw, got, want)
			}
		default:
			continue
		}
		counts[c.Kind]++
	}
	t.Logf("cases checked: %v", counts)
	if counts["answer"] != 818 || counts["angle"] != 71 || counts["normalize"] != 32 {
		t.Errorf("unexpected case counts %v", counts)
	}
}
