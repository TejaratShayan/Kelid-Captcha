package puzzle

import (
	"math"

	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/puzzle/jsrt"
	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/wire"
)

// Scale puzzle geometry.
const (
	scaleWidth      = 360
	scaleHeight     = 220
	scalePieceSize  = 128
	scaleBaseRadius = 40
	// scaleTolerance is the accepted distance in scale (2.4 px of radius).
	scaleTolerance = 0.06
)

// generateScale draws a bold dark target silhouette at the centre of the
// scene at targetScale * base radius, and returns a transparent coloured piece
// sprite drawn at the base radius. The user scales the piece until it fits.
func generateScale(rng *Rng, _ string) (*Generated, error) {
	// The slider range and the band around the starting scale; kept in
	// variables so the sums round per operation as in JavaScript.
	var (
		targetMin = 0.5
		targetMax = 1.55
		startBand = 0.15
		one       = 1.0
	)
	cx := float64(scaleWidth) / 2
	cy := float64(scaleHeight) / 2

	raster := NewRaster(scaleWidth, scaleHeight)
	paintBackground(raster, rng, allFamilies)

	kind := pick(rng, allowedGlyphs(rng.style, allIconKinds, 8))
	angle := rng.Between(-0.25, 0.25)
	// Uniform over the whole slider range outside the band around the start.
	below := one - startBand - targetMin
	above := targetMax - (one + startBand)
	r := rng.Between(0, below+above)
	var targetScale float64
	if r < below {
		targetScale = targetMin + r
	} else {
		targetScale = one + startBand + (r - below)
	}
	targetRadius := scaleBaseRadius * targetScale

	frame := Frame{
		X0:     int(math.Floor(cx - targetRadius - 6)),
		Y0:     int(math.Floor(cy - targetRadius - 6)),
		Width:  int(math.Ceil(targetRadius*2 + 12)),
		Height: int(math.Ceil(targetRadius*2 + 12)),
	}
	targetMask := iconMask(kind, cx, cy, targetRadius, angle, frame, false)
	rim := targetMask.blurred(2).combine(targetMask, func(blur, base float64) float64 {
		return math.Min(1, blur*3) * (1 - base)
	})
	raster.paint(rim, white, nil, 0.92)
	raster.paint(targetMask, Rgb{14, 18, 28}, nil, 0.78)

	raster.addGrain(rng.pixelNoise(), rng.Range(rng.style.Grain))
	snapToPalette(raster, true, rng.style.DitherPhase)

	// The coloured resizable piece sprite at the base radius on a transparent canvas.
	piece := NewRaster(scalePieceSize, scalePieceSize)
	color := iconColor(rng, rng.Between(0, 360))
	drawIcon(piece, icon{kind, color}, scalePieceSize/2, scalePieceSize/2, scaleBaseRadius, angle, false, rng.style)

	return &Generated{
		Type: wire.Scale, Image: encodeIndexedPng(raster), Piece: encodeRgbaPng(piece),
		Width: scaleWidth, Height: scaleHeight, PieceWidth: scalePieceSize, PieceHeight: scalePieceSize,
		Answer: Answer{Kind: Kind(wire.Scale), TargetScale: jsrt.ToFixed3(targetScale), Tolerance: scaleTolerance},
	}, nil
}
