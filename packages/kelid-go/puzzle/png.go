package puzzle

import (
	"bytes"
	"compress/zlib"
	"encoding/base64"
	"encoding/binary"
	"hash/crc32"
	"math"
	"sync"

	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/puzzle/jsrt"
)

var pngSignature = []byte{0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a}

// Palette: a 6 x 7 x 6 colour cube (252 entries), mapped with ordered dithering.
const (
	levelsR = 6
	levelsG = 7
	levelsB = 6
)

// bayer is the 4x4 ordered-dither matrix.
var bayer = [16]int{0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5}

// paletteTables are built once, from the exact reference formulas.
var paletteTables = sync.OnceValue(buildPaletteTables)

type paletteData struct {
	plte []byte
	// snap[bias][channel][value] is the palette level (0..255) a value snaps
	// to; bias 0..15 are the dither steps, 16 is the undithered 0.5.
	snap [17][3][256]uint8
	// index[channel][value] is the palette index of an already snapped value.
	index [3][256]uint8
}

func buildPaletteTables() *paletteData {
	d := &paletteData{}
	levels := [3]int{levelsR, levelsG, levelsB}
	for r := 0; r < levelsR; r++ {
		for g := 0; g < levelsG; g++ {
			for b := 0; b < levelsB; b++ {
				d.plte = append(d.plte,
					byte(jsrt.Round(float64(r*255)/float64(levelsR-1))),
					byte(jsrt.Round(float64(g*255)/float64(levelsG-1))),
					byte(jsrt.Round(float64(b*255)/float64(levelsB-1))))
			}
		}
	}
	for bias := 0; bias <= 16; bias++ {
		amount := 0.5
		if bias < 16 {
			amount = (float64(bayer[bias]) + 0.5) / 16
		}
		for ch := 0; ch < 3; ch++ {
			step := 255 / float64(levels[ch]-1)
			for v := 0; v < 256; v++ {
				idx := math.Min(float64(levels[ch]-1), math.Max(0, math.Floor((float64(v)+amount*step)/step)))
				d.snap[bias][ch][v] = uint8(jsrt.Round(idx * step))
			}
		}
	}
	for ch := 0; ch < 3; ch++ {
		for v := 0; v < 256; v++ {
			d.index[ch][v] = uint8(jsrt.Round(float64(v) / 255 * float64(levels[ch]-1)))
		}
	}
	return d
}

// snapToPalette snaps the (opaque) raster to the palette colours in place,
// with 4x4 ordered dithering so smooth gradients keep their look and the file
// stays small. Idempotent on already snapped pixels.
func snapToPalette(r *Raster, dither bool, phase int) {
	p := paletteTables()
	for y := 0; y < r.Height; y++ {
		for x := 0; x < r.Width; x++ {
			pos := 16
			if dither {
				pos = ((y&3)*4 + (x & 3) + phase) & 15
			}
			at := (y*r.Width + x) * 4
			r.Data[at] = p.snap[pos][0][r.Data[at]]
			r.Data[at+1] = p.snap[pos][1][r.Data[at+1]]
			r.Data[at+2] = p.snap[pos][2][r.Data[at+2]]
		}
	}
}

// pngChunk appends one chunk (length, type, data, CRC) to dst.
func pngChunk(dst []byte, kind string, data []byte) []byte {
	dst = binary.BigEndian.AppendUint32(dst, uint32(len(data)))
	start := len(dst)
	dst = append(dst, kind...)
	dst = append(dst, data...)
	return binary.BigEndian.AppendUint32(dst, crc32.ChecksumIEEE(dst[start:]))
}

func pngHeader(dst []byte, width, height int, colorType byte) []byte {
	var ihdr [13]byte
	binary.BigEndian.PutUint32(ihdr[0:], uint32(width))
	binary.BigEndian.PutUint32(ihdr[4:], uint32(height))
	ihdr[8], ihdr[9] = 8, colorType
	return pngChunk(dst, "IHDR", ihdr[:])
}

// zlibWriters pools the (large) deflate state.
var zlibWriters = sync.Pool{New: func() any {
	w, _ := zlib.NewWriterLevel(nil, 6)
	return w
}}

func deflate(raw []byte) []byte {
	var buf bytes.Buffer
	w := zlibWriters.Get().(*zlib.Writer)
	w.Reset(&buf)
	_, _ = w.Write(raw) // writes to a bytes.Buffer cannot fail
	_ = w.Close()
	zlibWriters.Put(w)
	return buf.Bytes()
}

// filterRGBA applies, per row, the PNG filter (none, sub, up or paeth) with
// the smallest sum of absolute values, preferring the lower filter number on
// a tie, exactly like the reference encoder.
func filterRGBA(raw []uint8, rowBytes, height int) []byte {
	const bpp = 4
	out := make([]byte, (rowBytes+1)*height)
	var cand [4][]byte
	for f := range cand {
		cand[f] = make([]byte, rowBytes)
	}
	for row := 0; row < height; row++ {
		base := row * rowBytes
		var scores [4]int
		for i := 0; i < rowBytes; i++ {
			x := int(raw[base+i])
			var a, b, c int
			if i >= bpp {
				a = int(raw[base+i-bpp])
			}
			if row > 0 {
				b = int(raw[base-rowBytes+i])
				if i >= bpp {
					c = int(raw[base-rowBytes+i-bpp])
				}
			}
			p := a + b - c
			pa, pb, pc := abs(p-a), abs(p-b), abs(p-c)
			paeth := c
			if pa <= pb && pa <= pc {
				paeth = a
			} else if pb <= pc {
				paeth = b
			}
			preds := [4]int{0, a, b, paeth}
			for f, pred := range preds {
				v := byte(x - pred)
				cand[f][i] = v
				if v < 128 {
					scores[f] += int(v)
				} else {
					scores[f] += 256 - int(v)
				}
			}
		}
		best := 0
		for f := 1; f < 4; f++ {
			if scores[f] < scores[best] {
				best = f
			}
		}
		out[row*(rowBytes+1)] = [4]byte{0, 1, 2, 4}[best]
		copy(out[row*(rowBytes+1)+1:], cand[best])
	}
	return out
}

func abs(v int) int {
	if v < 0 {
		return -v
	}
	return v
}

// encodeRgbaPng is a truecolour + alpha PNG (used for the small transparent
// puzzle piece).
func encodeRgbaPng(r *Raster) []byte {
	filtered := filterRGBA(r.Data, r.Width*4, r.Height)
	out := append([]byte(nil), pngSignature...)
	out = pngHeader(out, r.Width, r.Height, 6)
	out = pngChunk(out, "IDAT", deflate(filtered))
	return pngChunk(out, "IEND", nil)
}

// encodeIndexedPng is an indexed-colour PNG of an opaque raster (palette
// cube; call snapToPalette first). Palette indices gain nothing from
// arithmetic filters, so every row uses filter 0.
func encodeIndexedPng(r *Raster) []byte {
	p := paletteTables()
	raw := make([]byte, (r.Width+1)*r.Height)
	for y := 0; y < r.Height; y++ {
		line := raw[y*(r.Width+1):]
		line[0] = 0
		src := r.Data[y*r.Width*4:]
		for x := 0; x < r.Width; x++ {
			line[x+1] = p.index[0][src[x*4]]*levelsG*levelsB +
				p.index[1][src[x*4+1]]*levelsB +
				p.index[2][src[x*4+2]]
		}
	}
	out := append([]byte(nil), pngSignature...)
	out = pngHeader(out, r.Width, r.Height, 3)
	out = pngChunk(out, "PLTE", p.plte)
	out = pngChunk(out, "IDAT", deflate(raw))
	return pngChunk(out, "IEND", nil)
}

// DataURL is the data: URL of a PNG, as the widget expects it.
func DataURL(png []byte) string {
	return "data:image/png;base64," + base64.StdEncoding.EncodeToString(png)
}
