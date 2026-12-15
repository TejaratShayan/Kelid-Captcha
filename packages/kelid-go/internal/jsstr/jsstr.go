// Package jsstr reproduces the JavaScript string semantics the reference
// implementation relies on, because several limits and storage keys must be
// derived identically by every Kelid server sharing a store: lengths in UTF-16
// code units, String.prototype.trim, toLowerCase (including the Final_Sigma
// rule and U+0130) and NFKC normalisation.
package jsstr

import (
	"strings"
	"unicode"
	"unicode/utf8"

	"golang.org/x/text/unicode/norm"
)

// Len16 is String.prototype.length: code points outside the BMP count twice
// and every invalid UTF-8 byte counts once (it becomes U+FFFD).
func Len16(s string) int {
	n := 0
	for _, r := range s {
		if r >= 0x10000 {
			n += 2
		} else {
			n++
		}
	}
	return n
}

// Slice16 is s.slice(0, units). A surrogate pair cut in half becomes U+FFFD,
// which is what a lone surrogate turns into when JavaScript hashes a string as
// UTF-8.
func Slice16(s string, units int) string {
	if units < 0 {
		units = 0
	}
	if len(s) <= units && utf8.ValidString(s) {
		return s
	}
	var b strings.Builder
	used := 0
	for _, r := range s {
		w := 1
		if r >= 0x10000 {
			w = 2
		}
		if used+w > units {
			if w == 2 && used < units {
				b.WriteRune(utf8.RuneError)
			}
			break
		}
		b.WriteRune(r)
		used += w
	}
	return b.String()
}

// isJSSpace reports whether r is white space or a line terminator for
// String.prototype.trim (ECMAScript WhiteSpace and LineTerminator).
func isJSSpace(r rune) bool {
	switch r {
	case '\t', '\n', '\v', '\f', '\r', ' ', 0xA0, 0x1680, 0x2028, 0x2029, 0x202F, 0x205F, 0x3000, 0xFEFF:
		return true
	}
	return r >= 0x2000 && r <= 0x200A
}

// Trim is String.prototype.trim.
func Trim(s string) string { return strings.TrimFunc(s, isJSSpace) }

func isCased(r rune) bool {
	return unicode.IsUpper(r) || unicode.IsLower(r) || unicode.IsTitle(r) ||
		unicode.Is(unicode.Other_Lowercase, r) || unicode.Is(unicode.Other_Uppercase, r)
}

func isCaseIgnorable(r rune) bool {
	switch r {
	case '\'', '.', ':', 0xB7, 0x387, 0x55F, 0x5F4, 0x2018, 0x2019, 0x2024, 0x2027, 0xFE13, 0xFE52, 0xFE55, 0xFF07, 0xFF0E, 0xFF1A:
		return true
	}
	return unicode.In(r, unicode.Mn, unicode.Me, unicode.Cf, unicode.Lm, unicode.Sk)
}

// casedBeside reports whether a cased letter lies before (step -1) or after
// (step +1) position at, skipping case-ignorable characters.
func casedBeside(rs []rune, at, step int) bool {
	for i := at + step; i >= 0 && i < len(rs); i += step {
		if isCased(rs[i]) {
			return true
		}
		if !isCaseIgnorable(rs[i]) {
			return false
		}
	}
	return false
}

// Lower is String.prototype.toLowerCase: the full Unicode mapping, so U+0130
// becomes "i" plus a combining dot, and a capital sigma at the end of a word
// becomes the final sigma.
func Lower(s string) string {
	ascii := true
	for i := 0; i < len(s); i++ {
		if s[i] >= utf8.RuneSelf {
			ascii = false
			break
		}
	}
	if ascii {
		return strings.ToLower(s)
	}
	rs := []rune(s)
	var b strings.Builder
	b.Grow(len(s))
	for i, r := range rs {
		switch r {
		case 0x130:
			b.WriteString("i̇")
		case 0x3A3:
			if casedBeside(rs, i, -1) && !casedBeside(rs, i, 1) {
				b.WriteRune(0x3C2)
			} else {
				b.WriteRune(0x3C3)
			}
		default:
			b.WriteRune(unicode.ToLower(r))
		}
	}
	return b.String()
}

// Canonical is value.normalize('NFKC').trim().toLowerCase(): the form in which
// attacker-chosen account names and subjects are used as counter keys, so that
// respelling a name cannot dodge its own failure window.
func Canonical(s string) string { return Lower(Trim(norm.NFKC.String(s))) }
