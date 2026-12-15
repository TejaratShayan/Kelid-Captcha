package testkit

import (
	"context"
	"fmt"

	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/puzzle"
	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/wire"
)

// KnownSource is a kelid.PuzzleSource that returns puzzles with a known answer
// (the reference's puzzleSource test seam, no drawing).
type KnownSource struct{}

// Generate implements kelid.PuzzleSource.
func (KnownSource) Generate(_ context.Context, t wire.Type) (*puzzle.Generated, error) {
	return Known(t)
}

func pt(x, y float64) wire.Point { return wire.Point{X: x, Y: y} }

// Known returns the puzzle of type t with the answers of the reference test fixtures.
func Known(t wire.Type) (*puzzle.Generated, error) {
	image := []byte("png-bytes")
	piece := []byte("piece")
	k := func(kind wire.Type) puzzle.Answer { return puzzle.Answer{Kind: puzzle.Kind(kind)} }
	g := &puzzle.Generated{Type: t, Image: image}
	switch t {
	case wire.Slider:
		g.Piece, g.Width, g.Height, g.PieceWidth, g.PieceHeight = piece, 320, 160, 70, 70
		g.Answer = k(t)
		g.Answer.X, g.Answer.Y, g.Answer.Size, g.Answer.Start, g.Answer.Tolerance = 180, 60, 70, pt(6, 166), 6
	case wire.Rotate:
		g.Width, g.Height = 192, 192
		g.Answer = k(t)
		g.Answer.ShownAngle, g.Answer.Tolerance = 100, 10
	case wire.Icons:
		g.Width, g.Height, g.Count = 340, 210, 3
		g.Answer = k(t)
		g.Answer.Targets, g.Answer.Tolerance = []wire.Point{pt(60, 90), pt(200, 120), pt(130, 170)}, 17
	case wire.Swap:
		g.Width, g.Height, g.Count, g.Columns, g.Rows = 360, 216, 2, 5, 3
		g.Answer = k(t)
		g.Answer.Columns, g.Answer.Rows, g.Answer.TileWidth, g.Answer.TileHeight = 5, 3, 72, 72
		g.Answer.A, g.Answer.B = puzzle.Cell{Col: 1, Row: 0}, puzzle.Cell{Col: 3, Row: 2}
	case wire.Pair:
		g.Width, g.Height, g.Count = 360, 240, 2
		g.Answer = k(t)
		g.Answer.Targets, g.Answer.Tolerance = []wire.Point{pt(60, 70), pt(280, 180)}, 18
	case wire.Shadow:
		g.Width, g.Height, g.Count = 360, 250, 2
		g.Answer = k(t)
		g.Answer.From, g.Answer.To, g.Answer.FromTolerance, g.Answer.ToTolerance = pt(130, 190), pt(220, 60), 19, 26
	case wire.Ring:
		g.Piece, g.Width, g.Height, g.PieceWidth, g.PieceHeight = piece, 216, 216, 124, 124
		g.Answer = k(t)
		g.Answer.ShownAngle, g.Answer.Tolerance = 120, 14
	case wire.Gobang:
		g.Width, g.Height, g.Count, g.Columns, g.Rows = 240, 240, 2, 4, 4
		g.Answer = k(t)
		g.Answer.Columns, g.Answer.Rows, g.Answer.TileWidth, g.Answer.TileHeight = 4, 4, 60, 60
		g.Answer.FromCell, g.Answer.ToCell = puzzle.Cell{Col: 0, Row: 3}, puzzle.Cell{Col: 2, Row: 0}
	case wire.Odd:
		g.Width, g.Height, g.Count = 360, 220, 1
		g.Answer = k(t)
		g.Answer.Target, g.Answer.Tolerance = pt(210, 110), 26
	case wire.Scale:
		g.Piece, g.Width, g.Height, g.PieceWidth, g.PieceHeight = piece, 360, 220, 128, 128
		g.Answer = k(t)
		g.Answer.TargetScale, g.Answer.Tolerance = 1.3, 0.11
	case wire.Keypath:
		g.Width, g.Height, g.Count = 360, 220, 2
		g.Answer = k(t)
		g.Answer.From, g.Answer.To, g.Answer.FromTolerance, g.Answer.ToTolerance = pt(44, 110), pt(316, 176), 30, 30
	default:
		return nil, fmt.Errorf("unknown type %q", t)
	}
	return g, nil
}
