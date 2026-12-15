package puzzle

import (
	"math"

	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/wire"
)

// Odd puzzle geometry.
const (
	oddWidth     = 360
	oddHeight    = 220
	oddTolerance = 26
)

// generateOdd draws 7 to 10 colourful shapes scattered on a rich background;
// all share the same shape except one. The user taps the odd shape once.
func generateOdd(rng *Rng, _ string) (*Generated, error) {
	raster := NewRaster(oddWidth, oddHeight)
	paintBackground(raster, rng, allFamilies)

	glyphs := shuffle(rng, allowedGlyphs(rng.style, allIconKinds, 8))
	majorityKind, oddKind := glyphs[0], glyphs[1]

	count := rng.Int(7, 10)
	spots, err := scatter(rng, count, area{left: 34, right: oddWidth - 34, top: 34, bottom: oddHeight - 34}, 64)
	if err != nil {
		return nil, err
	}

	oddIdx := rng.Int(0, len(spots)-1)
	baseHue := rng.Between(0, 360)
	oddSpot := spots[oddIdx]

	for index, spot := range spots {
		kind := majorityKind
		if index == oddIdx {
			kind = oddKind
		}
		hue := math.Mod(baseHue+float64(index)*(360/float64(len(spots)))+rng.Between(-12, 12), 360)
		color := iconColor(rng, hue)
		radius := rng.Between(17, 21)
		angle := rng.Between(-0.45, 0.45)
		drawIcon(raster, icon{kind, color}, spot.X, spot.Y, radius, angle, false, rng.style)
	}

	raster.addGrain(rng.pixelNoise(), rng.Range(rng.style.Grain))
	snapToPalette(raster, true, rng.style.DitherPhase)

	return &Generated{
		Type: wire.Odd, Image: encodeIndexedPng(raster), Width: oddWidth, Height: oddHeight, Count: 1,
		Answer: Answer{
			Kind:      Kind(wire.Odd),
			Target:    wire.Point{X: jsRound(oddSpot.X), Y: jsRound(oddSpot.Y)},
			Tolerance: oddTolerance,
		},
	}, nil
}
