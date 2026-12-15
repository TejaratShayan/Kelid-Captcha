package puzzle

import (
	"math"

	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/wire"
)

// Ring puzzle geometry.
const (
	ringSize      = 216
	ringInnerSize = 124
	// ringTolerance is the accepted deviation in degrees; it stays above 7.5 like the rotate tolerance.
	ringTolerance = 8
)

// ringFamilies are the scene families the ring picture is painted with.
var ringFamilies = append(append([]SceneFamily(nil), structuredFamilies...),
	FamilyPersianTile, FamilyStainedGlass, FamilyWaves)

// generateRing draws one rich circular picture split into a fixed outer ring
// (image) and a pre-rotated inner disc (piece). The user rotates the inner
// disc until the image seams align.
func generateRing(rng *Rng, _ string) (*Generated, error) {
	size, innerSize := ringSize, ringInnerSize
	cx := float64(size) / 2
	cy := cx
	innerR := float64(innerSize)/2 - 2

	// Paint a continuous structured scene on a square canvas.
	base := NewRaster(size, size)
	paintBackground(base, rng, ringFamilies)
	// A diagonal landmark line across the seam so alignment is unmistakable.
	lineAngle := rng.Between(0, math.Pi)
	dx := jsCos(lineAngle) * float64(size) * 0.48
	dy := jsSin(lineAngle) * float64(size) * 0.48
	drawLine(base, Point{X: cx - dx, Y: cy - dy}, Point{X: cx + dx, Y: cy + dy}, 2.2, white, 0.32)

	// A random initial rotation well away from upright.
	shownAngle := rng.Int(42, 318)
	rad := (float64(shownAngle) * math.Pi) / 180
	cos := jsCos(-rad)
	sin := jsSin(-rad)

	// The inner disc, pre-rotated by shownAngle, in a transparent RGBA sprite.
	piece := NewRaster(innerSize, innerSize)
	half := float64(innerSize) / 2
	mask := fillPolygons([][]Point{circlePoints(half, half, innerR, 28)}, Frame{0, 0, innerSize, innerSize})
	for y := 0; y < innerSize; y++ {
		for x := 0; x < innerSize; x++ {
			alpha := mask.at(x, y)
			if alpha == 0 {
				continue
			}
			rx := float64(x) - half
			ry := float64(y) - half
			sx := cx + rx*cos - ry*sin
			sy := cy + rx*sin + ry*cos
			c := base.sample(sx, sy)
			at := (y*innerSize + x) * 4
			piece.Data[at] = byteOf(c[0])
			piece.Data[at+1] = byteOf(c[1])
			piece.Data[at+2] = byteOf(c[2])
			piece.Data[at+3] = byteOf(jsRound(alpha * 255))
		}
	}

	// Soft dark recessed socket in the centre of the outer ring.
	disc(base, cx, cy, innerR+1.5, Rgb{18, 22, 32}, 0.35)
	base.addGrain(rng.pixelNoise(), rng.Range(rng.style.Grain))
	snapToPalette(base, true, rng.style.DitherPhase)

	return &Generated{
		Type: wire.Ring, Image: encodeIndexedPng(base), Piece: encodeRgbaPng(piece),
		Width: size, Height: size, PieceWidth: innerSize, PieceHeight: innerSize,
		Answer: Answer{Kind: Kind(wire.Ring), ShownAngle: float64(shownAngle), Tolerance: ringTolerance},
	}, nil
}
