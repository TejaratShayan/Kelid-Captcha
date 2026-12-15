package puzzle

import (
	"math"

	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/wire"
)

// Shadow puzzle geometry.
const (
	shadowWidth  = 360
	shadowHeight = 250
	// shadowFromTolerance is the accepted distance of the grab point from the right object's centre.
	shadowFromTolerance = 19
	// shadowToTolerance is the accepted distance of the drop point from the shadow's centre (the shadow is larger).
	shadowToTolerance = 26
	// shadowCandidates: blind odds after perfect segmentation are 1 in 8.
	shadowCandidates = 8
	shadowRadius     = 31
	shadowObject     = 18
	shadowPanelEnd   = 104
)

// shadowCandidate is one object below the silhouette.
type shadowCandidate struct {
	kind   IconKind
	angle  float64
	mirror bool
	truth  bool
}

// generateShadow draws a dark silhouette in the top part and eight coloured
// objects below it. One object has exactly the silhouette's shape and pose;
// the others are the same glyph turned, its mirror image (when handed) and
// different glyphs. The answer is the object's centre (grab) and the
// silhouette's centre (drop).
func generateShadow(rng *Rng, _ string) (*Generated, error) {
	image := NewRaster(shadowWidth, shadowHeight)
	paintBackground(image, rng, allFamilies)

	kind := pick(rng, allowedGlyphs(rng.style, orientedKinds, 8))
	handed := isHanded(kind)
	pose := rng.Between(-0.35, 0.35)
	candidates := []shadowCandidate{{kind, pose, false, true}}
	turns := shuffle(rng, []float64{math.Pi / 2, math.Pi, -math.Pi / 2})
	keep := 3
	if handed {
		keep = 2
	}
	for _, turn := range turns[:keep] {
		candidates = append(candidates, shadowCandidate{kind, pose + turn, false, false})
	}
	if handed {
		candidates = append(candidates, shadowCandidate{kind, pose, true, false})
	}
	var rest []IconKind
	for _, k := range allowedGlyphs(rng.style, orientedKinds, 8) {
		if k != kind {
			rest = append(rest, k)
		}
	}
	others := shuffle(rng, rest)
	if n := shadowCandidates - len(candidates); len(others) > n {
		others = others[:n]
	}
	for _, other := range others {
		candidates = append(candidates, shadowCandidate{other, rng.Between(-0.35, 0.35), false, false})
	}
	order := shuffle(rng, candidates)

	// The silhouette panel: a calm lighter area with the dark shape in it.
	const panelBottom = shadowPanelEnd
	panel := hsl(rng.Between(0, 360), 0.2, 0.9)
	polygon(image, quad(pt(10, 10), pt(shadowWidth-10, 10), pt(shadowWidth-10, panelBottom), pt(10, panelBottom)), panel, 0.8)
	shadowX := rng.Between(90, shadowWidth-90)
	shadowY := rng.Between(48, panelBottom-34)
	frame := Frame{
		X0:     int(math.Floor(shadowX - shadowRadius - 4)),
		Y0:     int(math.Floor(shadowY - shadowRadius - 4)),
		Width:  int(math.Ceil(shadowRadius*2 + 8)),
		Height: int(math.Ceil(shadowRadius*2 + 8)),
	}
	silhouette := iconMask(kind, shadowX, shadowY, shadowRadius, pose, frame, false)
	image.paint(silhouette.blurred(2).shifted(2, 3), Rgb{0, 0, 0}, nil, 0.25)
	image.paint(silhouette, Rgb{34, 38, 56}, nil, 0.94)

	// Objects in two rows of four, jittered; lines behind them break up clean segmentation.
	for i := 0; i < 4; i++ {
		from := Point{X: rng.Between(0, shadowWidth), Y: rng.Between(panelBottom, shadowHeight)}
		to := Point{X: rng.Between(0, shadowWidth), Y: rng.Between(panelBottom, shadowHeight)}
		width := rng.Between(1.5, 3)
		drawLine(image, from, to, width, hsl(rng.Between(0, 360), 0.6, 0.5), 0.45)
	}
	var from Point
	for index, c := range order {
		column := index % 4
		row := index / 4
		x := 48 + float64(column)*88 + rng.Between(-14, 14)
		y := panelBottom + 40 + float64(row)*62 + rng.Between(-6, 6)
		color := iconColor(rng, rng.Between(0, 360))
		radius := shadowObject + rng.Between(-1, 1)
		drawIcon(image, icon{c.kind, color}, x, y, radius, c.angle, c.mirror, rng.style)
		if c.truth {
			from = Point{X: jsRound(x), Y: jsRound(y)}
		}
	}
	snapToPalette(image, true, rng.style.DitherPhase)
	return &Generated{
		Type: wire.Shadow, Image: encodeIndexedPng(image), Width: shadowWidth, Height: shadowHeight, Count: 2,
		Answer: Answer{
			Kind: Kind(wire.Shadow), From: from, To: Point{X: jsRound(shadowX), Y: jsRound(shadowY)},
			FromTolerance: shadowFromTolerance, ToTolerance: shadowToTolerance,
		},
	}, nil
}
