package puzzle

import (
	"math"

	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/puzzle/jsrt"
)

// drawPolygons fills polygons into r through a tight, clipped frame (cheap for
// small shapes).
func drawPolygons(r *Raster, contours [][]Point, color Rgb, opacity float64) {
	drawPolygonsWith(r, contours, color, nil, opacity)
}

func drawPolygonsWith(r *Raster, contours [][]Point, color Rgb, colorAt func(x, y int) Rgb, opacity float64) {
	minX, minY := math.Inf(1), math.Inf(1)
	maxX, maxY := math.Inf(-1), math.Inf(-1)
	for _, contour := range contours {
		for _, p := range contour {
			minX, minY = math.Min(minX, p.X), math.Min(minY, p.Y)
			maxX, maxY = math.Max(maxX, p.X), math.Max(maxY, p.Y)
		}
	}
	if math.IsInf(minX, 0) || math.IsNaN(minX) || math.IsNaN(minY) || math.IsNaN(maxX) || math.IsNaN(maxY) {
		return
	}
	x0 := math.Max(0, math.Floor(minX)-1)
	y0 := math.Max(0, math.Floor(minY)-1)
	x1 := math.Min(float64(r.Width), math.Ceil(maxX)+1)
	y1 := math.Min(float64(r.Height), math.Ceil(maxY)+1)
	if x1 <= x0 || y1 <= y0 {
		return
	}
	f := Frame{X0: int(x0), Y0: int(y0), Width: int(x1 - x0), Height: int(y1 - y0)}
	r.paint(fillPolygons(contours, f), color, colorAt, opacity)
}

// polygon draws one polygon.
func polygon(r *Raster, pts []Point, color Rgb, opacity float64) {
	drawPolygons(r, [][]Point{pts}, color, opacity)
}

// drawLine draws a straight anti-aliased line of width pixels, walked along
// its major axis (much cheaper than filling a thin rotated rectangle through
// a frame as large as the picture).
func drawLine(r *Raster, from, to Point, width float64, color Rgb, opacity float64) {
	dx, dy := to.X-from.X, to.Y-from.Y
	horizontal := math.Abs(dx) >= math.Abs(dy)
	major, minorD := dy, dx
	majorFrom, minorFrom := from.Y, from.X
	if horizontal {
		major, minorD = dx, dy
		majorFrom, minorFrom = from.X, from.Y
	}
	if math.Abs(major) < 1 {
		return
	}
	slope := minorD / major
	// Distance across the line is the minor-axis distance times cos(angle).
	scale := 1 / math.Sqrt(1+slope*slope)
	half := width/2 + 0.5
	steps := int(math.Abs(jsrt.Round(major)))
	stepSign := 1.0
	if major < 0 {
		stepSign = -1
	}
	reach := int(math.Ceil(half / scale))
	cr, cg, cb := color[0], color[1], color[2]
	for step := 0; step <= steps; step++ {
		fs := float64(step)
		major0 := majorFrom + fs*stepSign
		centre := minorFrom + fs*stepSign*slope
		rc := int(jsrt.Round(centre))
		for offset := -reach; offset <= reach; offset++ {
			minor := rc + offset
			coverage := math.Min(1, half-math.Abs(float64(minor)-centre)*scale) * opacity
			if coverage <= 0 {
				continue
			}
			var x, y int
			if horizontal {
				x, y = int(jsrt.Round(major0)), minor
			} else {
				x, y = minor, int(jsrt.Round(major0))
			}
			if x < 0 || y < 0 || x >= r.Width || y >= r.Height {
				continue
			}
			at := (y*r.Width + x) * 4
			r.Data[at] = jsrt.Byte(float64(r.Data[at])*(1-coverage) + cr*coverage)
			r.Data[at+1] = jsrt.Byte(float64(r.Data[at+1])*(1-coverage) + cg*coverage)
			r.Data[at+2] = jsrt.Byte(float64(r.Data[at+2])*(1-coverage) + cb*coverage)
		}
	}
}

// fillRows fills rows y0..y1 with a colour that depends on the progress 0..1
// down the band.
func fillRows(r *Raster, y0, y1 float64, colorAt func(t float64) Rgb) {
	from := int(math.Max(0, math.Floor(y0)))
	to := int(math.Min(float64(r.Height), math.Ceil(y1)))
	for y := from; y < to; y++ {
		c := colorAt((float64(y) - y0) / math.Max(1, y1-y0))
		cr, cg, cb := jsrt.Byte(c[0]), jsrt.Byte(c[1]), jsrt.Byte(c[2])
		for x := 0; x < r.Width; x++ {
			at := (y*r.Width + x) * 4
			r.Data[at], r.Data[at+1], r.Data[at+2], r.Data[at+3] = cr, cg, cb, 255
		}
	}
}

// rect is an axis-aligned rectangle (cheap: no anti-aliasing, used for
// windows and stripes).
func rect(r *Raster, x, y, width, height float64, color Rgb, opacity float64) {
	x0 := int(math.Max(0, jsrt.Round(x)))
	y0 := int(math.Max(0, jsrt.Round(y)))
	x1 := int(math.Min(float64(r.Width), jsrt.Round(x+width)))
	y1 := int(math.Min(float64(r.Height), jsrt.Round(y+height)))
	for py := y0; py < y1; py++ {
		for px := x0; px < x1; px++ {
			at := (py*r.Width + px) * 4
			r.Data[at] = jsrt.Byte(float64(r.Data[at])*(1-opacity) + color[0]*opacity)
			r.Data[at+1] = jsrt.Byte(float64(r.Data[at+1])*(1-opacity) + color[1]*opacity)
			r.Data[at+2] = jsrt.Byte(float64(r.Data[at+2])*(1-opacity) + color[2]*opacity)
			r.Data[at+3] = 255
		}
	}
}

// disc draws a filled circle.
func disc(r *Raster, x, y, radius float64, color Rgb, opacity float64) {
	segments := 20
	if radius > 20 {
		segments = 40
	}
	polygon(r, circlePoints(x, y, radius, segments), color, opacity)
}
