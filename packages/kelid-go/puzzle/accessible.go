package puzzle

import (
	"crypto/rand"
	"encoding/binary"
	"strconv"
	"strings"

	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/puzzle/jsrt"
)

// randomInt is a uniform integer in [lo, hi) from the operating system's
// random source; values that would bias the result are rejected.
func randomInt(lo, hi int) int {
	span := uint64(hi - lo)
	limit := (1 << 32) / span * span
	var buf [4]byte
	for {
		// crypto/rand.Read does not fail (it ends the program if the system source is unusable).
		_, _ = rand.Read(buf[:])
		if v := uint64(binary.LittleEndian.Uint32(buf[:])); v < limit {
			return lo + int(v%span)
		}
	}
}

var accessibleReplacer = strings.NewReplacer(
	"ك", "ک", "ي", "ی",
)

// NormalizeAccessibleAnswer normalizes a user's answer for the accessible
// challenge: trims and collapses whitespace, lowercases, converts Persian and
// Arabic digits to ASCII, and maps Arabic kaf and yeh to their Persian forms.
func NormalizeAccessibleAnswer(raw string) string {
	s := jsrt.ToLower(jsrt.CollapseSpace(raw))
	var b strings.Builder
	b.Grow(len(s))
	for _, r := range s {
		switch {
		case r >= '۰' && r <= '۹':
			b.WriteRune('0' + (r - '۰'))
		case r >= '٠' && r <= '٩':
			b.WriteRune('0' + (r - '٠'))
		default:
			b.WriteRune(r)
		}
	}
	return accessibleReplacer.Replace(b.String())
}

var (
	enNumbers  = [...]string{"zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"}
	enWords    = [...]string{"apple", "river", "cloud", "stone", "garden", "bridge", "forest", "window", "candle", "harbor", "meadow", "lantern"}
	enOrdinals = [...]string{"first", "second", "third", "fourth"}
)

// sampleDistinct picks count distinct items of pool at random.
func sampleDistinct(pool []string, count int) []string {
	rest := append([]string(nil), pool...)
	picked := make([]string, 0, count)
	for i := 0; i < count && len(rest) > 0; i++ {
		idx := randomInt(0, len(rest))
		picked = append(picked, rest[idx])
		rest = append(rest[:idx], rest[idx+1:]...)
	}
	return picked
}

// GenerateAccessible makes an opt-in non-visual text challenge for
// screen-reader and low-vision users. It is always in English (the prompt is
// also read aloud). The returned answer holds the normalized expected text.
func GenerateAccessible() (prompt string, a Answer) {
	switch randomInt(0, 3) {
	case 0:
		add := randomInt(0, 2) == 0
		x := randomInt(3, 13)
		var y, result int
		var op string
		if add {
			y, op = randomInt(1, 10), "plus"
			result = x + y
		} else {
			y, op = randomInt(1, x), "minus"
			result = x - y
		}
		prompt = "What is " + enNumbers[x] + " " + op + " " + enNumbers[y] + "? (Type the number)"
		return prompt, Answer{Kind: KindAccessible, Expected: strconv.Itoa(result)}
	case 1:
		words := sampleDistinct(enWords[:], 4)
		idx := randomInt(0, len(words))
		prompt = "Type the " + enOrdinals[idx] + " word: " + strings.Join(words, ", ")
		return prompt, Answer{Kind: KindAccessible, Expected: NormalizeAccessibleAnswer(words[idx])}
	}
	list := make([]int, 0, 3)
	for len(list) < 3 {
		n := randomInt(11, 99)
		dup := false
		for _, v := range list {
			dup = dup || v == n
		}
		if !dup {
			list = append(list, n)
		}
	}
	largest := randomInt(0, 2) == 0
	answer := list[0]
	for _, v := range list[1:] {
		if (largest && v > answer) || (!largest && v < answer) {
			answer = v
		}
	}
	parts := make([]string, len(list))
	for i, v := range list {
		parts[i] = strconv.Itoa(v)
	}
	word := "smallest"
	if largest {
		word = "largest"
	}
	prompt = "Type the " + word + " number: " + strings.Join(parts, ", ")
	return prompt, Answer{Kind: KindAccessible, Expected: strconv.Itoa(answer)}
}
