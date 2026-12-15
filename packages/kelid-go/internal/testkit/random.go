// Package testkit holds the test doubles shared by the Kelid test suites: the
// seeded random source that is the twin of the one used to make the golden
// vectors, a recording store, puzzles with a known answer and human-looking
// solutions. It is internal and only imported by tests.
package testkit

import (
	"math"
	"sync"
)

// Mulberry is a mulberry32 stream, the twin of the seeded crypto replacement in
// packages/kelid-php/tools/vectors-gate.mjs: equal seeds give the very same
// challenge ids, salts, proof-of-work secrets and type choices as the reference.
type Mulberry struct {
	mu    sync.Mutex
	state uint32
}

// NewMulberry starts a stream.
func NewMulberry(seed uint32) *Mulberry { return &Mulberry{state: seed} }

// Reseed restarts the stream (the vectors do this after a configuration error).
func (m *Mulberry) Reseed(seed uint32) {
	m.mu.Lock()
	m.state = seed
	m.mu.Unlock()
}

func (m *Mulberry) next() float64 {
	m.state += 0x6d2b79f5
	t := m.state
	t = (t ^ t>>15) * (t | 1)
	t ^= t + (t^t>>7)*(t|61)
	return float64(t^t>>14) / 4294967296
}

// Bytes implements kelid.Random.
func (m *Mulberry) Bytes(n int) []byte {
	m.mu.Lock()
	defer m.mu.Unlock()
	out := make([]byte, n)
	for i := range out {
		out[i] = byte(math.Floor(m.next() * 256))
	}
	return out
}

// Int implements kelid.Random: uniform in [lo, hi) with the reference rejection rule.
func (m *Mulberry) Int(lo, hi int) int {
	m.mu.Lock()
	defer m.mu.Unlock()
	span := uint64(hi - lo)
	limit := (uint64(1) << 32) / span * span
	for {
		v := uint64(math.Floor(m.next() * 4294967296))
		if v < limit {
			return lo + int(v%span)
		}
	}
}
