package puzzle

import (
	"math"

	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/wire"
)

const (
	rotateSize = 192
	// rotateTolerance is the accepted deviation from upright, in degrees. A
	// blind guess lands in the window with odds of 2 x tolerance / 360. It
	// cannot shrink below 7.5: the 15-degree buttons of the widget would then
	// miss an answer that falls between two steps.
	rotateTolerance = 8
	// rotateSource: the unrotated scene is larger than the picture so its
	// corners stay filled at any angle.
	rotateSource = 280
)

// countryPalette: palettes where the sky is NOT always the brighter half
// (night over snow), so "light on top" does not give the orientation away;
// the upright trees and houses do.
type countryPalette struct {
	sky, ground, hills [2]Rgb
	foliage            Rgb
	stars              bool
}

func randomCountryPalette(rng *Rng) countryPalette {
	hue := rng.Between(0, 360)
	switch rng.Int(0, 3) {
	case 0:
		return countryPalette{
			sky:     [2]Rgb{hsl(205, 0.7, 0.62), hsl(200, 0.6, 0.86)},
			ground:  [2]Rgb{hsl(110+rng.Between(-20, 20), 0.45, 0.34), hsl(95, 0.5, 0.26)},
			hills:   [2]Rgb{hsl(130, 0.35, 0.42), hsl(150, 0.3, 0.32)},
			foliage: hsl(140, 0.55, 0.2),
		}
	case 1:
		return countryPalette{
			sky:     [2]Rgb{hsl(250+rng.Between(-20, 20), 0.5, 0.28), hsl(20, 0.85, 0.62)},
			ground:  [2]Rgb{hsl(30, 0.35, 0.22), hsl(20, 0.3, 0.16)},
			hills:   [2]Rgb{hsl(270, 0.3, 0.26), hsl(260, 0.3, 0.2)},
			foliage: hsl(280, 0.3, 0.1),
		}
	case 2:
		return countryPalette{
			sky:     [2]Rgb{hsl(225, 0.6, 0.12), hsl(215, 0.5, 0.26)},
			ground:  [2]Rgb{hsl(200, 0.2, 0.92), hsl(210, 0.25, 0.8)},
			hills:   [2]Rgb{hsl(210, 0.2, 0.74), hsl(215, 0.25, 0.64)},
			foliage: hsl(215, 0.4, 0.22),
			stars:   true,
		}
	}
	return countryPalette{
		sky:     [2]Rgb{hsl(hue, 0.45, 0.8), hsl(hue+25, 0.5, 0.9)},
		ground:  [2]Rgb{hsl(hue+160, 0.4, 0.4), hsl(hue+170, 0.45, 0.3)},
		hills:   [2]Rgb{hsl(hue+120, 0.35, 0.5), hsl(hue+140, 0.35, 0.4)},
		foliage: hsl(hue+150, 0.5, 0.18),
	}
}

// boxPoly is an axis-aligned box as a polygon (anti-aliased, unlike rect).
func boxPoly(scene *Raster, left, top, right, bottom float64, color Rgb) {
	polygon(scene, quad(pt(left, top), pt(right, top), pt(right, bottom), pt(left, bottom)), color, 1)
}

func paintTree(scene *Raster, x, base, height float64, p *countryPalette) {
	width := height * 0.4
	trunk := height * 0.2
	boxPoly(scene, x-2.5, base-trunk, x+2.5, base, Rgb{70, 45, 30})
	for tier := 0; tier < 3; tier++ {
		bottom := base - trunk - float64(tier)*height*0.22
		top := bottom - height*0.45
		half := width * (1 - float64(tier)*0.22)
		polygon(scene, tri(pt(x-half, bottom), pt(x+half, bottom), pt(x, top)), mix(p.foliage, white, float64(tier)*0.08), 1)
	}
}

func paintHouse(scene *Raster, x, base, size float64, rng *Rng) {
	wall := hsl(rng.Between(0, 60), 0.5, rng.Between(0.55, 0.8))
	roof := hsl(rng.Between(0, 25), 0.6, 0.35)
	boxPoly(scene, x-size/2, base-size*0.7, x+size/2, base, wall)
	polygon(scene, tri(pt(x-size*0.62, base-size*0.7), pt(x+size*0.62, base-size*0.7), pt(x, base-size*1.2)), roof, 1)
	boxPoly(scene, x-size*0.1, base-size*0.35, x+size*0.1, base, Rgb{60, 40, 30})
}

// paintRotateScene is the upright scene: sky above, hills, ground below,
// trees and houses standing on it. Half of the puzzles show the countryside;
// the rest one of the other upright scenes.
func paintRotateScene(rng *Rng) *Raster {
	if rng.Chance(0.5) {
		other := NewRaster(rotateSource, rotateSource)
		pick(rng, uprightScenes)(other, rng)
		return other
	}
	return paintCountryside(rng)
}

func paintCountryside(rng *Rng) *Raster {
	const source = float64(rotateSource)
	p := randomCountryPalette(rng)
	scene := NewRaster(rotateSource, rotateSource)
	horizon := source * rng.Between(0.5, 0.6)
	scene.linearGradient(p.sky[0], p.sky[1], math.Pi/2)
	if p.stars {
		n := rng.pixelNoise()
		for i := 0; i < 60; i++ {
			sx := n.next() * source
			sy := n.next() * horizon
			polygon(scene, circlePoints(sx, sy, 0.6+n.next()*0.9, 8), Rgb{255, 255, 230}, 0.9)
		}
	}
	// Sun or moon in the upper half.
	cx := rng.Between(60, source-60)
	cy := rng.Between(30, horizon*0.55)
	rad := rng.Between(12, 22)
	sun := Rgb{255, 235, 160}
	if p.stars {
		sun = Rgb{240, 240, 225}
	}
	polygon(scene, circlePoints(cx, cy, rad, 28), sun, 0.95)
	for layer := 0; layer < 2; layer++ {
		amplitude := rng.Between(10, 26)
		frequency := rng.Between(0.012, 0.03)
		phase := rng.Between(0, math.Pi*2)
		var points []Point
		for x := 0.0; x <= source; x += 6 {
			points = append(points, Point{X: x, Y: horizon - 8 - float64(layer)*12 + amplitude*jsSin(x*frequency+phase)})
		}
		points = append(points, pt(source, source), pt(0, source))
		polygon(scene, points, p.hills[layer], 1)
	}
	for y := int(math.Ceil(horizon)); y < rotateSource; y++ {
		c := mix(p.ground[0], p.ground[1], (float64(y)-horizon)/(source-horizon))
		cr, cg, cb := byteOf(c[0]), byteOf(c[1]), byteOf(c[2])
		for x := 0; x < rotateSource; x++ {
			a := (y*rotateSource + x) * 4
			scene.Data[a], scene.Data[a+1], scene.Data[a+2] = cr, cg, cb
		}
	}
	things := rng.Int(3, 5)
	for i := 0; i < things; i++ {
		x := rng.Between(source*0.22, source*0.78)
		base := rng.Between(horizon+18, horizon+70)
		if rng.Chance(0.3) {
			paintHouse(scene, x, base, rng.Between(26, 38), rng)
		} else {
			paintTree(scene, x, base, rng.Between(34, 60), &p)
		}
	}
	scene.addClouds(rng, 12, 16)
	return scene
}

// generateRotate draws a small landscape (sky, hills, ground, trees, houses)
// shown turned by a random angle; the user turns it back upright. The scene
// is drawn larger and turned by sampling, so no corner or edge tells the
// angle; the client clips the square to a circle.
func generateRotate(rng *Rng, _ string) (*Generated, error) {
	scene := paintRotateScene(rng)
	// Never close to upright: at least 42 deg away so the puzzle is never
	// "already solved" and even 15-degree button/keyboard steps need at least
	// 3 inputs (matching minKeySamples).
	shown := rng.Int(42, 318)
	radians := (float64(shown) * math.Pi) / 180
	cos, sin := jsCos(radians), jsSin(radians)
	image := NewRaster(rotateSize, rotateSize)
	centre := float64(rotateSize) / 2
	source := float64(rotateSource) / 2
	for y := 0; y < rotateSize; y++ {
		for x := 0; x < rotateSize; x++ {
			dx := float64(x) + 0.5 - centre
			dy := float64(y) + 0.5 - centre
			// Inverse of the clockwise (screen) rotation by `shown`.
			sx := source + dx*cos + dy*sin
			sy := source - dx*sin + dy*cos
			x0 := int(math.Min(rotateSource-2, math.Max(0, math.Floor(sx))))
			y0 := int(math.Min(rotateSource-2, math.Max(0, math.Floor(sy))))
			tx := math.Min(1, math.Max(0, sx-float64(x0)))
			ty := math.Min(1, math.Max(0, sy-float64(y0)))
			a := (y0*rotateSource + x0) * 4
			b := a + 4
			c := a + rotateSource*4
			d := c + 4
			o := (y*rotateSize + x) * 4
			for k := 0; k < 3; k++ {
				image.Data[o+k] = byteOf(float64(scene.Data[a+k])*(1-tx)*(1-ty) +
					float64(scene.Data[b+k])*tx*(1-ty) +
					float64(scene.Data[c+k])*(1-tx)*ty +
					float64(scene.Data[d+k])*tx*ty)
			}
			image.Data[o+3] = 255
		}
	}
	image.addGrain(rng.pixelNoise(), rng.Range(rng.style.Grain)*0.75)
	snapToPalette(image, true, rng.style.DitherPhase)
	return &Generated{
		Type: wire.Rotate, Image: encodeIndexedPng(image), Width: rotateSize, Height: rotateSize,
		Answer: Answer{Kind: Kind(wire.Rotate), ShownAngle: float64(shown), Tolerance: rotateTolerance},
	}, nil
}
