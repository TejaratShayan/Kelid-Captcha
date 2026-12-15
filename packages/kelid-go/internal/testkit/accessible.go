package testkit

import (
	"fmt"
	"strings"
)

// Random is the subset of kelid.Random the generators need.
type Random interface {
	Int(lo, hi int) int
}

var (
	enNumbers  = []string{"zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"}
	enWords    = []string{"apple", "river", "cloud", "stone", "garden", "bridge", "forest", "window", "candle", "harbor", "meadow", "lantern"}
	enOrdinals = []string{"first", "second", "third", "fourth"}
)

// Accessible is a seeded port of generateAccessibleChallenge
// (packages/kelid/src/puzzle/accessible.ts), so that tests with a seeded random
// source reproduce the reference's accessible prompts and answers exactly.
func Accessible(r interface{ Int(lo, hi int) int }) (prompt, expected string) {
	switch r.Int(0, 3) {
	case 0:
		add := r.Int(0, 2) == 0
		a := r.Int(3, 13)
		var b, result int
		var op string
		if add {
			b = r.Int(1, 10)
			result, op = a+b, "plus"
		} else {
			b = r.Int(1, a)
			result, op = a-b, "minus"
		}
		return fmt.Sprintf("What is %s %s %s? (Type the number)", enNumbers[a], op, enNumbers[b]), fmt.Sprint(result)
	case 1:
		pool := append([]string(nil), enWords...)
		var words []string
		for range 4 {
			i := r.Int(0, len(pool))
			words = append(words, pool[i])
			pool = append(pool[:i], pool[i+1:]...)
		}
		idx := r.Int(0, len(words))
		return fmt.Sprintf("Type the %s word: %s", enOrdinals[idx], strings.Join(words, ", ")), words[idx]
	}
	var list []int
	for len(list) < 3 {
		n := r.Int(11, 99)
		dup := false
		for _, v := range list {
			dup = dup || v == n
		}
		if !dup {
			list = append(list, n)
		}
	}
	largest := r.Int(0, 2) == 0
	answer, label := list[0], "smallest"
	if largest {
		label = "largest"
	}
	for _, v := range list {
		if largest && v > answer || !largest && v < answer {
			answer = v
		}
	}
	return fmt.Sprintf("Type the %s number: %d, %d, %d", label, list[0], list[1], list[2]), fmt.Sprint(answer)
}
