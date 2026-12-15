// Package jsrt reproduces the exact semantics of the JavaScript runtime
// functions the Kelid reference implementation (Node.js) relies on, so that
// pictures and verdicts are identical to the reference bit for bit: Math.round,
// Math.hypot, Math.sin/cos (fdlibm), Uint8ClampedArray stores, toFixed and
// String.prototype.toLowerCase.
package jsrt

import (
	"math"
	"math/big"
)

// Round is JavaScript Math.round: the nearest integer, ties toward +Inf.
// (math.Round rounds ties away from zero; floor(x+0.5) is wrong for
// 0.49999999999999994, so the fraction is compared instead.)
func Round(x float64) float64 {
	f := math.Floor(x)
	if x-f >= 0.5 {
		return f + 1
	}
	return f
}

// Byte is a Uint8ClampedArray store: NaN is 0, the value is clamped to
// 0..255 and ties round to even.
func Byte(x float64) uint8 {
	if !(x > 0) {
		return 0
	}
	if x >= 255 {
		return 255
	}
	return uint8(math.RoundToEven(x))
}

// Hypot is V8's two-argument Math.hypot: scale by the larger magnitude, Kahan
// sum of the squares, square root, scale back. The C library hypot can differ
// in the last bit, which would flip a comparison that sits on a limit.
func Hypot(a, b float64) float64 {
	if math.IsNaN(a) || math.IsNaN(b) {
		// An infinite argument wins over NaN, as in the specification.
		if math.IsInf(a, 0) || math.IsInf(b, 0) {
			return math.Inf(1)
		}
		return math.NaN()
	}
	a, b = math.Abs(a), math.Abs(b)
	maxAbs := math.Max(a, b)
	if math.IsInf(maxAbs, 1) {
		return maxAbs
	}
	if maxAbs == 0 {
		return 0
	}
	var sum, compensation float64
	for _, v := range [2]float64{a, b} {
		n := v / maxAbs
		summand := n*n - compensation
		preliminary := sum + summand
		compensation = (preliminary - sum) - summand
		sum = preliminary
	}
	return math.Sqrt(sum) * maxAbs
}

// Cube is x**3 correctly rounded (the C library and V8 agree on it; Go's
// math.Pow multiplies mantissas and can be off by one ulp).
func Cube(x float64) float64 {
	sq := x * x
	sqErr := math.FMA(x, x, -sq)
	r := sq * x
	rErr := math.FMA(sq, x, -r) + sqErr*x
	return r + rErr
}

// Pow is Math.pow for the exponents the drawing code uses.
func Pow(x, y float64) float64 {
	switch y {
	case 1:
		return x
	case 2:
		return x * x
	case 3:
		return Cube(x)
	}
	return math.Pow(x, y)
}

// ToFixed3 is Number(x.toFixed(3)) for x >= 0: JavaScript rounds the exact
// decimal expansion of x half up (strconv rounds half to even).
func ToFixed3(x float64) float64 {
	r := new(big.Rat)
	if r.SetFloat64(x) == nil {
		return x
	}
	r.Mul(r, big.NewRat(1000, 1))
	r.Add(r, big.NewRat(1, 2))
	n := new(big.Int).Div(r.Num(), r.Denom()) // floor for the positive values used here
	f, _ := new(big.Float).SetInt(n).Float64()
	return f / 1000
}
