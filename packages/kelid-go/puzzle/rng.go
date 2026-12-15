package puzzle

import (
	"crypto/rand"
	"encoding/binary"
	"math"
)

// poolBytes is how much CSPRNG output one Rng draws at a time.
const poolBytes = 1024

// source feeds an Rng. Production uses the CSPRNG (cryptoSource); tests inject
// a deterministic generator so the output can be compared with the reference
// implementation's golden vectors. It is deliberately unexported: nothing
// outside this package can make a puzzle predictable.
type source interface {
	// uint32 is the next 32 random bits.
	uint32() uint32
	// noiseSeed seeds the texture-grain generator (see Rng.pixelNoise).
	noiseSeed() uint32
}

// cryptoSource draws from crypto/rand through a small pool (cheap per value).
type cryptoSource struct {
	pool [poolBytes]byte
	at   int
}

func newCryptoSource() *cryptoSource {
	s := &cryptoSource{}
	_, _ = rand.Read(s.pool[:]) // never fails since Go 1.24 (fatal error instead)
	return s
}

func (s *cryptoSource) uint32() uint32 {
	if s.at+4 > len(s.pool) {
		_, _ = rand.Read(s.pool[:])
		s.at = 0
	}
	v := binary.BigEndian.Uint32(s.pool[s.at:])
	s.at += 4
	return v
}

func (s *cryptoSource) noiseSeed() uint32 {
	var b [4]byte
	_, _ = rand.Read(b[:])
	return binary.BigEndian.Uint32(b[:])
}

// Rng is the random source of one puzzle. Every layout decision (positions,
// colours, shapes, rotation, decoys, the answer itself) is drawn from the
// CSPRNG, so nothing about a puzzle is predictable from another one. An Rng is
// not safe for concurrent use; a puzzle owns one.
type Rng struct {
	src     source
	style   *Style
	custom  *customPainters
	prompts *promptBook
}

// customPainters are extra or replacement background painters.
type customPainters struct {
	painters []Painter
	replace  bool
}

// newRng returns an Rng over src for the given style (nil: DefaultStyle).
func newRng(src source, style *Style, custom *customPainters, prompts *promptBook) *Rng {
	if style == nil {
		style = &DefaultStyle
	}
	return &Rng{src: src, style: style, custom: custom, prompts: prompts}
}

// Style is the look of this installation.
func (r *Rng) Style() *Style { return r.style }

// Float is a uniform float in [0, 1) with 32 bits of resolution.
func (r *Rng) Float() float64 { return float64(r.src.uint32()) / 4294967296 }

// Between is a uniform float in [lo, hi).
func (r *Rng) Between(lo, hi float64) float64 { return lo + r.Float()*(hi-lo) }

// Int is a uniform integer in [lo, hi] (inclusive).
func (r *Rng) Int(lo, hi int) int {
	return lo + int(math.Floor(r.Float()*float64(hi-lo+1)))
}

// Chance is true with the given probability.
func (r *Rng) Chance(probability float64) bool { return r.Float() < probability }

// Range is a uniform float in a range.
func (r *Rng) Range(v Range) float64 { return r.Between(v[0], v[1]) }

// pixelNoise returns a fast deterministic xorshift32 stream seeded from the
// source: texture grain only, never layout or answer.
func (r *Rng) pixelNoise() noise {
	state := r.src.noiseSeed()
	if state == 0 {
		state = 0x9e3779b9
	}
	return noise{state: state}
}

// noise is the xorshift32 grain generator.
type noise struct{ state uint32 }

// next is the next value in [0, 1).
func (n *noise) next() float64 {
	s := n.state
	s ^= s << 13
	s ^= s >> 17
	s ^= s << 5
	n.state = s
	return float64(s) / 4294967296
}

// pick returns a random element (items must not be empty).
func pick[T any](r *Rng, items []T) T {
	return items[int(math.Floor(r.Float()*float64(len(items))))]
}

// shuffle is a Fisher-Yates shuffle into a new slice.
func shuffle[T any](r *Rng, items []T) []T {
	out := append([]T(nil), items...)
	for i := len(out) - 1; i > 0; i-- {
		j := r.Int(0, i)
		out[i], out[j] = out[j], out[i]
	}
	return out
}
