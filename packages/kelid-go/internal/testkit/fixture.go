package testkit

import (
	"bytes"
	"encoding/json"
	"math"
	"os"
	"path/filepath"
	"reflect"
	"strconv"
	"testing"
)

// FixturePath is the path of a golden vector file shared with the PHP port.
func FixturePath(relToModule string) string {
	return filepath.FromSlash(relToModule)
}

// LoadJSON reads a fixture file into v. A missing fixture fails the test.
func LoadJSON(t testing.TB, path string, v any) {
	t.Helper()
	b, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("read fixture %s: %v", path, err)
	}
	if err := json.Unmarshal(b, v); err != nil {
		t.Fatalf("decode fixture %s: %v", path, err)
	}
}

// Num is a float64 that also reads the vector encodings of the non-finite
// numbers: the strings "NaN", "Infinity", "-Infinity" and {"$n":"..."}.
type Num float64

// UnmarshalJSON implements json.Unmarshaler.
func (n *Num) UnmarshalJSON(b []byte) error {
	v, err := decodeNumber(b)
	*n = Num(v)
	return err
}

// F is the float64 value.
func (n Num) F() float64 { return float64(n) }

func decodeNumber(b []byte) (float64, error) {
	b = bytes.TrimSpace(b)
	if len(b) > 0 && b[0] == '{' {
		var w struct {
			N string `json:"$n"`
		}
		if err := json.Unmarshal(b, &w); err != nil {
			return 0, err
		}
		return special(w.N), nil
	}
	if len(b) > 0 && b[0] == '"' {
		var s string
		if err := json.Unmarshal(b, &s); err != nil {
			return 0, err
		}
		return special(s), nil
	}
	return strconv.ParseFloat(string(b), 64)
}

func special(s string) float64 {
	switch s {
	case "NaN":
		return math.NaN()
	case "Infinity":
		return math.Inf(1)
	case "-Infinity":
		return math.Inf(-1)
	}
	f, err := strconv.ParseFloat(s, 64)
	if err != nil {
		return math.NaN()
	}
	return f
}

// Revive walks a decoded JSON value and turns the non-finite number encodings
// ("NaN", "Infinity", "-Infinity" strings and {"$n": ...} objects) into float64.
// Use it on values that are numbers in the reference (config overrides).
func Revive(v any) any {
	switch x := v.(type) {
	case map[string]any:
		if len(x) == 1 {
			if s, ok := x["$n"].(string); ok {
				return special(s)
			}
		}
		for k, e := range x {
			x[k] = Revive(e)
		}
		return x
	case []any:
		for i, e := range x {
			x[i] = Revive(e)
		}
		return x
	case string:
		switch x {
		case "NaN", "Infinity", "-Infinity":
			return special(x)
		}
	}
	return v
}

// ReviveMap is Revive for an object.
func ReviveMap(raw json.RawMessage) map[string]any {
	if len(raw) == 0 || string(raw) == "null" {
		return nil
	}
	var m map[string]any
	if err := json.Unmarshal(raw, &m); err != nil {
		return nil
	}
	return Revive(m).(map[string]any)
}

// NormalizeCalls makes a list of store calls comparable: it round-trips it
// through JSON so int64/float64/json.Number differences vanish.
func NormalizeCalls(calls [][]any) []any {
	b, _ := json.Marshal(calls)
	var out []any
	_ = json.Unmarshal(b, &out)
	if out == nil {
		out = []any{}
	}
	return out
}

// CallsEqual compares recorded store calls with the fixture's.
func CallsEqual(t testing.TB, label string, got [][]any, want json.RawMessage) {
	t.Helper()
	var w []any
	if len(want) > 0 {
		if err := json.Unmarshal(want, &w); err != nil {
			t.Fatalf("%s: bad fixture calls: %v", label, err)
		}
	}
	if w == nil {
		w = []any{}
	}
	g := NormalizeCalls(got)
	if !reflect.DeepEqual(g, w) {
		gb, _ := json.Marshal(g)
		wb, _ := json.Marshal(w)
		t.Errorf("%s: store calls differ\n got: %s\nwant: %s", label, gb, wb)
	}
}
