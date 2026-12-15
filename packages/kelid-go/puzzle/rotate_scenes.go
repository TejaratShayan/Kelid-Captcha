package puzzle

import "math"

// uprightScene paints one upright scene for the rotate puzzle. Each one has
// clear orientation cues that a person reads at once (sky above, ground below,
// things standing on the ground) without a "brighter on top" shortcut: the
// palette is random and the sky is sometimes the darker half.
type uprightScene func(scene *Raster, rng *Rng)

func skyColors(rng *Rng, hue float64) (Rgb, Rgb) {
	if rng.Chance(0.3) {
		return hsl(hue, 0.5, 0.16), hsl(hue+30, 0.55, 0.42)
	}
	return hsl(hue, 0.55, 0.62), hsl(hue+20, 0.6, 0.88)
}

func quad(a, b, c, d Point) []Point { return []Point{a, b, c, d} }

// seaside: sea, sand, a lighthouse or a palm and a sailboat.
func seaside(scene *Raster, rng *Rng) {
	width, height := float64(scene.Width), float64(scene.Height)
	hue := rng.Between(180, 230)
	top, bottom := skyColors(rng, hue)
	horizon := height * rng.Between(0.42, 0.52)
	fillRows(scene, 0, horizon, func(t float64) Rgb { return mix(top, bottom, t) })
	sea := hsl(hue+5, 0.55, rng.Between(0.28, 0.42))
	fillRows(scene, horizon, height, func(t float64) Rgb { return mix(sea, darker(sea, 0.45), t) })
	sx := rng.Between(50, width-50)
	sy := horizon - rng.Between(20, 70)
	disc(scene, sx, sy, rng.Between(14, 24), Rgb{255, 238, 180}, 0.95)
	for line := 0; line < 14; line++ {
		y := horizon + 6 + jsPow(float64(line)/14, 1.4)*(height*0.4)
		phase := rng.Between(0, 6.28)
		var previous *Point
		for x := 0.0; x <= width; x += 8 {
			p := Point{X: x, Y: y + 2*jsSin(x*0.07+phase)}
			if previous != nil {
				drawLine(scene, *previous, p, 1.3, white, rng.Between(0.12, 0.3))
			}
			previous = &p
		}
	}
	// The beach: a wavy edge, sand below it.
	edge := height * 0.8
	var shore []Point
	for x := 0.0; x <= width; x += 8 {
		shore = append(shore, Point{X: x, Y: edge + 7*jsSin(x*0.03+rng.Between(0, 1))})
	}
	shore = append(shore, pt(width, height), pt(0, height))
	polygon(scene, shore, hsl(40, 0.55, rng.Between(0.6, 0.75)), 1)
	x := rng.Between(width*0.2, width*0.8)
	if rng.Chance(0.5) {
		// Lighthouse: striped tapered tower, gallery, lamp, roof.
		base := edge + 4
		tower := rng.Between(100, 130)
		for stripe := 0; stripe < 4; stripe++ {
			y1 := base - (float64(stripe)/4)*tower
			y0 := base - (float64(stripe+1)/4)*tower
			half := func(t float64) float64 { return 14 - t*5 }
			color := Rgb{200, 50, 46}
			if stripe%2 == 0 {
				color = Rgb{236, 236, 232}
			}
			h0, h1 := half(float64(stripe)/4), half(float64(stripe+1)/4)
			polygon(scene, quad(pt(x-h0, y1), pt(x+h0, y1), pt(x+h1, y0), pt(x-h1, y0)), color, 1)
		}
		rect(scene, x-12, base-tower-5, 24, 5, Rgb{50, 50, 56}, 1)
		rect(scene, x-7, base-tower-16, 14, 11, Rgb{255, 224, 120}, 1)
		polygon(scene, tri(pt(x-11, base-tower-16), pt(x+11, base-tower-16), pt(x, base-tower-30)), Rgb{60, 50, 60}, 1)
	} else {
		// Palm: a leaning trunk and fronds spreading up and out.
		base := edge + 10
		lean := rng.Between(-18, 18)
		topX := x + lean
		topY := base - rng.Between(90, 120)
		polygon(scene, quad(pt(x-4, base), pt(x+4, base), pt(topX+2, topY), pt(topX-2, topY)), Rgb{110, 78, 48}, 1)
		for frond := 0; frond < 6; frond++ {
			angle := -math.Pi + (float64(frond)/5)*math.Pi
			tipX := topX + jsCos(angle)*44
			tipY := topY + jsSin(angle)*22 + 14
			polygon(scene, quad(
				pt(topX, topY), pt((topX+tipX)/2, (topY+tipY)/2-12), pt(tipX, tipY), pt((topX+tipX)/2, (topY+tipY)/2+3),
			), Rgb{34, 120, 70}, 1)
		}
	}
	// Sailboat on the water.
	bx := rng.Between(30, width-40)
	by := horizon + rng.Between(14, 40)
	polygon(scene, quad(pt(bx-16, by), pt(bx+16, by), pt(bx+10, by+7), pt(bx-11, by+7)), Rgb{70, 46, 40}, 1)
	polygon(scene, tri(pt(bx, by-1), pt(bx, by-26), pt(bx+15, by-1)), Rgb{248, 248, 244}, 1)
	scene.addClouds(rng, 12, 18)
}

// desert: dunes, a big sun, cacti and far mesas.
func desert(scene *Raster, rng *Rng) {
	width, height := float64(scene.Width), float64(scene.Height)
	hue := rng.Between(15, 45)
	top, bottom := skyColors(rng, hue+160)
	horizon := height * rng.Between(0.5, 0.58)
	fillRows(scene, 0, height, func(t float64) Rgb { return mix(top, bottom, math.Min(1, t*1.4)) })
	sx := rng.Between(60, width-60)
	sy := rng.Between(40, horizon-30)
	disc(scene, sx, sy, rng.Between(22, 34), Rgb{255, 232, 160}, 0.95)
	// Mesas on the horizon.
	mesa := mix(hsl(hue, 0.45, 0.5), bottom, 0.45)
	for i := 0; i < rng.Int(2, 3); i++ {
		x := rng.Between(20, width-80)
		w := rng.Between(50, 90)
		h := rng.Between(26, 48)
		polygon(scene, quad(pt(x, horizon+2), pt(x+10, horizon-h), pt(x+w-10, horizon-h), pt(x+w, horizon+2)), mesa, 1)
	}
	for layer := 0; layer < 3; layer++ {
		base := horizon + float64(layer)*(height-horizon)*0.28
		phase := rng.Between(0, 6.28)
		var points []Point
		for x := 0.0; x <= width; x += 6 {
			points = append(points, Point{X: x, Y: base + 14*jsSin(x*0.012+phase) + 6*jsSin(x*0.04+phase*2)})
		}
		points = append(points, pt(width, height), pt(0, height))
		col := darker(hsl(hue, 0.6, rng.Between(0.55, 0.7)), float64(layer)*0.12)
		polygon(scene, points, col, 1)
	}
	for i := 0; i < rng.Int(2, 4); i++ {
		x := rng.Between(30, width-30)
		base := rng.Between(horizon+40, height-20)
		size := rng.Between(34, 60)
		green := darker(Rgb{60, 140, 82}, rng.Between(0, 0.25))
		rect(scene, x-5, base-size, 10, size, green, 1)
		polygon(scene, tri(pt(x-5, base-size), pt(x+5, base-size), pt(x, base-size-6)), green, 1)
		for _, side := range [2]float64{-1, 1} {
			arm := rng.Between(0.35, 0.6) * size
			off1, off2 := 0.0, 0.0
			if side < 0 {
				off1, off2 = 12, 6
			}
			rect(scene, x+side*5-off1, base-arm, 12, 6, green, 1)
			rect(scene, x+side*15-off2, base-arm-16, 6, 22, green, 1)
		}
	}
	scene.addClouds(rng, 12, 18)
}

// town: a street of houses with windows and doors, a road and street lamps.
func town(scene *Raster, rng *Rng) {
	width, height := float64(scene.Width), float64(scene.Height)
	top, bottom := skyColors(rng, rng.Between(0, 360))
	ground := height * 0.74
	fillRows(scene, 0, ground, func(t float64) Rgb { return mix(top, bottom, t) })
	sx := rng.Between(40, width-40)
	sy := rng.Between(24, 80)
	disc(scene, sx, sy, rng.Between(12, 20), Rgb{250, 240, 200}, 0.9)
	fillRows(scene, ground, height, func(t float64) Rgb { return mix(Rgb{74, 76, 84}, Rgb{52, 54, 62}, t) })
	// Pavement and road markings.
	rect(scene, 0, ground, width, 10, Rgb{150, 150, 156}, 1)
	for x := 6.0; x < width; x += 44 {
		rect(scene, x, ground+34, 24, 4, Rgb{236, 220, 120}, 1)
	}
	x := rng.Between(-12, 4)
	for x < width {
		w := rng.Between(40, 64)
		h := rng.Between(50, 100)
		wallH := rng.Between(0, 60)
		wallS := rng.Between(0.3, 0.6)
		wallL := rng.Between(0.5, 0.78)
		wall := hsl(wallH, wallS, wallL)
		rect(scene, x, ground-h, w, h, wall, 1)
		roof := hsl(rng.Between(0, 25), 0.55, 0.32)
		if rng.Chance(0.6) {
			polygon(scene, tri(pt(x-4, ground-h), pt(x+w+4, ground-h), pt(x+w/2, ground-h-rng.Between(16, 30))), roof, 1)
		} else {
			rect(scene, x-3, ground-h-6, w+6, 6, roof, 1)
		}
		for wy := ground - h + 10; wy < ground-34; wy += 22 {
			for wx := x + 7; wx < x+w-14; wx += 18 {
				rect(scene, wx, wy, 10, 13, lighter(hsl(205, 0.5, 0.6), rng.Between(0, 0.3)), 1)
				rect(scene, wx, wy+13, 10, 2, darker(wall, 0.35), 1)
			}
		}
		rect(scene, x+w/2-5, ground-26, 10, 26, hsl(rng.Between(0, 40), 0.4, 0.25), 1)
		x += w + rng.Between(0, 6)
	}
	for i := 0; i < 2; i++ {
		lx := rng.Between(30, width-30)
		rect(scene, lx-1.5, ground-56, 3, 60, Rgb{40, 40, 46}, 1)
		disc(scene, lx, ground-58, 5, Rgb{255, 240, 170}, 0.95)
	}
	scene.addClouds(rng, 10, 18)
}

// alpine: snow-capped alpine peaks over a lake, a pine shore and birds in the
// sky.
func alpine(scene *Raster, rng *Rng) {
	width, height := float64(scene.Width), float64(scene.Height)
	hue := rng.Between(190, 235)
	top, bottom := skyColors(rng, hue)
	horizon := height * rng.Between(0.56, 0.64)
	fillRows(scene, 0, horizon, func(t float64) Rgb { return mix(top, bottom, t) })
	sx := rng.Between(50, width-50)
	sy := rng.Between(32, horizon*0.48)
	disc(scene, sx, sy, rng.Between(14, 22), Rgb{255, 240, 180}, 0.95)
	// Snow-capped peaks standing upright on the horizon.
	peakColor := hsl(hue+10, 0.28, 0.34)
	for i := 0; i < 3; i++ {
		cx := width*(0.2+float64(i)*0.3) + rng.Between(-18, 18)
		span := rng.Between(65, 92)
		tipY := horizon - rng.Between(68, 106)
		polygon(scene, tri(pt(cx-span, horizon+2), pt(cx, tipY), pt(cx+span, horizon+2)), darker(peakColor, float64(i)*0.08), 1)
		capY := tipY + (horizon-tipY)*0.36
		polygon(scene, tri(pt(cx-span*0.36, capY), pt(cx, tipY), pt(cx+span*0.36, capY)), Rgb{244, 248, 252}, 1)
	}
	// Lake below the mountains.
	waterColor := hsl(hue, 0.5, 0.34)
	fillRows(scene, horizon, height, func(t float64) Rgb { return mix(waterColor, darker(waterColor, 0.45), t) })
	for i := 0; i < 12; i++ {
		y := horizon + 6 + rng.Between(0, height-horizon-12)
		x := rng.Between(10, width-50)
		drawLine(scene, pt(x, y), pt(x+rng.Between(20, 46), y), 1.4, white, 0.25)
	}
	// Foreground shore and upright pines.
	shoreY := height * 0.82
	rect(scene, 0, shoreY, width, height-shoreY, hsl(115, 0.4, 0.24), 1)
	for i := 0; i < 4; i++ {
		tx := rng.Between(34, width-34)
		base := rng.Between(shoreY+8, height-10)
		h := rng.Between(32, 48)
		rect(scene, tx-2.5, base-h*0.25, 5, h*0.25, Rgb{76, 52, 34}, 1)
		polygon(scene, tri(pt(tx-h*0.32, base-h*0.2), pt(tx+h*0.32, base-h*0.2), pt(tx, base-h)), Rgb{28, 92, 54}, 1)
	}
	scene.addClouds(rng, 10, 18)
}

// hotAirBalloons: rolling green hills below a cloudy sky with upright
// colourful hot-air balloons.
func hotAirBalloons(scene *Raster, rng *Rng) {
	width, height := float64(scene.Width), float64(scene.Height)
	hue := rng.Between(190, 235)
	top, bottom := skyColors(rng, hue)
	horizon := height * rng.Between(0.62, 0.7)
	fillRows(scene, 0, horizon+12, func(t float64) Rgb { return mix(top, bottom, t) })
	// Soft rolling hills at the bottom.
	for layer := 0; layer < 2; layer++ {
		hillCol := hsl(rng.Between(95, 138), 0.45, 0.34-float64(layer)*0.09)
		phase := rng.Between(0, 6.28)
		var pts []Point
		for x := 0.0; x <= width; x += 8 {
			pts = append(pts, Point{X: x, Y: horizon + float64(layer)*22 + 12*jsSin(x*0.022+phase)})
		}
		pts = append(pts, pt(width, height), pt(0, height))
		polygon(scene, pts, hillCol, 1)
	}
	// 2-3 upright hot-air balloons with hanging baskets.
	count := rng.Int(2, 3)
	rope := Rgb{70, 52, 36}
	for i := 0; i < count; i++ {
		cx := width*(0.24+(float64(i)*0.52)/math.Max(1, float64(count-1))) + rng.Between(-14, 14)
		cy := rng.Between(height*0.24, height*0.44)
		r := rng.Between(20, 30)
		mainCol := hsl(rng.Between(0, 360), 0.72, 0.52)
		stripeCol := lighter(mainCol, 0.38)
		// Hanging basket + ropes.
		basketY := cy + r*1.45
		drawLine(scene, pt(cx-r*0.32, cy+r*0.85), pt(cx-5, basketY), 1.3, rope, 0.9)
		drawLine(scene, pt(cx+r*0.32, cy+r*0.85), pt(cx+5, basketY), 1.3, rope, 0.9)
		rect(scene, cx-7, basketY, 14, 10, Rgb{132, 86, 46}, 1)
		// Balloon envelope + center vertical stripe.
		disc(scene, cx, cy, r, mainCol, 1)
		polygon(scene, quad(pt(cx-r*0.48, cy+r*0.72), pt(cx+r*0.48, cy+r*0.72), pt(cx+r*0.3, cy+r*1.02), pt(cx-r*0.3, cy+r*1.02)), darker(mainCol, 0.15), 1)
		polygon(scene, quad(pt(cx, cy-r), pt(cx+r*0.34, cy), pt(cx, cy+r), pt(cx-r*0.34, cy)), stripeCol, 1)
	}
	scene.addClouds(rng, 8, 16)
}

// windmill: golden meadow with an upright windmill and four lattice sails on a
// gentle hill.
func windmill(scene *Raster, rng *Rng) {
	width, height := float64(scene.Width), float64(scene.Height)
	hue := rng.Between(195, 240)
	top, bottom := skyColors(rng, hue)
	horizon := height * rng.Between(0.58, 0.66)
	fillRows(scene, 0, horizon, func(t float64) Rgb { return mix(top, bottom, t) })
	sx := rng.Between(48, width-48)
	sy := rng.Between(32, horizon*0.5)
	disc(scene, sx, sy, 18, Rgb{255, 240, 175}, 0.95)
	// Golden-green field below horizon.
	fieldTop := hsl(rng.Between(65, 95), 0.5, 0.42)
	fieldBot := hsl(rng.Between(50, 80), 0.45, 0.28)
	fillRows(scene, horizon, height, func(t float64) Rgb { return mix(fieldTop, fieldBot, t) })
	// Windmill tower standing upright.
	mx := width * rng.Between(0.42, 0.58)
	base := height * 0.84
	towerH := rng.Between(92, 112)
	polygon(scene, quad(pt(mx-24, base), pt(mx+24, base), pt(mx+14, base-towerH), pt(mx-14, base-towerH)), Rgb{224, 214, 198}, 1)
	// Conical roof + wooden door.
	polygon(scene, tri(pt(mx-18, base-towerH), pt(mx+18, base-towerH), pt(mx, base-towerH-22)), Rgb{138, 62, 48}, 1)
	rect(scene, mx-7, base-22, 14, 22, Rgb{88, 56, 36}, 1)
	// Four angled windmill sails.
	hubY := base - towerH + 6
	const sailLen = 58.0
	startAngle := rng.Between(0.3, 0.9)
	for i := 0; i < 4; i++ {
		a := startAngle + (float64(i)*math.Pi)/2
		ex := mx + jsCos(a)*sailLen
		ey := hubY + jsSin(a)*sailLen
		px := -jsSin(a) * 10
		py := jsCos(a) * 10
		polygon(scene, quad(
			pt(mx+jsCos(a)*14, hubY+jsSin(a)*14), pt(ex, ey), pt(ex+px, ey+py),
			pt(mx+jsCos(a)*14+px, hubY+jsSin(a)*14+py),
		), Rgb{240, 232, 212}, 1)
		drawLine(scene, pt(mx, hubY), pt(ex, ey), 3, Rgb{76, 52, 34}, 1)
	}
	disc(scene, mx, hubY, 5, Rgb{60, 44, 30}, 1)
	scene.addClouds(rng, 10, 18)
}

// bridge: arched suspension bridge with upright towers spanning across a
// shimmering river.
func bridge(scene *Raster, rng *Rng) {
	width, height := float64(scene.Width), float64(scene.Height)
	hue := rng.Between(195, 250)
	top, bottom := skyColors(rng, hue)
	waterY := height * rng.Between(0.62, 0.7)
	fillRows(scene, 0, waterY, func(t float64) Rgb { return mix(top, bottom, t) })
	waterCol := hsl(hue+5, 0.5, 0.28)
	fillRows(scene, waterY, height, func(t float64) Rgb { return mix(waterCol, darker(waterCol, 0.45), t) })
	for i := 0; i < 14; i++ {
		y := rng.Between(waterY+6, height-6)
		x := rng.Between(10, width-50)
		drawLine(scene, pt(x, y), pt(x+rng.Between(20, 48), y), 1.4, white, 0.24)
	}
	// Bridge deck and twin upright towers.
	deckY := waterY - 22
	steel := Rgb{64, 78, 96}
	if rng.Chance(0.5) {
		steel = Rgb{196, 62, 48}
	}
	t1 := width * 0.28
	t2 := width * 0.72
	towerTop := deckY - rng.Between(68, 86)
	// Suspension cables curving down from tower tops.
	drawCable := func(x0, y0, x1, y1, sag float64) {
		var prev *Point
		for s := 0; s <= 14; s++ {
			u := float64(s) / 14
			p := Point{X: x0 + (x1-x0)*u, Y: y0 + (y1-y0)*u + sag*4*u*(1-u)}
			if prev != nil {
				drawLine(scene, *prev, p, 2.2, steel, 0.95)
			}
			prev = &p
		}
	}
	drawCable(0, deckY, t1, towerTop, 12)
	drawCable(t1, towerTop, t2, towerTop, deckY-towerTop-10)
	drawCable(t2, towerTop, width, deckY, 12)
	// Vertical suspenders.
	for x := t1 + 14; x < t2; x += 14 {
		u := (x - t1) / (t2 - t1)
		cy := towerTop + (deckY-towerTop-10)*4*u*(1-u)
		drawLine(scene, pt(x, cy), pt(x, deckY), 1.2, lighter(steel, 0.2), 0.75)
	}
	// Twin towers + cross-braces + road deck.
	for _, tx := range [2]float64{t1, t2} {
		rect(scene, tx-6, towerTop, 12, waterY-towerTop+8, steel, 1)
		rect(scene, tx-10, towerTop+14, 20, 5, darker(steel, 0.15), 1)
		rect(scene, tx-10, towerTop+34, 20, 5, darker(steel, 0.15), 1)
	}
	rect(scene, 0, deckY, width, 8, darker(steel, 0.22), 1)
	scene.addClouds(rng, 8, 16)
}

// sakura: spring sky, grassy hill, upright vermilion torii gate, and pink
// cherry-blossom canopy.
func sakura(scene *Raster, rng *Rng) {
	width, height := float64(scene.Width), float64(scene.Height)
	hue := rng.Between(200, 240)
	top, bottom := skyColors(rng, hue)
	horizon := height * rng.Between(0.62, 0.7)
	fillRows(scene, 0, horizon, func(t float64) Rgb { return mix(top, bottom, t) })
	// Grassy hill below.
	var hill []Point
	for x := 0.0; x <= width; x += 8 {
		hill = append(hill, Point{X: x, Y: horizon + 10*jsSin(x*0.018)})
	}
	hill = append(hill, pt(width, height), pt(0, height))
	polygon(scene, hill, hsl(112, 0.42, 0.3), 1)
	// Upright vermilion torii gate centered on the hill.
	gx := width * rng.Between(0.45, 0.56)
	base := height * 0.82
	gateH := rng.Between(74, 92)
	vermilion := Rgb{204, 48, 42}
	rect(scene, gx-26, base-gateH, 8, gateH, vermilion, 1)
	rect(scene, gx+18, base-gateH, 8, gateH, vermilion, 1)
	rect(scene, gx-34, base-gateH+14, 68, 7, vermilion, 1)
	polygon(scene, quad(pt(gx-42, base-gateH-6), pt(gx+42, base-gateH-6), pt(gx+36, base-gateH+4), pt(gx-36, base-gateH+4)), Rgb{42, 36, 40}, 1)
	// Cherry blossom tree trunk + pink canopy on one side.
	tx := width * 0.2
	if gx < width*0.5 {
		tx = width * 0.8
	}
	rect(scene, tx-5, base-64, 10, 64, Rgb{82, 54, 42}, 1)
	for i := 0; i < 9; i++ {
		dx := tx + rng.Between(-32, 32)
		dy := base - 74 + rng.Between(-24, 14)
		rad := rng.Between(14, 24)
		col := Rgb{255, 212, 226}
		if i%2 == 0 {
			col = Rgb{248, 178, 202}
		}
		disc(scene, dx, dy, rad, col, 0.92)
	}
	scene.addClouds(rng, 8, 16)
}

// uprightScenes lists the scenes in the order of the reference list.
var uprightScenes = []uprightScene{seaside, desert, town, alpine, hotAirBalloons, windmill, bridge, sakura}
