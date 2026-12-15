package puzzle

import (
	"math"

	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/puzzle/jsrt"
)

// Raster is an RGBA raster (straight alpha, 8 bits per channel). All drawing
// helpers clip to the bounds. Stores round like a Uint8ClampedArray.
type Raster struct {
	Width, Height int
	Data          []uint8
}

// NewRaster returns a transparent raster.
func NewRaster(width, height int) *Raster {
	return &Raster{Width: width, Height: height, Data: make([]uint8, width*height*4)}
}

// Fill paints every pixel with an opaque colour.
func (r *Raster) Fill(c Rgb) {
	cr, cg, cb := jsrt.Byte(c[0]), jsrt.Byte(c[1]), jsrt.Byte(c[2])
	for i := 0; i < len(r.Data); i += 4 {
		r.Data[i], r.Data[i+1], r.Data[i+2], r.Data[i+3] = cr, cg, cb, 255
	}
}

// linearGradient is an opaque linear gradient; angle in radians (0 = left to
// right).
func (r *Raster) linearGradient(from, to Rgb, angle float64) {
	dx, dy := jsCos(angle), jsSin(angle)
	w, h := float64(r.Width), float64(r.Height)
	length := math.Abs(w*dx) + math.Abs(h*dy)
	if length == 0 || math.IsNaN(length) {
		length = 1
	}
	for y := 0; y < r.Height; y++ {
		for x := 0; x < r.Width; x++ {
			t := ((float64(x)-w/2)*dx+(float64(y)-h/2)*dy)/length + 0.5
			i := (y*r.Width + x) * 4
			r.Data[i] = jsrt.Byte(from[0] + (to[0]-from[0])*t)
			r.Data[i+1] = jsrt.Byte(from[1] + (to[1]-from[1])*t)
			r.Data[i+2] = jsrt.Byte(from[2] + (to[2]-from[2])*t)
			r.Data[i+3] = 255
		}
	}
}

// clamp255 is the JavaScript number clamp used before a clamped store.
func clamp255(v float64) float64 {
	if v < 0 {
		return 0
	}
	if v > 255 {
		return 255
	}
	return v
}

// addClouds adds smooth luminance clouds of the given amplitude (levels) and
// feature size (px).
func (r *Raster) addClouds(rng *Rng, amplitude, cell float64) {
	field := smoothNoise(rng, r.Width, r.Height, cell)
	for i, v := range field {
		delta := (float64(v) - 0.5) * 2 * amplitude
		at := i * 4
		r.Data[at] = jsrt.Byte(clamp255(float64(r.Data[at]) + delta))
		r.Data[at+1] = jsrt.Byte(clamp255(float64(r.Data[at+1]) + delta))
		r.Data[at+2] = jsrt.Byte(clamp255(float64(r.Data[at+2]) + delta))
	}
}

// addGrain adds per-pixel grain (levels of amplitude) drawn from n (see
// Rng.pixelNoise).
func (r *Raster) addGrain(n noise, amplitude float64) {
	for i := 0; i < len(r.Data); i += 4 {
		delta := (n.next() - 0.5) * 2 * amplitude
		r.Data[i] = jsrt.Byte(clamp255(float64(r.Data[i]) + delta))
		r.Data[i+1] = jsrt.Byte(clamp255(float64(r.Data[i+1]) + delta))
		r.Data[i+2] = jsrt.Byte(clamp255(float64(r.Data[i+2]) + delta))
	}
}

// paint blends colour through mask placed at its own frame origin. colorAt, if
// not nil, supplies the colour per pixel instead of color.
func (r *Raster) paint(mask *Mask, color Rgb, colorAt func(x, y int) Rgb, opacity float64) {
	for ly := 0; ly < mask.Height; ly++ {
		y := mask.Y0 + ly
		if y < 0 || y >= r.Height {
			continue
		}
		for lx := 0; lx < mask.Width; lx++ {
			x := mask.X0 + lx
			if x < 0 || x >= r.Width {
				continue
			}
			alpha := float64(mask.Data[ly*mask.Width+lx]) * opacity
			if alpha <= 0.003 {
				continue
			}
			rgb := color
			if colorAt != nil {
				rgb = colorAt(x, y)
			}
			i := (y*r.Width + x) * 4
			// Straight-alpha "over": exact for opaque targets, also right for a transparent layer.
			below := float64(r.Data[i+3]) / 255
			out := alpha + below*(1-alpha)
			for k := 0; k < 3; k++ {
				r.Data[i+k] = jsrt.Byte(rgb[k]*(alpha/out) + float64(r.Data[i+k])*((below*(1-alpha))/out))
			}
			r.Data[i+3] = jsrt.Byte(out * 255)
		}
	}
}

// shade multiplies the colour under mask by factor (shadows, gaps).
func (r *Raster) shade(mask *Mask, factor float64) {
	for ly := 0; ly < mask.Height; ly++ {
		y := mask.Y0 + ly
		if y < 0 || y >= r.Height {
			continue
		}
		for lx := 0; lx < mask.Width; lx++ {
			x := mask.X0 + lx
			if x < 0 || x >= r.Width {
				continue
			}
			alpha := float64(mask.Data[ly*mask.Width+lx])
			if alpha <= 0.003 {
				continue
			}
			scale := 1 + (factor-1)*alpha
			i := (y*r.Width + x) * 4
			r.Data[i] = jsrt.Byte(clamp255(float64(r.Data[i]) * scale))
			r.Data[i+1] = jsrt.Byte(clamp255(float64(r.Data[i+1]) * scale))
			r.Data[i+2] = jsrt.Byte(clamp255(float64(r.Data[i+2]) * scale))
		}
	}
}

// pixel is the colour at integer coordinates (clamped to the bounds).
func (r *Raster) pixel(x, y int) Rgb {
	cx := min(r.Width-1, max(0, x))
	cy := min(r.Height-1, max(0, y))
	i := (cy*r.Width + cx) * 4
	return Rgb{float64(r.Data[i]), float64(r.Data[i+1]), float64(r.Data[i+2])}
}

// sample is a bilinear sample at fractional coordinates.
func (r *Raster) sample(x, y float64) Rgb {
	fx, fy := math.Floor(x), math.Floor(y)
	x0, y0 := int(fx), int(fy)
	tx, ty := x-fx, y-fy
	a, b := r.pixel(x0, y0), r.pixel(x0+1, y0)
	c, d := r.pixel(x0, y0+1), r.pixel(x0+1, y0+1)
	var out Rgb
	for k := range out {
		out[k] = a[k]*(1-tx)*(1-ty) + b[k]*tx*(1-ty) + c[k]*(1-tx)*ty + d[k]*tx*ty
	}
	return out
}
