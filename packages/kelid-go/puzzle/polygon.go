package puzzle

import (
	"math"

	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/puzzle/jsrt"
	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/wire"
)

// Point is a position in image pixels.
type Point = wire.Point

// subRows is the vertical resolution of the polygon fill.
const subRows = 4

func jsSin(x float64) float64 { return jsrt.Sin(x) }
func jsCos(x float64) float64 { return jsrt.Cos(x) }

// crossing is where a contour edge crosses a sub-row.
type crossing struct {
	x   float64
	dir int
}

// fillPolygons is an anti-aliased polygon fill (exact horizontal coverage, 4
// sub-rows vertically) with the non-zero winding rule, so overlapping glyph
// contours and self-intersecting stars fill as expected. The frame is in
// absolute coordinates.
func fillPolygons(contours [][]Point, f Frame) *Mask {
	mask := newMask(f.X0, f.Y0, f.Width, f.Height)
	if f.Width <= 0 || f.Height <= 0 {
		return mask
	}
	coverage := make([]float32, f.Width)
	var crossings []crossing
	for row := 0; row < f.Height; row++ {
		clear(coverage)
		for sub := 0; sub < subRows; sub++ {
			y := float64(f.Y0) + float64(row) + (float64(sub)+0.5)/subRows
			crossings = crossings[:0]
			for _, contour := range contours {
				n := len(contour)
				for i := 0; i < n; i++ {
					p, q := contour[i], contour[(i+1)%n]
					if (p.Y <= y && q.Y > y) || (q.Y <= y && p.Y > y) {
						dir := -1
						if q.Y > p.Y {
							dir = 1
						}
						crossings = append(crossings, crossing{p.X + ((y-p.Y)*(q.X-p.X))/(q.Y-p.Y), dir})
					}
				}
			}
			sortCrossings(crossings)
			winding := 0
			for i := 0; i < len(crossings)-1; i++ {
				winding += crossings[i].dir
				if winding == 0 {
					continue
				}
				from := crossings[i].x - float64(f.X0)
				to := crossings[i+1].x - float64(f.X0)
				first := int(math.Max(0, math.Floor(from)))
				last := int(math.Min(float64(f.Width-1), math.Floor(to)))
				for px := first; px <= last; px++ {
					overlap := math.Min(to, float64(px+1)) - math.Max(from, float64(px))
					if overlap > 0 {
						coverage[px] = float32(float64(coverage[px]) + overlap/subRows)
					}
				}
			}
		}
		out := mask.Data[row*f.Width : (row+1)*f.Width]
		for px, c := range coverage {
			out[px] = float32(math.Min(1, float64(c)))
		}
	}
	return mask
}

// sortCrossings is a stable insertion sort by x (the lists are tiny; a stable
// sort keeps equal crossings in contour order like Array.prototype.sort).
func sortCrossings(c []crossing) {
	for i := 1; i < len(c); i++ {
		v := c[i]
		j := i - 1
		for ; j >= 0 && c[j].x > v.x; j-- {
			c[j+1] = c[j]
		}
		c[j+1] = v
	}
}

// smoothNoise is smooth value noise in [0, 1] (bilinear lattice with
// smoothstep), one value per pixel.
func smoothNoise(rng *Rng, width, height int, cell float64) []float32 {
	gw := int(math.Ceil(float64(width)/cell)) + 2
	gh := int(math.Ceil(float64(height)/cell)) + 2
	lattice := make([]float32, gw*gh)
	for i := range lattice {
		lattice[i] = float32(rng.Float())
	}
	out := make([]float32, width*height)
	for y := 0; y < height; y++ {
		fy := float64(y) / cell
		gy := math.Floor(fy)
		ty := fy - gy
		sy := ty * ty * (3 - 2*ty)
		iy := int(gy)
		for x := 0; x < width; x++ {
			fx := float64(x) / cell
			gx := math.Floor(fx)
			tx := fx - gx
			sx := tx * tx * (3 - 2*tx)
			ix := int(gx)
			a := float64(lattice[iy*gw+ix])
			b := float64(lattice[iy*gw+ix+1])
			c := float64(lattice[(iy+1)*gw+ix])
			d := float64(lattice[(iy+1)*gw+ix+1])
			out[y*width+x] = float32(a + (b-a)*sx + (c-a)*sy + (a-b-c+d)*sx*sy)
		}
	}
	return out
}

// circlePoints is a circle polygon (used for tabs, discs, rings).
func circlePoints(cx, cy, radius float64, segments int) []Point {
	points := make([]Point, segments)
	for i := range points {
		angle := (float64(i) / float64(segments)) * math.Pi * 2
		points[i] = Point{X: cx + jsCos(angle)*radius, Y: cy + jsSin(angle)*radius}
	}
	return points
}

// place rotates and scales a polygon around the origin, then moves it to
// (cx, cy).
func place(points []Point, cx, cy, angle, scale float64) []Point {
	cos := jsCos(angle) * scale
	sin := jsSin(angle) * scale
	out := make([]Point, len(points))
	for i, p := range points {
		out[i] = Point{X: cx + p.X*cos - p.Y*sin, Y: cy + p.X*sin + p.Y*cos}
	}
	return out
}
