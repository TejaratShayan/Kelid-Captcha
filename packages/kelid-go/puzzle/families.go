package puzzle

import (
	"math"

	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/puzzle/jsrt"
)

// SceneFamily is a procedural background picture family.
type SceneFamily int

// The scene families, in reference order (part of the seeded behaviour).
const (
	FamilyBlobs SceneFamily = iota
	FamilyMosaic
	FamilyWaves
	FamilyLandscape
	FamilySkyline
	FamilyGeometric
	FamilyBokeh
	FamilyWater
	FamilyStarfield
	FamilyOrganic
	FamilyTextile
	FamilyMountains
	FamilyStainedGlass
	FamilyAurora
	FamilyArchipelago
	FamilyCanyon
	FamilyPersianTile
	FamilyLanterns
	// NumSceneFamilies is the number of scene families.
	NumSceneFamilies = iota
)

var familyNames = [NumSceneFamilies]string{
	"blobs", "mosaic", "waves", "landscape", "skyline", "geometric", "bokeh", "water", "starfield",
	"organic", "textile", "mountains", "stainedGlass", "aurora", "archipelago", "canyon",
	"persianTile", "lanterns",
}

// String is the reference name of the family.
func (f SceneFamily) String() string {
	if f < 0 || int(f) >= NumSceneFamilies {
		return "unknown"
	}
	return familyNames[f]
}

var allFamilies = func() []SceneFamily {
	out := make([]SceneFamily, NumSceneFamilies)
	for i := range out {
		out[i] = SceneFamily(i)
	}
	return out
}()

// structuredFamilies continue across a tile edge (horizons, buildings,
// waterlines): used by the swap puzzle, where a person must see that a tile
// does not belong.
var structuredFamilies = []SceneFamily{
	FamilyLandscape, FamilySkyline, FamilyWater, FamilyMountains, FamilyAurora, FamilyArchipelago, FamilyCanyon,
}

// Painter paints one picture style over the whole raster, using the given
// harmonious palette. Custom painters can be added to a Generator.
type Painter func(r *Raster, rng *Rng, palette []Rgb)

var painters = [NumSceneFamilies]Painter{
	FamilyBlobs: paintBlobs, FamilyMosaic: paintMosaic, FamilyWaves: paintWaves,
	FamilyLandscape: paintLandscape, FamilySkyline: paintSkyline, FamilyGeometric: paintGeometric,
	FamilyBokeh: paintBokeh, FamilyWater: paintWater, FamilyStarfield: paintStarfield,
	FamilyOrganic: paintOrganic, FamilyTextile: paintTextile, FamilyMountains: paintMountains,
	FamilyStainedGlass: paintStainedGlass, FamilyAurora: paintAurora,
	FamilyArchipelago: paintArchipelago, FamilyCanyon: paintCanyon,
	FamilyPersianTile: paintPersianTile, FamilyLanterns: paintLanterns,
}

func jsPow(x, y float64) float64 { return jsrt.Pow(x, y) }
func byteOf(v float64) uint8     { return jsrt.Byte(v) }

// wobble is a closed wobbly outline: a circle whose radius is modulated by two
// random harmonics.
func wobble(rng *Rng, cx, cy, radius float64, points int) []Point {
	a := rng.Between(0.12, 0.28)
	b := rng.Between(0.05, 0.14)
	pa := rng.Between(0, math.Pi*2)
	pb := rng.Between(0, math.Pi*2)
	ka := float64(rng.Int(2, 4))
	kb := float64(rng.Int(4, 7))
	out := make([]Point, points)
	for i := range out {
		t := (float64(i) / float64(points)) * math.Pi * 2
		r := radius * (1 + a*jsSin(ka*t+pa) + b*jsSin(kb*t+pb))
		out[i] = Point{X: cx + jsCos(t)*r, Y: cy + jsSin(t)*r}
	}
	return out
}

// ridge is a sine-sum polyline closed down to the bottom edge.
func ridge(r *Raster, rng *Rng, base, amplitude float64, color Rgb, jag float64) {
	f1 := rng.Between(0.01, 0.025)
	f2 := rng.Between(0.03, 0.06)
	p1 := rng.Between(0, math.Pi*2)
	p2 := rng.Between(0, math.Pi*2)
	var points []Point
	for x := 0.0; x <= float64(r.Width)+6; x += 6 {
		y := base + amplitude*jsSin(x*f1+p1) + amplitude*0.35*jsSin(x*f2+p2)
		if jag > 0 {
			y += rng.Between(-jag, jag)
		}
		points = append(points, Point{X: x, Y: y})
	}
	points = append(points, Point{X: float64(r.Width) + 6, Y: float64(r.Height)}, Point{X: 0, Y: float64(r.Height)})
	polygon(r, points, color, 1)
}

// cloudPuffs is a cluster of white puffs. The puff count is re-drawn on every
// pass, as in the reference.
func cloudPuffs(r *Raster, rng *Rng, x, y, size, opacity float64) {
	for puff := 0; puff < rng.Int(4, 6); puff++ {
		dx := x + rng.Between(-1, 1)*size
		dy := y + rng.Between(-0.25, 0.25)*size
		disc(r, dx, dy, size*rng.Between(0.35, 0.6), white, opacity)
	}
}

func tri(a, b, c Point) []Point { return []Point{a, b, c} }

func pt(x, y float64) Point { return Point{X: x, Y: y} }

// paintBlobs: large soft discs over a gradient.
func paintBlobs(r *Raster, rng *Rng, palette []Rgb) {
	c1, c2 := pick(rng, palette), pick(rng, palette)
	r.linearGradient(c1, c2, rng.Between(0, math.Pi*2))
	count := rng.Int(10, 16)
	h := float64(r.Height)
	for i := 0; i < count; i++ {
		radius := rng.Between(h*0.12, h*0.5)
		x := rng.Between(0, float64(r.Width))
		y := rng.Between(0, h)
		col := pick(rng, palette)
		disc(r, x, y, radius, col, rng.Between(0.25, 0.7))
	}
}

// paintMosaic: Voronoi mosaic: every pixel takes the colour of its nearest
// seed, shaded by distance.
func paintMosaic(r *Raster, rng *Rng, palette []Rgb) {
	type seed struct {
		x, y  float64
		color Rgb
	}
	seeds := make([]seed, rng.Int(22, 36))
	for i := range seeds {
		x := rng.Between(0, float64(r.Width))
		y := rng.Between(0, float64(r.Height))
		seeds[i] = seed{x, y, pick(rng, palette)}
	}
	// The nearest seed is searched per 2x2 block (the grain and dithering hide the coarser edges).
	const stride = 2
	for y := 0; y < r.Height; y += stride {
		for x := 0; x < r.Width; x += stride {
			best, bestDistance := 0, math.Inf(1)
			for i, s := range seeds {
				ddx, ddy := s.x-float64(x), s.y-float64(y)
				if d := ddx*ddx + ddy*ddy; d < bestDistance {
					bestDistance, best = d, i
				}
			}
			color := seeds[best].color
			shade := 1 - math.Min(0.28, math.Sqrt(bestDistance)/260)
			cr, cg, cb := byteOf(color[0]*shade), byteOf(color[1]*shade), byteOf(color[2]*shade)
			for dy := 0; dy < stride && y+dy < r.Height; dy++ {
				for dx := 0; dx < stride && x+dx < r.Width; dx++ {
					at := ((y+dy)*r.Width + x + dx) * 4
					r.Data[at], r.Data[at+1], r.Data[at+2], r.Data[at+3] = cr, cg, cb, 255
				}
			}
		}
	}
}

// paintWaves: sinusoidal colour bands.
func paintWaves(r *Raster, rng *Rng, palette []Rgb) {
	c1, c2 := pick(rng, palette), pick(rng, palette)
	r.linearGradient(c1, c2, math.Pi/2)
	bands := rng.Int(5, 8)
	w, h := float64(r.Width), float64(r.Height)
	for band := 0; band < bands; band++ {
		base := (float64(band)/float64(bands))*h + rng.Between(-10, 10)
		amplitude := rng.Between(6, 22)
		frequency := rng.Between(0.015, 0.05)
		phase := rng.Between(0, math.Pi*2)
		var points []Point
		for x := 0.0; x <= w; x += 8 {
			points = append(points, Point{X: x, Y: base + amplitude*jsSin(x*frequency+phase)})
		}
		points = append(points, Point{X: w, Y: h}, Point{X: 0, Y: h})
		col := pick(rng, palette)
		polygon(r, points, col, rng.Between(0.4, 0.8))
	}
}

// paintLandscape: sky, sun or moon with a glow, clouds, layered hills and a
// few pines.
func paintLandscape(r *Raster, rng *Rng, palette []Rgb) {
	width, height := float64(r.Width), float64(r.Height)
	night := rng.Chance(0.3)
	p0, p1, p2, p3 := palette[0], palette[1], palette[2], palette[3]
	var top, bottom Rgb
	if night {
		top, bottom = darker(p0, 0.75), darker(p1, 0.35)
	} else {
		top, bottom = lighter(p0, 0.2), lighter(p1, 0.55)
	}
	fillRows(r, 0, height*0.75, func(t float64) Rgb { return mix(top, bottom, t) })
	fillRows(r, height*0.75, height, func(float64) Rgb { return darker(p2, 0.3) })
	sunX := rng.Between(width*0.15, width*0.85)
	sunY := rng.Between(height*0.15, height*0.4)
	sun := Rgb{255, 236, 170}
	if night {
		sun = Rgb{236, 236, 220}
	}
	disc(r, sunX, sunY, rng.Between(40, 56), sun, 0.14)
	disc(r, sunX, sunY, rng.Between(26, 34), sun, 0.28)
	disc(r, sunX, sunY, rng.Between(12, 19), sun, 0.95)
	if night {
		n := rng.pixelNoise()
		for star := 0; star < 50; star++ {
			x := n.next() * width
			y := n.next() * height * 0.55
			disc(r, x, y, 0.5+n.next(), Rgb{255, 255, 235}, 0.9)
		}
	} else {
		for i := 0; i < rng.Int(2, 4); i++ {
			cx := rng.Between(20, width-20)
			cy := rng.Between(10, height*0.35)
			cloudPuffs(r, rng, cx, cy, rng.Between(14, 26), 0.55)
		}
	}
	layers := rng.Int(3, 4)
	colors := [4]Rgb{p2, p3, p1, p0}
	for layer := 0; layer < layers; layer++ {
		base := height * (0.5 + (float64(layer)/float64(layers))*0.38)
		color := darker(mix(colors[layer], bottom, float64(layers-layer-1)*0.18), float64(layer)*0.1)
		amp := rng.Between(8, 20)
		ridge(r, rng, base, amp, color, 0)
	}
	// Pines on the front hill.
	for i := 0; i < rng.Int(6, 11); i++ {
		x := rng.Between(6, width-6)
		base := rng.Between(height*0.82, height-4)
		size := rng.Between(10, 20)
		tree := darker(p3, rng.Between(0.45, 0.65))
		for tier := 0; tier < 3; tier++ {
			y := base - float64(tier)*size*0.35
			k := 0.5 - float64(tier)*0.12
			polygon(r, tri(pt(x-size*k, y), pt(x+size*k, y), pt(x, y-size*0.7)), tree, 1)
		}
	}
}

// paintSkyline: a city skyline at dusk or night: two rows of buildings, lit
// windows, antennas.
func paintSkyline(r *Raster, rng *Rng, palette []Rgb) {
	width, height := float64(r.Width), float64(r.Height)
	p0, p1, p2 := palette[0], palette[1], palette[2]
	night := rng.Chance(0.55)
	var top, bottom Rgb
	if night {
		top, bottom = darker(p0, 0.7), darker(p1, 0.2)
	} else {
		top, bottom = lighter(p0, 0.1), lighter(p1, 0.5)
	}
	fillRows(r, 0, height, func(t float64) Rgb { return mix(top, bottom, t) })
	if night {
		n := rng.pixelNoise()
		for star := 0; star < 40; star++ {
			x := n.next() * width
			y := n.next() * height * 0.4
			disc(r, x, y, 0.5+n.next()*0.6, white, 0.8)
		}
	}
	mx := rng.Between(40, width-40)
	my := rng.Between(20, height*0.3)
	disc(r, mx, my, rng.Between(12, 20), Rgb{250, 240, 200}, 0.9)
	darkAmount := 0.55
	if night {
		darkAmount = 0.75
	}
	type row struct {
		color     Rgb
		windows   bool
		low, high float64
	}
	rows := []row{
		{mix(bottom, p2, 0.35), false, 0.32, 0.62},
		{darker(p2, darkAmount), true, 0.2, 0.52},
	}
	for _, rw := range rows {
		x := rng.Between(-10, 4)
		for x < width {
			w := rng.Between(22, 46)
			h := rng.Between(rw.low, rw.high) * height
			rect(r, x, height-h, w, h+2, rw.color, 1)
			if rng.Chance(0.35) {
				polygon(r, tri(pt(x+w*0.45, height-h), pt(x+w*0.55, height-h), pt(x+w*0.5, height-h-rng.Between(8, 18))), rw.color, 1)
			}
			if rw.windows {
				lit := lighter(p0, 0.6)
				chance, op := 0.7, 0.55
				if night {
					lit = Rgb{255, 214, 120}
					chance, op = 0.5, 0.95
				}
				for wy := height - h + 6; wy < height-6; wy += 9 {
					for wx := x + 4; wx < x+w-6; wx += 8 {
						if rng.Chance(chance) {
							rect(r, wx, wy, 4, 5, lit, op)
						}
					}
				}
			}
			x += w + rng.Between(0, 4)
		}
	}
}

// paintGeometric: abstract geometric mosaic: a grid of cells with halves,
// quarter discs, diamonds and dots.
func paintGeometric(r *Raster, rng *Rng, palette []Rgb) {
	cell := pick(rng, []float64{30, 36, 40, 45})
	background := pick(rng, palette)
	r.Fill(background)
	for cy := 0; float64(cy)*cell < float64(r.Height); cy++ {
		for cx := 0; float64(cx)*cell < float64(r.Width); cx++ {
			x, y := float64(cx)*cell, float64(cy)*cell
			a := pick(rng, palette)
			b := pick(rng, palette)
			flip := rng.Int(0, 3)
			kind := rng.Int(0, 5)
			corner := [4]Point{pt(x, y), pt(x+cell, y), pt(x+cell, y+cell), pt(x, y+cell)}
			switch kind {
			case 0:
				polygon(r, tri(corner[0], corner[1], corner[2]), a, 1)
				polygon(r, tri(corner[0], corner[2], corner[3]), b, 1)
			case 1:
				mid := corner[flip]
				arc := []Point{mid}
				for step := 0; step <= 10; step++ {
					angle := (float64(flip)*math.Pi)/2 + (float64(step)/10)*(math.Pi/2)
					arc = append(arc, Point{X: mid.X + jsCos(angle)*cell, Y: mid.Y + jsSin(angle)*cell})
				}
				polygon(r, arc, a, 1)
			case 2:
				polygon(r, []Point{pt(x+cell/2, y), pt(x+cell, y+cell/2), pt(x+cell/2, y+cell), pt(x, y+cell/2)}, a, 1)
			case 3:
				disc(r, x+cell/2, y+cell/2, cell*0.38, a, 1)
				disc(r, x+cell/2, y+cell/2, cell*0.18, b, 1)
			case 4:
				rect(r, x, y, cell, cell/2, a, 1)
			}
		}
	}
}

// paintBokeh: out-of-focus lights: translucent discs of many sizes over a dark
// gradient.
func paintBokeh(r *Raster, rng *Rng, palette []Rgb) {
	width, height := float64(r.Width), float64(r.Height)
	c1 := darker(pick(rng, palette), 0.62)
	c2 := darker(pick(rng, palette), 0.35)
	r.linearGradient(c1, c2, rng.Between(0, math.Pi*2))
	for i := 0; i < rng.Int(28, 42); i++ {
		radius := rng.Between(7, 34)
		color := lighter(pick(rng, palette), rng.Between(0.1, 0.5))
		x := rng.Between(0, width)
		y := rng.Between(0, height)
		disc(r, x, y, radius, color, rng.Between(0.14, 0.38))
		// A brighter rim: the same disc again, slightly smaller, then the core left dimmer.
		if radius > 14 {
			disc(r, x, y, radius*0.82, darker(color, 0.25), 0.16)
		}
	}
}

// paintWater: sky over the sea: horizon, sun glitter, wave lines and
// sometimes a sailboat.
func paintWater(r *Raster, rng *Rng, palette []Rgb) {
	width, height := float64(r.Width), float64(r.Height)
	p0, p1, p2 := palette[0], palette[1], palette[2]
	horizon := height * rng.Between(0.36, 0.5)
	fillRows(r, 0, horizon, func(t float64) Rgb { return mix(lighter(p0, 0.25), lighter(p1, 0.65), t) })
	fillRows(r, horizon, height, func(t float64) Rgb { return mix(darker(p2, 0.1), darker(p2, 0.55), t) })
	sunX := rng.Between(width*0.2, width*0.8)
	sunY := horizon - rng.Between(6, 24)
	disc(r, sunX, sunY, rng.Between(14, 24), Rgb{255, 240, 190}, 0.95)
	for line := 0; line < 18; line++ {
		y := horizon + 4 + jsPow(float64(line)/18, 1.5)*(height-horizon)
		amp := 1 + (y-horizon)*0.04
		freq := rng.Between(0.04, 0.09)
		phase := rng.Between(0, 6.28)
		var previous *Point
		for x := 0.0; x <= width; x += 6 {
			p := Point{X: x, Y: y + amp*jsSin(x*freq+phase)}
			if previous != nil {
				drawLine(r, *previous, p, 1.2, white, rng.Between(0.12, 0.3))
			}
			previous = &p
		}
	}
	for spark := 0; spark < 24; spark++ {
		y := horizon + rng.Between(3, height-horizon)
		x := sunX + rng.Between(-1, 1)*(12+(y-horizon)*0.5)
		drawLine(r, pt(x, y), pt(x+rng.Between(5, 14), y), 1.4, Rgb{255, 244, 200}, 0.6)
	}
	if rng.Chance(0.6) {
		x := rng.Between(50, width-50)
		y := horizon + rng.Between(8, 30)
		polygon(r, []Point{pt(x-16, y), pt(x+16, y), pt(x+10, y+7), pt(x-11, y+7)}, Rgb{60, 40, 34}, 1)
		polygon(r, tri(pt(x-1, y-1), pt(x-1, y-26), pt(x+14, y-1)), Rgb{245, 245, 240}, 1)
		polygon(r, tri(pt(x-4, y-3), pt(x-4, y-20), pt(x-14, y-3)), Rgb{230, 230, 224}, 1)
	}
}

// paintStarfield: deep space: nebula blobs, many stars of different
// brightness and a ringed planet.
func paintStarfield(r *Raster, rng *Rng, palette []Rgb) {
	width, height := float64(r.Width), float64(r.Height)
	c1 := darker(pick(rng, palette), 0.85)
	c2 := darker(pick(rng, palette), 0.7)
	r.linearGradient(c1, c2, rng.Between(0, 6.28))
	for i := 0; i < rng.Int(3, 6); i++ {
		cx := rng.Between(0, width)
		cy := rng.Between(0, height)
		rad := rng.Between(40, 90)
		shape := wobble(rng, cx, cy, rad, 44)
		col := lighter(pick(rng, palette), 0.1)
		polygon(r, shape, col, rng.Between(0.1, 0.25))
	}
	n := rng.pixelNoise()
	for star := 0; star < rng.Int(110, 170); star++ {
		x := n.next() * width
		y := n.next() * height
		level := 120 + n.next()*135
		rect(r, x, y, 1.4, 1.4, Rgb{level, level, math.Min(255, level+20)}, 0.9)
	}
	for star := 0; star < 9; star++ {
		x := n.next() * width
		y := n.next() * height
		size := 2 + n.next()*3
		drawLine(r, pt(x-size, y), pt(x+size, y), 1, Rgb{255, 255, 235}, 0.8)
		drawLine(r, pt(x, y-size), pt(x, y+size), 1, Rgb{255, 255, 235}, 0.8)
	}
	px := rng.Between(70, width-70)
	py := rng.Between(50, height-50)
	radius := rng.Between(24, 38)
	body := lighter(pick(rng, palette), 0.1)
	f := Frame{
		X0: int(math.Floor(px - radius - 2)), Y0: int(math.Floor(py - radius - 2)),
		Width: int(math.Ceil(radius*2 + 4)), Height: int(math.Ceil(radius*2 + 4)),
	}
	planet := fillPolygons([][]Point{circlePoints(px, py, radius, 48)}, f)
	lit := fillPolygons([][]Point{circlePoints(px-radius*0.35, py-radius*0.35, radius*1.0, 48)}, f)
	r.paint(planet, body, nil, 1)
	r.paint(planet.subtract(lit), darker(body, 0.6), nil, 0.75)
	for band := 0; band < 3; band++ {
		by := py + rng.Between(-0.6, 0.6)*radius
		strip := fillPolygons([][]Point{{pt(px-radius, by-2), pt(px+radius, by-2), pt(px+radius, by+2), pt(px-radius, by+2)}}, f)
		r.paint(planet.combine(strip, math.Min), lighter(body, 0.35), nil, 0.35)
	}
	tilt := rng.Between(-0.4, 0.4)
	ring := make([]Point, 48)
	for i := range ring {
		a := (float64(i) / 48) * math.Pi * 2
		rx := jsCos(a) * radius * 1.7
		ry := jsSin(a) * radius * 0.35
		ring[i] = Point{X: px + rx*jsCos(tilt) - ry*jsSin(tilt), Y: py + rx*jsSin(tilt) + ry*jsCos(tilt)}
	}
	for i := range ring {
		drawLine(r, ring[i], ring[(i+1)%len(ring)], 2, lighter(body, 0.5), 0.8)
	}
}

// paintOrganic: smooth gradient with layered organic blobs and light contour
// rings.
func paintOrganic(r *Raster, rng *Rng, palette []Rgb) {
	width, height := float64(r.Width), float64(r.Height)
	c1, c2 := pick(rng, palette), pick(rng, palette)
	r.linearGradient(c1, c2, rng.Between(0, math.Pi*2))
	for i := 0; i < rng.Int(6, 10); i++ {
		cx := rng.Between(0, width)
		cy := rng.Between(0, height)
		radius := rng.Between(height*0.2, height*0.55)
		color := pick(rng, palette)
		shape := wobble(rng, cx, cy, radius, 44)
		polygon(r, shape, color, rng.Between(0.45, 0.85))
		for _, scale := range [2]float64{0.78, 0.56} {
			inner := make([]Point, len(shape))
			for j, p := range shape {
				inner[j] = Point{X: cx + (p.X-cx)*scale, Y: cy + (p.Y-cy)*scale}
			}
			polygon(r, inner, lighter(color, 0.3*(1-scale)*3), 0.28)
		}
	}
}

// paintTextile: woven or printed fabric: stripes, plaid, polka dots, zigzag
// or argyle.
func paintTextile(r *Raster, rng *Rng, palette []Rgb) {
	width, height := float64(r.Width), float64(r.Height)
	base := pick(rng, palette)
	r.Fill(base)
	// Contrasting inks on the cloth, so the pattern reads even when the palette is narrow.
	a := lighter(pick(rng, palette), 0.45)
	b := darker(pick(rng, palette), 0.45)
	c := darker(base, 0.6)
	if rng.Chance(0.5) {
		c = white
	}
	alt := func(row int) Rgb {
		if row%4 < 2 {
			return a
		}
		return b
	}
	switch rng.Int(0, 4) {
	case 0:
		stripe := float64(rng.Int(10, 18))
		slant := rng.Between(0.4, 1.4)
		for x := -height * slant; x < width; x += stripe * 2 {
			polygon(r, []Point{pt(x, 0), pt(x+stripe, 0), pt(x+stripe+height*slant, height), pt(x+height*slant, height)}, a, 0.85)
		}
	case 1:
		step := float64(rng.Int(26, 40))
		for x := float64(rng.Int(0, int(step))); x < width; x += step {
			rect(r, x, 0, step*0.35, height, a, 0.5)
		}
		for y := float64(rng.Int(0, int(step))); y < height; y += step {
			rect(r, 0, y, width, step*0.35, b, 0.5)
		}
		for x := 0.0; x < width; x += step {
			rect(r, x, 0, 2, height, c, 0.7)
		}
		for y := 0.0; y < height; y += step {
			rect(r, 0, y, width, 2, c, 0.7)
		}
	case 2:
		step := float64(rng.Int(22, 32))
		for row := 0; float64(row)*step*0.5 < height+step; row++ {
			for x := float64(row%2) * (step / 2); x < width+step; x += step {
				disc(r, x, float64(row)*step*0.5, step*0.27, alt(row), 1)
			}
		}
	case 3:
		amp := float64(rng.Int(10, 16))
		period := float64(rng.Int(22, 34))
		for y := 0.0; y < height+amp; y += amp * 2 {
			var line []Point
			for x := -period; x < width+period; x += period / 2 {
				off := amp
				if math.Mod(jsRound((x+period)/(period/2)), 2) == 0 {
					off = 0
				}
				line = append(line, Point{X: x, Y: y + off})
			}
			col := b
			if math.Mod(y, amp*4) == 0 {
				col = a
			}
			for i := 0; i+1 < len(line); i++ {
				drawLine(r, line[i], line[i+1], amp*0.5, col, 0.9)
			}
		}
	default:
		step := float64(rng.Int(30, 42))
		for row := -1; float64(row)*step*0.5 < height+step; row++ {
			for x := float64(row%2) * (step / 2); x < width+step; x += step {
				y := float64(row) * step * 0.5
				polygon(r, []Point{pt(x, y-step*0.5), pt(x+step*0.5, y), pt(x, y+step*0.5), pt(x-step*0.5, y)}, alt(row), 0.9)
			}
		}
		for x := 0.0; x < width; x += step {
			rect(r, x, 0, 1, height, c, 0.4)
		}
	}
}

// paintMountains: layered alpine peaks with snow caps and a shimmering lake
// reflection below.
func paintMountains(r *Raster, rng *Rng, palette []Rgb) {
	width, height := float64(r.Width), float64(r.Height)
	p0, p1, p2, p3 := palette[0], palette[1], palette[2], palette[3]
	horizon := height * rng.Between(0.58, 0.68)
	fillRows(r, 0, horizon, func(t float64) Rgb { return mix(lighter(p0, 0.22), lighter(p1, 0.58), t) })
	sx := rng.Between(width*0.2, width*0.8)
	sy := rng.Between(height*0.14, horizon*0.45)
	disc(r, sx, sy, rng.Between(14, 22), Rgb{255, 240, 185}, 0.92)
	// Two layers of jagged snow-capped peaks.
	for layer := 0; layer < 2; layer++ {
		peaks := rng.Int(3, 5)
		bodyColor := darker(p3, 0.45)
		peakScale := 0.75
		if layer == 0 {
			bodyColor, peakScale = darker(p2, 0.22), 1
		}
		snowColor := mix(white, lighter(p0, 0.7), 0.25)
		baseY := horizon + float64(layer)*10
		for i := 0; i < peaks; i++ {
			cx := ((float64(i)+0.5)/float64(peaks))*width + rng.Between(-24, 24)
			span := rng.Between(54, 96)
			peakH := rng.Between(48, 86) * peakScale
			tipY := math.Max(12, baseY-peakH)
			polygon(r, tri(pt(cx-span, baseY), pt(cx, tipY), pt(cx+span, baseY)), bodyColor, 1)
			// Snow cap on top third of the peak.
			const capK = 0.34
			capY := tipY + (baseY-tipY)*capK
			polygon(r, []Point{
				pt(cx-span*capK, capY), pt(cx, tipY), pt(cx+span*capK, capY),
				pt(cx+span*capK*0.35, capY-4), pt(cx-span*capK*0.2, capY+5),
			}, snowColor, 0.92)
		}
	}
	// Alpine lake below the horizon with subtle horizontal shimmer.
	fillRows(r, horizon, height, func(t float64) Rgb { return mix(darker(p1, 0.2), darker(p3, 0.55), t) })
	for i := 0; i < 16; i++ {
		y := horizon + 4 + rng.Between(0, height-horizon-6)
		x := rng.Between(0, width-30)
		drawLine(r, pt(x, y), pt(x+rng.Between(18, 52), y), 1.3, white, rng.Between(0.15, 0.35))
	}
}

// paintStainedGlass: vibrant stained-glass mosaic: diagonal & vertical leaded
// panes in jewel tones.
func paintStainedGlass(r *Raster, rng *Rng, palette []Rgb) {
	width, height := float64(r.Width), float64(r.Height)
	cols := rng.Int(6, 9)
	rows := rng.Int(4, 6)
	cw, ch := width/float64(cols), height/float64(rows)
	lead := Rgb{28, 30, 38}
	grid := make([][]Point, rows+1)
	for ri := range grid {
		grid[ri] = make([]Point, cols+1)
		for ci := range grid[ri] {
			var x, y float64
			switch ci {
			case 0:
				x = 0
			case cols:
				x = width
			default:
				x = float64(ci)*cw + rng.Between(-cw*0.18, cw*0.18)
			}
			switch ri {
			case 0:
				y = 0
			case rows:
				y = height
			default:
				y = float64(ri)*ch + rng.Between(-ch*0.18, ch*0.18)
			}
			grid[ri][ci] = Point{X: x, Y: y}
		}
	}
	for ri := 0; ri < rows; ri++ {
		for ci := 0; ci < cols; ci++ {
			a, b := grid[ri][ci], grid[ri][ci+1]
			d, e := grid[ri+1][ci+1], grid[ri+1][ci]
			if rng.Chance(0.55) {
				c1 := pick(rng, palette)
				polygon(r, tri(a, b, d), lighter(c1, rng.Between(0, 0.2)), 1)
				c2 := pick(rng, palette)
				polygon(r, tri(a, d, e), darker(c2, rng.Between(0, 0.25)), 1)
				drawLine(r, a, d, 2, lead, 0.78)
			} else {
				polygon(r, []Point{a, b, d, e}, pick(rng, palette), 1)
			}
			drawLine(r, a, b, 2, lead, 0.78)
			drawLine(r, a, e, 2, lead, 0.78)
		}
	}
}

// paintAurora: polar twilight sky with glowing aurora ribbons, twinkling
// stars, and snow-dusted pines.
func paintAurora(r *Raster, rng *Rng, palette []Rgb) {
	width, height := float64(r.Width), float64(r.Height)
	skyTop := darker(palette[0], 0.65)
	skyBot := darker(palette[1], 0.45)
	horizon := height * rng.Between(0.62, 0.72)
	fillRows(r, 0, horizon, func(t float64) Rgb { return mix(skyTop, skyBot, t) })
	// Twinkling stars in upper sky.
	for i := 0; i < 45; i++ {
		x := rng.Between(4, width-4)
		y := rng.Between(4, horizon-10)
		rad := rng.Between(0.7, 1.6)
		disc(r, x, y, rad, white, rng.Between(0.25, 0.75))
	}
	// Flowing northern-lights curtain ribbons.
	ribbonColors := [2]Rgb{lighter(palette[2], 0.25), lighter(palette[3], 0.3)}
	for ri := 0; ri < 2; ri++ {
		col := ribbonColors[ri]
		baseY := horizon * rng.Between(0.25, 0.58)
		freq := rng.Between(0.012, 0.022)
		phase := rng.Between(0, math.Pi*2)
		amp := rng.Between(14, 28)
		for x := 0.0; x < width; x += 6 {
			y := baseY + amp*jsSin(x*freq+phase)
			h := rng.Between(26, 48)
			drawLine(r, pt(x, y-h*0.5), pt(x, y+h*0.5), 7, col, rng.Between(0.14, 0.3))
		}
	}
	// Dark ridge & snow reflection below.
	ridge(r, rng, horizon, 14, darker(palette[0], 0.72), 4)
	ground := mix(darker(palette[1], 0.55), white, 0.2)
	fillRows(r, horizon+12, height, func(t float64) Rgb { return mix(ground, darker(ground, 0.35), t) })
	for i := 0; i < 10; i++ {
		tx := rng.Between(10, width-10)
		ty := horizon + rng.Between(4, 16)
		th := rng.Between(18, 34)
		polygon(r, tri(pt(tx-th*0.3, ty), pt(tx, ty-th), pt(tx+th*0.3, ty)), darker(palette[0], 0.78), 1)
	}
}

// paintArchipelago: golden-hour sunset over layered island silhouettes and
// shimmering water.
func paintArchipelago(r *Raster, rng *Rng, palette []Rgb) {
	width, height := float64(r.Width), float64(r.Height)
	horizon := height * rng.Between(0.46, 0.56)
	skyTop := palette[0]
	skyBot := lighter(palette[1], 0.32)
	fillRows(r, 0, horizon, func(t float64) Rgb { return mix(skyTop, skyBot, t) })
	sunX := rng.Between(width*0.25, width*0.75)
	sunY := horizon - rng.Between(18, 42)
	sunR := rng.Between(16, 26)
	disc(r, sunX, sunY, sunR*1.9, lighter(skyBot, 0.25), 0.22)
	disc(r, sunX, sunY, sunR, Rgb{255, 244, 200}, 0.92)
	// Distant & near island silhouettes.
	for layer := 0; layer < 2; layer++ {
		islandColor := darker(palette[2+layer], 0.35+float64(layer)*0.2)
		for i := 0; i < 2; i++ {
			cx := rng.Between(width*0.12, width*0.88)
			span := rng.Between(48, 95)
			peak := rng.Between(22, 46)
			if layer != 0 {
				peak *= 0.7
			}
			var pts []Point
			for s := 0; s <= 16; s++ {
				u := float64(s) / 16
				x := cx - span + u*span*2
				y := horizon + 2 - peak*jsPow(jsSin(u*math.Pi), 1.3)
				pts = append(pts, Point{X: x, Y: y})
			}
			pts = append(pts, pt(cx+span, horizon+4), pt(cx-span, horizon+4))
			polygon(r, pts, islandColor, 1)
		}
	}
	// Shimmering ocean below horizon + sun reflection column.
	seaTop := mix(palette[2], skyBot, 0.35)
	seaBot := darker(palette[2], 0.45)
	fillRows(r, horizon, height, func(t float64) Rgb { return mix(seaTop, seaBot, t) })
	for i := 0; i < 16; i++ {
		t := float64(i) / 16
		y := horizon + 4 + jsPow(t, 1.25)*(height-horizon-8)
		half := (1 - t*0.5) * rng.Between(14, 34)
		drawLine(r, pt(sunX-half, y), pt(sunX+half, y), 2.2, Rgb{255, 240, 195}, 0.42)
	}
	for i := 0; i < 18; i++ {
		y := rng.Between(horizon+6, height-4)
		x := rng.Between(8, width-48)
		drawLine(r, pt(x, y), pt(x+rng.Between(16, 44), y), 1.2, white, 0.22)
	}
}

// paintCanyon: layered terracotta sandstone mesas and striated canyon cliffs
// with a winding floor.
func paintCanyon(r *Raster, rng *Rng, palette []Rgb) {
	width, height := float64(r.Width), float64(r.Height)
	skyTop := lighter(palette[0], 0.2)
	skyBot := lighter(palette[1], 0.38)
	horizon := height * rng.Between(0.36, 0.46)
	fillRows(r, 0, horizon, func(t float64) Rgb { return mix(skyTop, skyBot, t) })
	cx := rng.Between(40, width-40)
	cloudPuffs(r, rng, cx, horizon*0.35, 28, 0.35)
	// Three receding flat-topped mesas.
	for layer := 0; layer < 3; layer++ {
		yTop := horizon + float64(layer)*height*0.14
		col := darker(palette[(layer+1)%len(palette)], float64(layer)*0.16)
		pts := []Point{pt(0, height)}
		x := 0.0
		for x <= width+20 {
			plateauW := rng.Between(32, 74)
			stepH := rng.Between(-18, 22)
			pts = append(pts, pt(x, yTop+stepH), pt(x+plateauW, yTop+stepH))
			x += plateauW + rng.Between(12, 26)
		}
		pts = append(pts, pt(width+20, height))
		polygon(r, pts, col, 1)
		// Horizontal rock strata lines.
		for s := 0; s < 3; s++ {
			sy := yTop + 14 + float64(s)*11
			drawLine(r, pt(0, sy), pt(width, sy), 1.4, lighter(col, 0.22), 0.26)
		}
	}
}

// paintPersianTile: geometric Persian/girih-inspired 8-point star-and-cross
// ceramic tilework.
func paintPersianTile(r *Raster, rng *Rng, palette []Rgb) {
	width, height := float64(r.Width), float64(r.Height)
	r.Fill(darker(palette[0], 0.55))
	step := float64(rng.Int(44, 58))
	starR := step * 0.44
	innerR := starR * 0.52
	starPts := func(cx, cy float64) []Point {
		out := make([]Point, 16)
		for i := range out {
			a := (float64(i) / 16) * math.Pi * 2
			rad := starR
			if i%2 != 0 {
				rad = innerR
			}
			out[i] = Point{X: cx + jsCos(a)*rad, Y: cy + jsSin(a)*rad}
		}
		return out
	}
	for y := -step / 2; y <= height+step; y += step {
		for x := -step / 2; x <= width+step; x += step {
			// Cross/diamond background tile.
			bg := pick(rng, palette)
			polygon(r, []Point{pt(x, y-step*0.48), pt(x+step*0.48, y), pt(x, y+step*0.48), pt(x-step*0.48, y)}, darker(bg, 0.12), 1)
			// 8-point ceramic star medallion.
			star := pick(rng, palette)
			polygon(r, starPts(x, y), lighter(star, 0.14), 1)
			disc(r, x, y, innerR*0.48, lighter(pick(rng, palette), 0.3), 0.9)
		}
	}
}

// paintLanterns: warm twilight sky filled with glowing floating paper
// lanterns at varying depths.
func paintLanterns(r *Raster, rng *Rng, palette []Rgb) {
	width, height := float64(r.Width), float64(r.Height)
	top := darker(palette[0], 0.62)
	bot := darker(palette[1], 0.32)
	fillRows(r, 0, height, func(t float64) Rgb { return mix(top, bot, t) })
	type lantern struct {
		x, y, size float64
		color      Rgb
	}
	items := make([]lantern, rng.Int(12, 18))
	for i := range items {
		x := rng.Between(14, width-14)
		y := rng.Between(14, height-14)
		size := rng.Between(9, 24)
		items[i] = lantern{x, y, size, lighter(pick(rng, palette), 0.25)}
	}
	// Stable insertion sort by size (Array.prototype.sort is stable).
	for i := 1; i < len(items); i++ {
		v := items[i]
		j := i - 1
		for ; j >= 0 && items[j].size > v.size; j-- {
			items[j+1] = items[j]
		}
		items[j+1] = v
	}
	for _, it := range items {
		// Soft outer glow.
		disc(r, it.x, it.y, it.size*1.9, Rgb{255, 224, 150}, 0.16)
		// Lantern body (tapered rounded polygon).
		w := it.size * 0.65
		h := it.size * 0.85
		polygon(r, []Point{
			pt(it.x-w*0.7, it.y-h), pt(it.x+w*0.7, it.y-h), pt(it.x+w, it.y-h*0.15),
			pt(it.x+w*0.62, it.y+h), pt(it.x-w*0.62, it.y+h), pt(it.x-w, it.y-h*0.15),
		}, it.color, 1)
		// Bright flame core at bottom of lantern.
		disc(r, it.x, it.y+h*0.35, it.size*0.32, Rgb{255, 248, 210}, 0.9)
	}
}
