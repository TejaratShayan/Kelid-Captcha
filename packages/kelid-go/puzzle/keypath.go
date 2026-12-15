package puzzle

import (
	"math"

	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/puzzle/jsrt"
	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/wire"
)

// Keypath puzzle geometry.
const (
	keypathWidth     = 360
	keypathHeight    = 220
	keypathTolerance = 30
)

// cubicPoint is the point of a cubic Bezier curve at t. The powers are
// correctly rounded like JavaScript's ** operator.
func cubicPoint(p0, p1, p2, p3 Point, t float64) Point {
	u := 1 - t
	u3, u2, t3, t2 := jsrt.Cube(u), u*u, jsrt.Cube(t), t*t
	return Point{
		X: u3*p0.X + 3*u2*t*p1.X + 3*u*t2*p2.X + t3*p3.X,
		Y: u3*p0.Y + 3*u2*t*p1.Y + 3*u*t2*p2.Y + t3*p3.Y,
	}
}

// drawTube draws a curved path as an outlined tube.
func drawTube(r *Raster, p0, p1, p2, p3 Point, color Rgb) {
	const steps = 28
	pts := make([]Point, 0, steps+1)
	for i := 0; i <= steps; i++ {
		pts = append(pts, cubicPoint(p0, p1, p2, p3, float64(i)/steps))
	}
	outline := Rgb{22, 26, 36}
	for i := 1; i < len(pts); i++ {
		drawLine(r, pts[i-1], pts[i], 8.5, outline, 0.82)
	}
	for i := 1; i < len(pts); i++ {
		drawLine(r, pts[i-1], pts[i], 4.8, color, 0.96)
	}
}

// generateKeypath draws three distinct curved paths connecting three left
// starting nodes to three right lock targets. One left node holds the golden
// key (from); the user drags or taps from the key to the connected target (to).
func generateKeypath(rng *Rng, _ string) (*Generated, error) {
	const width, height = float64(keypathWidth), float64(keypathHeight)
	raster := NewRaster(keypathWidth, keypathHeight)
	paintBackground(raster, rng, allFamilies)
	// Subtle veil so the curved paths stand out over any scene family.
	for i := 0; i < len(raster.Data); i += 4 {
		raster.Data[i] = byteOf(float64(raster.Data[i])*0.72 + 24)
		raster.Data[i+1] = byteOf(float64(raster.Data[i+1])*0.72 + 28)
		raster.Data[i+2] = byteOf(float64(raster.Data[i+2])*0.72 + 36)
	}

	leftX := 44 + jsRound(rng.Between(-6, 6))
	rightX := width - 44 + jsRound(rng.Between(-6, 6))
	lanes := [3]float64{44, 110, 176}
	for i := range lanes {
		lanes[i] += jsRound(rng.Between(-12, 12))
	}
	perm := shuffle(rng, []int{0, 1, 2})
	keyLane := rng.Int(0, 2)
	targetLane := perm[keyLane]

	baseHue := rng.Between(0, 360)
	// All paths share one colour and are stacked in random order: neither a
	// colour match nor "the path on top at a crossing" gives the answer away.
	pathColor := iconColor(rng, baseHue)
	drawOrder := shuffle(rng, []int{0, 1, 2})

	for _, i := range drawOrder {
		start := Point{X: leftX, Y: lanes[i]}
		end := Point{X: rightX, Y: lanes[perm[i]]}
		mid1Y := rng.Between(30, height-30)
		mid2Y := rng.Between(30, height-30)
		c1 := Point{X: width * rng.Between(0.32, 0.44), Y: mid1Y}
		c2 := Point{X: width * rng.Between(0.56, 0.68), Y: mid2Y}
		drawTube(raster, start, c1, c2, end, pathColor)
	}

	// Left starting medallions (decoy dots and the golden key on keyLane).
	for i, y := range lanes {
		if i == keyLane {
			disc(raster, leftX, y, 22, Rgb{255, 220, 90}, 0.96)
			disc(raster, leftX, y, 18, Rgb{40, 32, 16}, 0.85)
			drawIcon(raster, icon{KindKey, Rgb{255, 206, 56}}, leftX, y, 15, -0.35, false, rng.style)
		} else {
			disc(raster, leftX, y, 14, white, 0.92)
			disc(raster, leftX, y, 9, darker(Rgb{120, 130, 150}, 0.35), 0.95)
		}
	}

	// Right target lock/shield medallions.
	for i, y := range lanes {
		disc(raster, rightX, y, 21, white, 0.95)
		disc(raster, rightX, y, 17, Rgb{30, 38, 56}, 0.92)
		color := iconColor(rng, math.Mod(baseHue+40+float64(i)*90, 360))
		drawIcon(raster, icon{KindShield, color}, rightX, y, 13, 0, false, rng.style)
	}

	raster.addGrain(rng.pixelNoise(), rng.Between(3, 6))
	snapToPalette(raster, true, rng.style.DitherPhase)

	return &Generated{
		Type: wire.Keypath, Image: encodeIndexedPng(raster), Width: keypathWidth, Height: keypathHeight, Count: 2,
		Answer: Answer{
			Kind: Kind(wire.Keypath),
			From: wire.Point{X: leftX, Y: lanes[keyLane]}, To: wire.Point{X: rightX, Y: lanes[targetLane]},
			FromTolerance: keypathTolerance, ToTolerance: keypathTolerance,
		},
	}, nil
}
