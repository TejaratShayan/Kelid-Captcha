package puzzle

// randomPalette is a random harmonious palette: a base hue with neighbours,
// varied lightness.
func randomPalette(rng *Rng, size int) []Rgb {
	s := rng.style
	base := s.HueShift + 360*jsPow(rng.Float(), s.HueGamma)
	spread := rng.Range(s.PaletteSpread)
	out := make([]Rgb, size)
	for i := range out {
		h := base + rng.Between(-spread, spread)
		sat := rng.Range(s.PaletteSaturation)
		light := rng.Range(s.PaletteLightness)
		out[i] = hsl(h, sat, light)
	}
	return out
}

// weighted picks a family by relative weight (weights are positive).
func (r *Rng) weightedFamily(families []SceneFamily) SceneFamily {
	var total float64
	for _, f := range families {
		total += r.style.FamilyWeights[f]
	}
	at := r.Float() * total
	for _, f := range families {
		at -= r.style.FamilyWeights[f]
		if at < 0 {
			return f
		}
	}
	return families[len(families)-1]
}

// paintBackground paints a textured, busy background: a random picture family
// (landscape, skyline, water, starfield, textile, geometric mosaic, bokeh,
// organic blobs ...), smooth clouds, crossing lines and grain. Dithering to
// the palette happens later, so the final noise also hides gradient edges.
func paintBackground(r *Raster, rng *Rng, families []SceneFamily) {
	palette := randomPalette(rng, 7)
	s := rng.style
	var extras []Painter
	replace := false
	if rng.custom != nil {
		extras, replace = rng.custom.painters, rng.custom.replace
	}
	switch {
	case len(extras) > 0 && replace:
		pick(rng, extras)(r, rng, palette)
	case len(extras) > 0 && rng.Chance(float64(len(extras))/float64(len(families)+len(extras))):
		pick(rng, extras)(r, rng, palette)
	default:
		painters[rng.weightedFamily(families)](r, rng, palette)
	}
	amp := rng.Range(s.CloudAmplitude)
	cell := rng.Range(s.CloudCell)
	r.addClouds(rng, amp, cell)
	lines := rng.Int(s.LineCount[0], s.LineCount[1])
	w, h := float64(r.Width), float64(r.Height)
	for i := 0; i < lines; i++ {
		from := Point{X: rng.Between(-10, w), Y: rng.Between(0, h)}
		to := Point{X: rng.Between(0, w+10), Y: rng.Between(0, h)}
		width := rng.Range(s.LineWidth)
		color := Rgb{20, 20, 30}
		if rng.Chance(0.5) {
			color = white
		}
		drawLine(r, from, to, width, color, rng.Range(s.LineOpacity))
	}
	grain := rng.pixelNoise()
	r.addGrain(grain, rng.Range(s.Grain))
}
