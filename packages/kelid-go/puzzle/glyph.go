package puzzle

import "math"

// icon is a glyph with its colour.
type icon struct {
	kind  IconKind
	color Rgb
}

// iconColor is a readable icon colour: saturated, mid lightness, never too
// close to white.
func iconColor(rng *Rng, hue float64) Rgb {
	s := rng.style
	return hsl(
		hue+rng.Between(-s.GlyphHueJitter, s.GlyphHueJitter),
		rng.Range(s.GlyphSaturation),
		rng.Range(s.GlyphLightness),
	)
}

// drawIcon draws one glyph with a soft shadow and a white outline, optionally
// mirrored left-right.
func drawIcon(r *Raster, ic icon, cx, cy, radius, angle float64, mirror bool, s *Style) {
	f := Frame{
		X0:     int(math.Floor(cx - radius - 4)),
		Y0:     int(math.Floor(cy - radius - 4)),
		Width:  int(math.Ceil(radius*2 + 8)),
		Height: int(math.Ceil(radius*2 + 8)),
	}
	mask := iconMask(ic.kind, cx, cy, radius, angle, f, mirror)
	// Soft shadow, a white outline (the mask blurred and thresholded), then the colour.
	r.paint(mask.blurred(2).shifted(s.GlyphShadow.DX, s.GlyphShadow.DY), black, nil, s.GlyphShadow.Opacity)
	outline := mask.blurred(s.GlyphOutline).combine(mask, func(blur, base float64) float64 {
		return math.Min(1, blur*3) * (1 - base)
	})
	r.paint(mask.union(outline), white, nil, 0.95)
	r.paint(mask, ic.color, nil, 1)
}
