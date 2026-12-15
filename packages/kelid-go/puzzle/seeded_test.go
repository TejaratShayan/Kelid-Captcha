package puzzle

// mulberry is the deterministic generator of the reference fixtures
// (tools/lib/seeded-rng.mjs): mulberry32, with xorshift noise seeded from it.
type mulberry struct{ a uint32 }

func newMulberry(seed uint32) *mulberry { return &mulberry{a: seed} }

func (m *mulberry) uint32() uint32 {
	m.a += 0x6d2b79f5
	t := (m.a ^ (m.a >> 15)) * (1 | m.a)
	t = (t + (t^(t>>7))*(61|t)) ^ t
	return t ^ (t >> 14)
}

func (m *mulberry) noiseSeed() uint32 { return m.uint32() }
