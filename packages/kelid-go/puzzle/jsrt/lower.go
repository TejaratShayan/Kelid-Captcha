package jsrt

import (
	"strings"
	"unicode"
)

// IsSpace reports whether r is white space or a line terminator to JavaScript
// (what `\s` matches and String.prototype.trim removes).
func IsSpace(r rune) bool {
	switch {
	case r == '\t', r == '\n', r == '\v', r == '\f', r == '\r', r == ' ',
		r == 0xa0, r == 0x1680, r >= 0x2000 && r <= 0x200a,
		r == 0x2028, r == 0x2029, r == 0x202f, r == 0x205f, r == 0x3000, r == 0xfeff:
		return true
	}
	return false
}

// CollapseSpace is s.trim().replace(/\s+/g, ' ').
func CollapseSpace(s string) string {
	var b strings.Builder
	b.Grow(len(s))
	pendingSpace := false
	for _, r := range s {
		if IsSpace(r) {
			pendingSpace = b.Len() > 0
			continue
		}
		if pendingSpace {
			b.WriteByte(' ')
			pendingSpace = false
		}
		b.WriteRune(r)
	}
	return b.String()
}

// ToLower is String.prototype.toLowerCase: the full Unicode lower-case
// mapping including the special cases JavaScript applies without a locale
// (U+0130 becomes "i" plus a combining dot, and a capital sigma at the end of
// a word becomes the final form).
func ToLower(s string) string {
	runes := []rune(s)
	var b strings.Builder
	b.Grow(len(s))
	for i, r := range runes {
		switch r {
		case 0x130:
			b.WriteString("i̇")
		case 0x3a3:
			if casedBeside(runes, i, -1) && !casedBeside(runes, i, 1) {
				b.WriteRune(0x3c2)
			} else {
				b.WriteRune(0x3c3)
			}
		default:
			b.WriteRune(unicode.ToLower(r))
		}
	}
	return b.String()
}

// casedBeside looks past case-ignorable characters in direction step for a
// cased letter (the Final_Sigma condition).
func casedBeside(runes []rune, at, step int) bool {
	for i := at + step; i >= 0 && i < len(runes); i += step {
		if isCased(runes[i]) {
			return true
		}
		if !isCaseIgnorable(runes[i]) {
			return false
		}
	}
	return false
}

func isCased(r rune) bool {
	return unicode.IsUpper(r) || unicode.IsLower(r) || unicode.IsTitle(r) || unicode.Is(unicode.Other_Lowercase, r) || unicode.Is(unicode.Other_Uppercase, r)
}

func isCaseIgnorable(r rune) bool {
	switch r {
	case '\'', '.', ':', 0xb7, 0x387, 0x55f, 0x5f4, 0x2018, 0x2019, 0x2024, 0x2027, 0xfe13, 0xfe52, 0xfe55, 0xff07, 0xff0e, 0xff1a:
		return true
	}
	return unicode.In(r, unicode.Mn, unicode.Me, unicode.Cf, unicode.Lm, unicode.Sk)
}
