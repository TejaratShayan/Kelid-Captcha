// Package pow is the proof of work of Kelid (ALTCHA-style SHA-256), a port of
// packages/kelid/src/pow.ts. The browser must find the secret integer n in
// [0, MaxNumber] whose digest SHA-256(salt + decimal(n)) equals the challenge.
// The server signs the parameters (HMAC) and stores them, so a client cannot
// choose an easier problem. The expected work is MaxNumber/2 hashes; it only
// slows scripted floods and is not a security boundary on its own.
package pow

import (
	"crypto/hmac"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"math"
	"strconv"
)

// Algorithm is the only algorithm.
const Algorithm = "SHA-256"

// HardMax is the largest accepted difficulty (the largest secret number).
const HardMax = 50_000_000

// AdaptiveMax bounds the adaptive (risk-scaled) work: about 2.5M hashes
// expected, a few seconds on a slow phone.
const AdaptiveMax = 5_000_000

// Digest is the lowercase hex SHA-256 of salt + decimal(n): the value a
// challenge commits to.
func Digest(salt string, n int64) string {
	sum := sha256.Sum256([]byte(salt + strconv.FormatInt(n, 10)))
	return hex.EncodeToString(sum[:])
}

// Sign is the server HMAC over the parameters of a challenge.
func Sign(secret []byte, salt, challenge string, maxNumber int64) string {
	m := hmac.New(sha256.New, secret)
	m.Write([]byte(Algorithm + "." + salt + "." + challenge + "." + strconv.FormatInt(maxNumber, 10)))
	return hex.EncodeToString(m.Sum(nil))
}

// Check reports whether number is the secret of the challenge. number comes
// from the client; anything that is not an integer in [0, maxNumber] fails.
func Check(salt, challenge string, maxNumber int64, number float64) bool {
	if math.IsNaN(number) || math.IsInf(number, 0) || number != math.Floor(number) || number < 0 || number > float64(maxNumber) {
		return false
	}
	return subtle.ConstantTimeCompare([]byte(Digest(salt, int64(number))), []byte(challenge)) == 1
}

// Solve brute-forces the secret (reference solver: tests and headless
// clients). It reports false when no number up to maxNumber matches.
func Solve(salt, challenge string, maxNumber int64) (int64, bool) {
	for n := int64(0); n <= maxNumber; n++ {
		if Digest(salt, n) == challenge {
			return n, true
		}
	}
	return 0, false
}
