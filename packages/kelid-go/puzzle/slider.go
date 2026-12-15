package puzzle

import (
	"errors"
	"math"

	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/wire"
)

// Slider puzzle geometry.
const (
	sliderWidth  = 360
	sliderHeight = 200
	// sliderTolerance is the accepted distance between the dropped piece and the true hole.
	sliderTolerance = 6
	// sliderStartMargin is the distance of the piece's start corner from the picture's left edge and from its bottom edge.
	sliderStartMargin = 6
	minHoles          = 3
	maxHoles          = 4
	// maxDecoyOverlap: a decoy must overlap the true shape (same position) by less than this.
	maxDecoyOverlap = 0.86
	holeGap         = 8
	edgeGap         = 4
)

// hole is a hole shape in its local frame plus its bounding box.
type hole struct {
	mask *Mask
	box  box
}

func holeOf(m *Mask) hole {
	b, ok := m.bounds(0.02)
	if !ok {
		b = box{0, 0, m.Width, m.Height}
	}
	return hole{m, b}
}

// at moves a mask of a local frame to absolute coordinates.
func at(m *Mask, x0, y0 int) *Mask {
	return &Mask{X0: x0, Y0: y0, Width: m.Width, Height: m.Height, Data: m.Data}
}

// shadeHole gives a hole its look: darkened inside, inner shadow top-left,
// highlight bottom-right.
func shadeHole(scene *Raster, h *Mask, strength float64) {
	lowered := h.shifted(2, 2)
	positive := func(a, b float64) float64 { return math.Max(0, a-b) }
	inner := h.combine(lowered, positive)
	outer := lowered.combine(h, positive)
	scene.shade(h, 1-0.5*strength)
	scene.shade(inner, 1-0.35*strength)
	scene.paint(outer, white, nil, 0.4*strength)
}

// decoyOf is a decoy: the true shape changed in one subtle way (turned,
// mirrored, resized, other tabs or sides) until it differs from the true one
// enough to tell apart when looking, but not by darkness, edge strength or
// size class. Every hole is shaded and sharpened the same way. It returns nil
// when no variant fit.
func decoyOf(truth *Mask, kind PieceKind, size float64, frame int, rng *Rng) *Mask {
	local := Frame{0, 0, frame, frame}
	half := float64(frame) / 2
	for attempt := 0; attempt < 10; attempt++ {
		var candidate *Mask
		switch rng.Int(0, 4) {
		case 0: // Same family, other tabs / sides / points.
			candidate = pieceMask(kind, half, half, size, local, rng).crisp()
		case 1:
			candidate = truth.transformed(pick(rng, []float64{math.Pi / 2, math.Pi, -math.Pi / 2}), 1, false)
		case 2:
			candidate = truth.transformed(0, 1, true)
		case 3:
			angle := rng.Between(-0.7, 0.7)
			factor := pick(rng, []float64{0.8, 0.86, 1.16, 1.22})
			candidate = truth.transformed(angle, 1+(factor-1)*rng.style.DecoyVariation, false)
		default:
			var others []PieceKind
			for _, k := range pieceKinds {
				if k != kind {
					others = append(others, k)
				}
			}
			other := pick(rng, others)
			candidate = pieceMask(other, half, half, size*rng.Between(0.94, 1.06), local, rng).crisp()
		}
		b, ok := candidate.bounds(0.02)
		if !ok || float64(b.width) < size*0.6 {
			continue
		}
		if candidate.overlap(truth) < maxDecoyOverlap {
			return candidate
		}
	}
	return nil
}

// placeHoles picks random frame positions so that no two holes' boxes touch;
// it reports false when it does not fit.
func placeHoles(holes []hole, rng *Rng) ([]Point, bool) {
	type edges struct{ left, top, right, bottom int }
	placed := make([]Point, 0, len(holes))
	boxes := make([]edges, 0, len(holes))
	for _, h := range holes {
		found := false
		for attempt := 0; attempt < 80 && !found; attempt++ {
			minX := edgeGap - h.box.x
			maxX := sliderWidth - edgeGap - h.box.width - h.box.x
			minY := edgeGap - h.box.y
			maxY := sliderHeight - edgeGap - h.box.height - h.box.y
			if maxX < minX || maxY < minY {
				return nil, false
			}
			x := rng.Int(minX, maxX)
			y := rng.Int(minY, maxY)
			b := edges{x + h.box.x, y + h.box.y, x + h.box.x + h.box.width, y + h.box.y + h.box.height}
			clear := true
			for _, o := range boxes {
				if b.left < o.right+holeGap && b.right > o.left-holeGap && b.top < o.bottom+holeGap && b.bottom > o.top-holeGap {
					clear = false
					break
				}
			}
			if !clear {
				continue
			}
			boxes = append(boxes, b)
			placed = append(placed, Point{X: float64(x), Y: float64(y)})
			found = true
		}
		if !found {
			return nil, false
		}
	}
	return placed, true
}

// generateSlider draws a slider jigsaw with several holes: a textured picture
// with 3-4 hole-shaped dents of which only one matches the piece exactly; the
// others are turned, mirrored, resized or re-tabbed variants with the same
// shading, so the user has to compare shapes. The piece is a separate
// transparent sprite that the user drags freely in 2D from a tray under the
// picture. The answer is the sprite position (top-left, image pixels) at
// which it sits in the true hole.
//
// The picture is quantised to the palette BEFORE the piece is cut out, and
// the piece shows texture taken from a shifted place, so comparing its pixels
// with the (darkened) content of the holes does not reveal the true one.
func generateSlider(rng *Rng, _ string) (*Generated, error) {
	scene := NewRaster(sliderWidth, sliderHeight)
	paintBackground(scene, rng, allFamilies)
	snapToPalette(scene, true, rng.style.DitherPhase)

	size := float64(rng.Int(36, 44))
	kind := PieceJigsaw
	if !rng.Chance(0.5) {
		kind = pick(rng, pieceKinds)
	}
	frame := int(math.Ceil(size * 1.8))
	local := Frame{0, 0, frame, frame}
	truth := pieceMask(kind, float64(frame)/2, float64(frame)/2, size, local, rng).crisp()

	// Decoy shapes are drawn once and re-used across layout attempts (drawing is the costly part).
	var pool []hole
	for tries := 0; len(pool) < maxHoles-1 && tries < 12; tries++ {
		if d := decoyOf(truth, kind, size, frame, rng); d != nil {
			pool = append(pool, holeOf(d))
		}
	}
	if len(pool) < minHoles-1 {
		return nil, errors.New("puzzle: slider decoys could not be drawn")
	}

	var holes []hole
	var spots []Point
	for layout := 0; layout < 40 && spots == nil; layout++ {
		wanted := minHoles
		if layout < 25 {
			wanted = rng.Int(minHoles, min(maxHoles, len(pool)+1))
		}
		holes = append([]hole{holeOf(truth)}, shuffle(rng, pool)[:wanted-1]...)
		spots, _ = placeHoles(holes, rng)
	}
	if spots == nil {
		return nil, errors.New("puzzle: slider layout did not fit")
	}
	trueSpot := spots[0]

	// The piece: pixels of a shifted place (see above), a soft shadow and a
	// light rim, on a transparent frame x frame sprite.
	angle := rng.Between(0, math.Pi*2)
	shift := rng.Between(14, 24)
	dx := int(jsRound(jsCos(angle) * shift))
	dy := int(jsRound(jsSin(angle) * shift))
	piece := NewRaster(frame, frame)
	piece.paint(truth.blurred(2).shifted(1, 2), black, nil, 0.4)
	tx, ty := int(trueSpot.X), int(trueSpot.Y)
	piece.paint(truth, Rgb{}, func(x, y int) Rgb { return scene.pixel(tx+x+dx, ty+y+dy) }, 1)
	rim := truth.combine(truth.blurred(2), func(a, b float64) float64 { return math.Max(0, a*(1-b)*2.2) })
	piece.paint(rim, white, nil, 0.55)

	// Every hole, the true one too, gets a strength from the same range.
	for i, h := range holes {
		shadeHole(scene, at(h.mask, int(spots[i].X), int(spots[i].Y)), rng.Between(0.85, 1))
	}
	// A faint round dent that looks like a hole too (never the right shape).
	ringX := rng.Between(20, sliderWidth-20)
	ringY := rng.Between(20, sliderHeight-20)
	ring := fillPolygons([][]Point{circlePoints(ringX, ringY, rng.Between(8, 12), 28)}, Frame{
		X0: int(math.Floor(ringX - 14)), Y0: int(math.Floor(ringY - 14)), Width: 28, Height: 28,
	})
	scene.shade(ring, 0.8)

	snapToPalette(scene, true, rng.style.DitherPhase)
	return &Generated{
		Type:        wire.Slider,
		Image:       encodeIndexedPng(scene),
		Piece:       encodeRgbaPng(piece),
		Width:       sliderWidth,
		Height:      sliderHeight,
		PieceWidth:  frame,
		PieceHeight: frame,
		Decoys:      spots[1:],
		Answer: Answer{
			Kind: Kind(wire.Slider), X: trueSpot.X, Y: trueSpot.Y, Size: float64(frame),
			Start:     Point{X: sliderStartMargin, Y: sliderHeight + sliderStartMargin},
			Tolerance: sliderTolerance,
		},
	}, nil
}
