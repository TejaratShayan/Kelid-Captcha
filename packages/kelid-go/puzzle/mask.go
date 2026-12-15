package puzzle

import "math"

// Frame is a rectangle in absolute pixel coordinates.
type Frame struct {
	X0, Y0, Width, Height int
}

// Mask is a coverage mask (0..1 per pixel) over a rectangular frame whose
// origin is X0, Y0. Every value is stored with single precision, exactly like
// the Float32Array of the reference implementation.
type Mask struct {
	X0, Y0, Width, Height int
	Data                  []float32
}

// newMask returns an empty mask over the frame.
func newMask(x0, y0, width, height int) *Mask {
	return &Mask{X0: x0, Y0: y0, Width: width, Height: height, Data: make([]float32, width*height)}
}

// like returns an empty mask of the same frame.
func (m *Mask) like() *Mask { return newMask(m.X0, m.Y0, m.Width, m.Height) }

// at is the coverage at an absolute coordinate (0 outside the frame).
func (m *Mask) at(x, y int) float64 {
	lx, ly := x-m.X0, y-m.Y0
	if lx < 0 || ly < 0 || lx >= m.Width || ly >= m.Height {
		return 0
	}
	return float64(m.Data[ly*m.Width+lx])
}

// combine is the per-pixel combination of two masks of the SAME frame.
func (m *Mask) combine(other *Mask, fn func(a, b float64) float64) *Mask {
	out := m.like()
	for i := range out.Data {
		out.Data[i] = float32(fn(float64(m.Data[i]), float64(other.Data[i])))
	}
	return out
}

// union is the per-pixel maximum.
func (m *Mask) union(other *Mask) *Mask {
	out := m.like()
	for i := range out.Data {
		out.Data[i] = float32(math.Max(float64(m.Data[i]), float64(other.Data[i])))
	}
	return out
}

// subtract removes other from m: a * (1 - b).
func (m *Mask) subtract(other *Mask) *Mask {
	out := m.like()
	for i := range out.Data {
		out.Data[i] = float32(float64(m.Data[i]) * (1 - float64(other.Data[i])))
	}
	return out
}

// shifted is the mask moved by whole pixels inside the same frame.
func (m *Mask) shifted(dx, dy int) *Mask {
	out := m.like()
	for y := 0; y < m.Height; y++ {
		sy := y - dy
		if sy < 0 || sy >= m.Height {
			continue
		}
		for x := 0; x < m.Width; x++ {
			sx := x - dx
			if sx >= 0 && sx < m.Width {
				out.Data[y*m.Width+x] = m.Data[sy*m.Width+sx]
			}
		}
	}
	return out
}

// transformed is the mask rotated by angle (radians), scaled by scale and
// optionally mirrored, around the centre of its own frame (same frame size).
// Bilinear resampling followed by crisp, so the edge softness of a
// transformed mask matches an untouched one.
func (m *Mask) transformed(angle, scale float64, mirror bool) *Mask {
	out := m.like()
	w, h := m.Width, m.Height
	cx, cy := float64(w)/2, float64(h)/2
	cos, sin := jsCos(-angle), jsSin(-angle)
	sample := func(x, y int) float64 {
		if x < 0 || y < 0 || x >= w || y >= h {
			return 0
		}
		return float64(m.Data[y*w+x])
	}
	for y := 0; y < h; y++ {
		for x := 0; x < w; x++ {
			vx := (float64(x) + 0.5 - cx) / scale
			vy := (float64(y) + 0.5 - cy) / scale
			sx := vx*cos - vy*sin
			sy := vx*sin + vy*cos
			if mirror {
				sx = -sx
			}
			px := sx + cx - 0.5
			py := sy + cy - 0.5
			fx0, fy0 := math.Floor(px), math.Floor(py)
			x0, y0 := int(fx0), int(fy0)
			fx, fy := px-fx0, py-fy0
			out.Data[y*w+x] = float32(sample(x0, y0)*(1-fx)*(1-fy) +
				sample(x0+1, y0)*fx*(1-fy) +
				sample(x0, y0+1)*(1-fx)*fy +
				sample(x0+1, y0+1)*fx*fy)
		}
	}
	return out.crisp()
}

// crisp sharpens the anti-aliased edge (about 1 pixel wide) so every shape
// has the same edge.
func (m *Mask) crisp() *Mask {
	out := m.like()
	for i, v := range m.Data {
		value := (float64(v)-0.5)*1.5 + 0.5
		switch {
		case value < 0:
			value = 0
		case value > 1:
			value = 1
		}
		out.Data[i] = float32(value)
	}
	return out
}

// overlap is the intersection over union with another mask of the same frame
// size (1 = identical).
func (m *Mask) overlap(other *Mask) float64 {
	var both, either float64
	for i, v := range m.Data {
		a, b := float64(v), float64(other.Data[i])
		both += math.Min(a, b)
		either += math.Max(a, b)
	}
	if either == 0 {
		return 0
	}
	return both / either
}

// blurred is a separable box blur (radius in pixels), used for soft edges and
// shadows.
func (m *Mask) blurred(radius int) *Mask {
	if radius < 1 {
		return m
	}
	w, h := m.Width, m.Height
	span := float64(radius*2 + 1)
	tmp := make([]float32, w*h)
	for y := 0; y < h; y++ {
		row := m.Data[y*w : (y+1)*w]
		for x := 0; x < w; x++ {
			var sum float64
			for sx := max(0, x-radius); sx <= min(w-1, x+radius); sx++ {
				sum += float64(row[sx])
			}
			tmp[y*w+x] = float32(sum / span)
		}
	}
	out := m.like()
	for y := 0; y < h; y++ {
		from, to := max(0, y-radius), min(h-1, y+radius)
		for x := 0; x < w; x++ {
			var sum float64
			for sy := from; sy <= to; sy++ {
				sum += float64(tmp[sy*w+x])
			}
			out.Data[y*w+x] = float32(sum / span)
		}
	}
	return out
}

// box is a pixel rectangle.
type box struct{ x, y, width, height int }

// bounds is the smallest box containing every pixel above threshold, or false
// when empty.
func (m *Mask) bounds(threshold float64) (box, bool) {
	minX, minY, maxX, maxY := m.Width, m.Height, -1, -1
	for y := 0; y < m.Height; y++ {
		for x := 0; x < m.Width; x++ {
			if float64(m.Data[y*m.Width+x]) > threshold {
				minX, maxX = min(minX, x), max(maxX, x)
				minY, maxY = min(minY, y), max(maxY, y)
			}
		}
	}
	if maxX < 0 {
		return box{}, false
	}
	return box{m.X0 + minX, m.Y0 + minY, maxX - minX + 1, maxY - minY + 1}, true
}
