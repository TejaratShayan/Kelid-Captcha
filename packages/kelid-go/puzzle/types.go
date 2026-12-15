// Package puzzle draws Kelid puzzles as PNGs and judges answers. It is a port
// of packages/kelid/src/puzzle; outputs must match the reference fixtures.
package puzzle

import (
	"bytes"
	"encoding/json"
	"fmt"

	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/wire"
)

// Kind names an answer variant (a puzzle type, or "accessible").
type Kind string

// KindAccessible is the opt-in non-visual challenge.
const KindAccessible Kind = "accessible"

// Cell is a tile position in a grid.
type Cell struct {
	Col int `json:"col"`
	Row int `json:"row"`
}

// Answer is what the server keeps to judge a solution. It never leaves the
// server. Exactly the fields of its Kind are meaningful; MarshalJSON writes
// them in the reference key order so JSON matches JSON.stringify output.
type Answer struct {
	Kind Kind

	// slider
	X, Y, Size float64
	Start      wire.Point
	// slider, rotate, icons, pair, ring, odd, scale
	Tolerance float64
	// rotate, ring
	ShownAngle float64
	// icons, pair
	Targets []wire.Point
	// swap, gobang
	Columns, Rows         int
	TileWidth, TileHeight float64 // tiles may be fractional
	A, B                  Cell    // swap
	FromCell, ToCell      Cell    // gobang
	// shadow, keypath
	From, To                   wire.Point
	FromTolerance, ToTolerance float64
	Target                     wire.Point // odd
	TargetScale                float64    // scale
	Expected                   string     // accessible
}

// field is one key/value of the ordered JSON object.
type field struct {
	k string
	v any
}

// fields returns the reference keys of a.Kind in JSON.stringify order
// (packages/kelid/src/puzzle/types.ts declaration order).
func (a Answer) fields() ([]field, error) {
	k := func(key string, v any) field {
		// JSON.stringify prints -0 as 0; encoding/json keeps the sign, which
		// would change the stored answer and its MAC versus Node and PHP.
		if f, ok := v.(float64); ok && f == 0 {
			v = 0.0
		}
		return field{key, v}
	}
	switch a.Kind {
	case Kind(wire.Slider):
		return []field{k("x", a.X), k("y", a.Y), k("size", a.Size), k("start", a.Start), k("tolerance", a.Tolerance)}, nil
	case Kind(wire.Rotate), Kind(wire.Ring):
		return []field{k("shownAngle", a.ShownAngle), k("tolerance", a.Tolerance)}, nil
	case Kind(wire.Icons), Kind(wire.Pair):
		return []field{k("targets", a.Targets), k("tolerance", a.Tolerance)}, nil
	case Kind(wire.Swap):
		return []field{k("columns", a.Columns), k("rows", a.Rows), k("tileWidth", a.TileWidth), k("tileHeight", a.TileHeight), k("a", a.A), k("b", a.B)}, nil
	case Kind(wire.Gobang):
		return []field{k("columns", a.Columns), k("rows", a.Rows), k("tileWidth", a.TileWidth), k("tileHeight", a.TileHeight), k("from", a.FromCell), k("to", a.ToCell)}, nil
	case Kind(wire.Shadow), Kind(wire.Keypath):
		return []field{k("from", a.From), k("to", a.To), k("fromTolerance", a.FromTolerance), k("toTolerance", a.ToTolerance)}, nil
	case Kind(wire.Odd):
		return []field{k("target", a.Target), k("tolerance", a.Tolerance)}, nil
	case Kind(wire.Scale):
		return []field{k("targetScale", a.TargetScale), k("tolerance", a.Tolerance)}, nil
	case KindAccessible:
		return []field{k("expected", a.Expected)}, nil
	}
	return nil, fmt.Errorf("puzzle: unknown answer kind %q", a.Kind)
}

// MarshalJSON writes {"kind":...,<fields in reference order>}.
func (a Answer) MarshalJSON() ([]byte, error) {
	fs, err := a.fields()
	if err != nil {
		return nil, err
	}
	var b bytes.Buffer
	b.WriteString(`{"kind":`)
	kind, _ := json.Marshal(string(a.Kind))
	b.Write(kind)
	for _, f := range fs {
		key, _ := json.Marshal(f.k)
		val, err := json.Marshal(f.v)
		if err != nil {
			return nil, err
		}
		b.WriteByte(',')
		b.Write(key)
		b.WriteByte(':')
		b.Write(val)
	}
	b.WriteByte('}')
	return b.Bytes(), nil
}

// UnmarshalJSON reads an answer written by MarshalJSON (or by the reference
// implementation).
func (a *Answer) UnmarshalJSON(data []byte) error {
	var raw struct {
		Kind          Kind            `json:"kind"`
		X             float64         `json:"x"`
		Y             float64         `json:"y"`
		Size          float64         `json:"size"`
		Start         wire.Point      `json:"start"`
		Tolerance     float64         `json:"tolerance"`
		ShownAngle    float64         `json:"shownAngle"`
		Targets       []wire.Point    `json:"targets"`
		Columns       int             `json:"columns"`
		Rows          int             `json:"rows"`
		TileWidth     float64         `json:"tileWidth"`
		TileHeight    float64         `json:"tileHeight"`
		A             Cell            `json:"a"`
		B             Cell            `json:"b"`
		From          json.RawMessage `json:"from"`
		To            json.RawMessage `json:"to"`
		FromTolerance float64         `json:"fromTolerance"`
		ToTolerance   float64         `json:"toTolerance"`
		Target        wire.Point      `json:"target"`
		TargetScale   float64         `json:"targetScale"`
		Expected      string          `json:"expected"`
	}
	if err := json.Unmarshal(data, &raw); err != nil {
		return err
	}
	*a = Answer{
		Kind: raw.Kind, X: raw.X, Y: raw.Y, Size: raw.Size, Start: raw.Start, Tolerance: raw.Tolerance,
		ShownAngle: raw.ShownAngle, Targets: raw.Targets, Columns: raw.Columns, Rows: raw.Rows,
		TileWidth: raw.TileWidth, TileHeight: raw.TileHeight, A: raw.A, B: raw.B,
		FromTolerance: raw.FromTolerance, ToTolerance: raw.ToTolerance, Target: raw.Target,
		TargetScale: raw.TargetScale, Expected: raw.Expected,
	}
	// "from"/"to" are cells for gobang and points for shadow/keypath.
	from, to := any(&a.From), any(&a.To)
	if a.Kind == Kind(wire.Gobang) {
		from, to = &a.FromCell, &a.ToCell
	}
	for _, p := range []struct {
		raw json.RawMessage
		dst any
	}{{raw.From, from}, {raw.To, to}} {
		if len(p.raw) > 0 {
			if err := json.Unmarshal(p.raw, p.dst); err != nil {
				return err
			}
		}
	}
	if _, err := a.fields(); err != nil {
		return err
	}
	return nil
}

// Generated is a drawn puzzle: PNG bytes for the client plus the secret answer.
type Generated struct {
	Type        wire.Type
	Image       []byte
	Piece       []byte // slider, ring, scale: the movable sprite
	Width       int
	Height      int
	PieceWidth  int
	PieceHeight int
	Decoys      []wire.Point // slider: decoy holes (tests only; never stored or sent)
	Count       int          // taps expected (icons 3-4; swap, pair, shadow: 2)
	Columns     int          // swap/gobang grid
	Rows        int
	Answer      Answer
}
