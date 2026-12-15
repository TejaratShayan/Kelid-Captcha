package puzzle

import (
	"math"

	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/puzzle/jsrt"
	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/wire"
)

// finite reports whether v is set and a finite number.
func finite(v *float64) bool { return v != nil && !math.IsNaN(*v) && !math.IsInf(*v, 0) }

// AngleDistance is the shortest distance between two angles in degrees
// (0..180). It uses JavaScript's remainder semantics (sign of the dividend).
func AngleDistance(a, b float64) float64 {
	diff := math.Mod(math.Mod(a-b, 360)+360, 360)
	return math.Min(diff, 360-diff)
}

// within reports whether tap is at most tol away from target.
func within(tap, target wire.Point, tol float64) bool {
	return jsrt.Hypot(tap.X-target.X, tap.Y-target.Y) <= tol
}

// tilesOf is the tiles under two taps; ok is false unless there are exactly
// two taps inside the grid.
func tilesOf(a Answer, taps []wire.Point) (tiles [2][2]float64, ok bool) {
	if len(taps) != 2 {
		return tiles, false
	}
	for i, tap := range taps {
		col := math.Floor(tap.X / a.TileWidth)
		row := math.Floor(tap.Y / a.TileHeight)
		if !(col >= 0 && col < float64(a.Columns) && row >= 0 && row < float64(a.Rows)) {
			return tiles, false
		}
		tiles[i] = [2]float64{col, row}
	}
	return tiles, true
}

func isCell(t [2]float64, c Cell) bool { return t[0] == float64(c.Col) && t[1] == float64(c.Row) }

// CheckAnswer reports whether the solution is inside the answer's tolerance
// window. The caller has already matched the type. It never says why a
// solution failed, and malformed input (missing or non-finite numbers, wrong
// tap counts) is simply wrong.
func CheckAnswer(a Answer, s *wire.Solution) bool {
	if s == nil || len(s.Taps) > wire.MaxTaps {
		return false
	}
	taps := s.Taps
	switch a.Kind {
	case Kind(wire.Slider):
		// A stale client sends only x: y is missing and the answer is wrong.
		return finite(s.X) && finite(s.Y) && jsrt.Hypot(*s.X-a.X, *s.Y-a.Y) <= a.Tolerance
	case Kind(wire.Rotate), Kind(wire.Ring):
		// The picture was shown turned by ShownAngle; upright again when the sum is 0 (mod 360).
		return finite(s.Angle) && AngleDistance(a.ShownAngle+*s.Angle, 0) <= a.Tolerance
	case Kind(wire.Swap):
		tiles, ok := tilesOf(a, taps)
		if !ok {
			return false
		}
		return (isCell(tiles[0], a.A) && isCell(tiles[1], a.B)) || (isCell(tiles[0], a.B) && isCell(tiles[1], a.A))
	case Kind(wire.Pair):
		if len(taps) != 2 || len(a.Targets) != 2 {
			return false
		}
		t0, t1 := a.Targets[0], a.Targets[1]
		return (within(taps[0], t0, a.Tolerance) && within(taps[1], t1, a.Tolerance)) ||
			(within(taps[0], t1, a.Tolerance) && within(taps[1], t0, a.Tolerance))
	case Kind(wire.Shadow), Kind(wire.Keypath):
		if len(taps) != 2 {
			return false
		}
		return within(taps[0], a.From, a.FromTolerance) && within(taps[1], a.To, a.ToTolerance)
	case Kind(wire.Icons):
		if len(taps) != len(a.Targets) {
			return false
		}
		for i, target := range a.Targets {
			if !within(taps[i], target, a.Tolerance) {
				return false
			}
		}
		return true
	case Kind(wire.Gobang):
		tiles, ok := tilesOf(a, taps)
		return ok && isCell(tiles[0], a.FromCell) && isCell(tiles[1], a.ToCell)
	case Kind(wire.Odd):
		return len(taps) == 1 && within(taps[0], a.Target, a.Tolerance)
	case Kind(wire.Scale):
		return finite(s.Scale) && math.Abs(*s.Scale-a.TargetScale) <= a.Tolerance
	case KindAccessible:
		return s.Text != nil && NormalizeAccessibleAnswer(*s.Text) == a.Expected
	}
	return false
}
