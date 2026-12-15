package puzzle

import (
	"math"

	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/puzzle/jsrt"
)

// Rgb is a colour with channels nominally 0..255. Mixed colours keep their
// fractions; they are rounded when stored in a Raster.
type Rgb [3]float64

// Colours used throughout the drawing code.
var (
	white = Rgb{255, 255, 255}
	black = Rgb{0, 0, 0}
)

// hsl converts h (degrees), s and l (0..1) to RGB, rounding like Math.round.
func hsl(h, s, l float64) Rgb {
	hue := (math.Mod(math.Mod(h, 360)+360, 360)) / 360
	var q float64
	if l < 0.5 {
		q = l * (1 + s)
	} else {
		q = l + s - l*s
	}
	p := 2*l - q
	channel := func(offset float64) float64 {
		t := hue + offset
		if t < 0 {
			t++
		}
		if t > 1 {
			t--
		}
		var v float64
		switch {
		case t < 1.0/6:
			v = p + (q-p)*6*t
		case t < 1.0/2:
			v = q
		case t < 2.0/3:
			v = p + (q-p)*(2.0/3-t)*6
		default:
			v = p
		}
		return jsrt.Round(v * 255)
	}
	return Rgb{channel(1.0 / 3), channel(0), channel(-1.0 / 3)}
}

// mix interpolates from a to b.
func mix(a, b Rgb, amount float64) Rgb {
	return Rgb{
		a[0] + (b[0]-a[0])*amount,
		a[1] + (b[1]-a[1])*amount,
		a[2] + (b[2]-a[2])*amount,
	}
}

func lighter(c Rgb, amount float64) Rgb { return mix(c, white, amount) }
func darker(c Rgb, amount float64) Rgb  { return mix(c, black, amount) }
