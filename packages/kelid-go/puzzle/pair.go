package puzzle

import (
	"errors"
	"math"

	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/puzzle/jsrt"
	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/wire"
)

// Pair puzzle geometry.
const (
	pairWidth  = 360
	pairHeight = 240
	// pairTolerance is the accepted distance between a tap and a twin's centre (the glyphs have a radius of 15-19).
	pairTolerance = 18
	// pairObjects: shapes in the picture; blind odds are 1 in C(9, 2) = 36.
	pairObjects = 9
)

// pairItem is one shape of the pair picture.
type pairItem struct {
	kind   IconKind
	angle  float64
	mirror bool
	radius float64
}

// generatePair draws nine shapes, two of which are identical (same glyph, same
// way up, same handedness; the colours are random and never match). Two
// look-alikes share the twins' glyph but are turned by at least 120 degrees or
// mirrored, so the user has to compare shape and direction, never colour. The
// answer is the two twin centres, in either order.
func generatePair(rng *Rng, _ string) (*Generated, error) {
	// The smallest turn between a look-alike's and the twins' orientation.
	// Evaluated at run time: JS rounds (120*PI) before dividing.
	oneTwenty := 120.0
	minTurn := (oneTwenty * math.Pi) / 180

	image := NewRaster(pairWidth, pairHeight)
	paintBackground(image, rng, allFamilies)

	kind := pick(rng, allowedGlyphs(rng.style, orientedKinds, 8))
	handed := isHanded(kind)
	angle := rng.Between(-0.5, 0.5) + pick(rng, []float64{0, math.Pi / 2, math.Pi, -math.Pi / 2})
	mirror := handed && rng.Chance(0.5)
	base := rng.Between(15.5, 18)
	items := make([]pairItem, 0, pairObjects)
	items = append(items, pairItem{kind, angle, mirror, base + rng.Between(-1.2, 1.2)})
	items = append(items, pairItem{kind, angle, mirror, base + rng.Between(-1.2, 1.2)})
	// Look-alikes: the same glyph turned away from the twins' pose (and mirrored when it is handed).
	for _, sign := range shuffle(rng, []float64{1, -1}) {
		extra := rng.Between(minTurn, math.Pi)
		m := mirror
		if handed && rng.Chance(0.5) {
			m = !mirror
		}
		items = append(items, pairItem{kind, angle + sign*extra, m, base + rng.Between(-1.5, 1.5)})
	}
	var candidates []IconKind
	for _, k := range allowedGlyphs(rng.style, allIconKinds, 8) {
		if k != kind {
			candidates = append(candidates, k)
		}
	}
	others := shuffle(rng, candidates)
	if n := pairObjects - len(items); len(others) > n {
		others = others[:n]
	}
	for _, other := range others {
		a := rng.Between(-math.Pi, math.Pi)
		m := isHanded(other) && rng.Chance(0.5)
		items = append(items, pairItem{other, a, m, base + rng.Between(-1.5, 1.5)})
	}

	// Twins must be far apart and every spot spaced; shuffle the items over the spots.
	var spots []Point
	found := false
	for layout := 0; layout < 20 && !found; layout++ {
		var err error
		spots, err = scatter(rng, pairObjects, area{26, 26, pairWidth - 26, pairHeight - 26}, 54)
		if err != nil {
			return nil, err
		}
		// Any two spots far enough apart may hold the twins (picked at
		// random, then moved to the first two places). Measured on the
		// rounded points the answer stores.
		var far [][2]int
		for a := 0; a < len(spots); a++ {
			for b := a + 1; b < len(spots); b++ {
				dx := jsRound(spots[a].X) - jsRound(spots[b].X)
				dy := jsRound(spots[a].Y) - jsRound(spots[b].Y)
				if jsrt.Hypot(dx, dy) > 90 {
					far = append(far, [2]int{a, b})
				}
			}
		}
		if len(far) == 0 {
			continue
		}
		chosen := far[rng.Int(0, len(far)-1)]
		reordered := []Point{spots[chosen[0]], spots[chosen[1]]}
		for i, s := range spots {
			if i != chosen[0] && i != chosen[1] {
				reordered = append(reordered, s)
			}
		}
		spots = reordered
		found = true
	}
	if !found {
		return nil, errors.New("puzzle: pair twins could not be placed")
	}

	hue := rng.Between(0, 360)
	for i := 0; i < 4; i++ {
		from := Point{X: rng.Between(0, pairWidth), Y: rng.Between(0, pairHeight)}
		to := Point{X: rng.Between(0, pairWidth), Y: rng.Between(0, pairHeight)}
		width := rng.Between(1.5, 3)
		drawLine(image, from, to, width, iconColor(rng, hue+140), 0.45)
	}
	// Draw the decoys first, the twins last (a twin is never hidden under another shape).
	for i := len(items) - 1; i >= 0; i-- {
		item := items[i]
		spot := spots[i]
		color := iconColor(rng, rng.Between(0, 360))
		drawIcon(image, icon{item.kind, color}, spot.X, spot.Y, item.radius, item.angle, item.mirror, rng.style)
	}
	snapToPalette(image, true, rng.style.DitherPhase)
	return &Generated{
		Type: wire.Pair, Image: encodeIndexedPng(image), Width: pairWidth, Height: pairHeight, Count: 2,
		Answer: Answer{
			Kind: Kind(wire.Pair),
			Targets: []wire.Point{
				{X: jsRound(spots[0].X), Y: jsRound(spots[0].Y)},
				{X: jsRound(spots[1].X), Y: jsRound(spots[1].Y)},
			},
			Tolerance: pairTolerance,
		},
	}, nil
}
