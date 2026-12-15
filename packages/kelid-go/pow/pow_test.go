package pow_test

import (
	"testing"

	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/pow"
)

func TestSolveCheckAndSign(t *testing.T) {
	salt := "abc.123.def"
	for _, n := range []int64{0, 1, 77, 300} {
		challenge := pow.Digest(salt, n)
		got, ok := pow.Solve(salt, challenge, 300)
		if !ok || !pow.Check(salt, challenge, 300, float64(got)) {
			t.Fatalf("n=%d: solve %d %v", n, got, ok)
		}
	}
	c := pow.Digest(salt, 5)
	for _, bad := range []float64{-1, 1.5, 6, 1e300} {
		if bad != 5 && pow.Check(salt, c, 300, bad) && bad != 0 {
			// 6 etc hash differently; only the exact secret passes
			t.Errorf("%v accepted", bad)
		}
	}
	if pow.Check(salt, c, 300, 301) {
		t.Error("a number beyond maxNumber passed")
	}
	secret := []byte("0123456789abcdef")
	if pow.Sign(secret, salt, c, 300) == pow.Sign(secret, salt, c, 301) {
		t.Error("the signature does not cover maxNumber")
	}
}
