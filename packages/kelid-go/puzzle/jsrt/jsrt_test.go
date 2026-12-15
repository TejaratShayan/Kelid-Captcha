package jsrt

import (
	"math"
	"testing"
)

func TestRoundByteHypot(t *testing.T) {
	for _, c := range [][2]float64{{0.5, 1}, {-0.5, 0}, {-1.5, -1}, {2.5, 3}, {0.49999999999999994, 0}} {
		if got := Round(c[0]); got != c[1] {
			t.Errorf("Round(%v) = %v, want %v", c[0], got, c[1])
		}
	}
	for _, c := range []struct {
		in   float64
		want uint8
	}{{math.NaN(), 0}, {-3, 0}, {300, 255}, {12.5, 12}, {13.5, 14}} {
		if got := Byte(c.in); got != c.want {
			t.Errorf("Byte(%v) = %v, want %v", c.in, got, c.want)
		}
	}
	if got := Hypot(3, 4); got != 5 {
		t.Errorf("Hypot(3, 4) = %v", got)
	}
	if got := Hypot(math.NaN(), math.Inf(1)); !math.IsInf(got, 1) {
		t.Errorf("Hypot(NaN, Inf) = %v, want +Inf", got)
	}
}

func TestToFixed3(t *testing.T) {
	for _, c := range [][2]float64{{0.0625, 0.063}, {0.5, 0.5}, {1.0005, 1}, {0.0004, 0}, {0.1875, 0.188}} {
		if got := ToFixed3(c[0]); math.Abs(got-c[1]) > 1e-12 {
			t.Errorf("ToFixed3(%v) = %v, want %v", c[0], got, c[1])
		}
	}
}

func TestText(t *testing.T) {
	if got := CollapseSpace("  a \t\n b c  "); got != "a b c" {
		t.Errorf("CollapseSpace = %q", got)
	}
	if got := ToLower("İSTANBUL ΟΔΟΣ"); got != "i̇stanbul οδος" {
		t.Errorf("ToLower = %q", got)
	}
}

func TestSinCosAgreeWithMath(t *testing.T) {
	for x := -20.0; x < 20; x += 0.37 {
		if d := math.Abs(Sin(x) - math.Sin(x)); d > 1e-14 {
			t.Fatalf("Sin(%v) differs by %v", x, d)
		}
		if d := math.Abs(Cos(x) - math.Cos(x)); d > 1e-14 {
			t.Fatalf("Cos(%v) differs by %v", x, d)
		}
	}
}
