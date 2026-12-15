package puzzle

import (
	"errors"

	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/puzzle/jsrt"
)

// errNoRoom is returned when shapes cannot be laid out.
var errNoRoom = errors.New("puzzle: no room for the shapes")

// area is a rectangle that spots are drawn from.
type area struct{ left, top, right, bottom float64 }

// scatter returns random centres inside a at least gap apart. The gap shrinks
// slightly after many failed attempts so a crowded picture still lays out; it
// fails only when there really is no room.
func scatter(rng *Rng, count int, a area, gap float64) ([]Point, error) {
	for relax := 0; relax < 4; relax++ {
		minimum := gap * (1 - float64(relax)*0.06)
		spots := make([]Point, 0, count)
		for attempt := 0; attempt < 400 && len(spots) < count; attempt++ {
			candidate := Point{X: rng.Between(a.left, a.right), Y: rng.Between(a.top, a.bottom)}
			ok := true
			for _, other := range spots {
				if jsrt.Hypot(other.X-candidate.X, other.Y-candidate.Y) < minimum {
					ok = false
					break
				}
			}
			if ok {
				spots = append(spots, candidate)
			}
		}
		if len(spots) == count {
			return spots, nil
		}
	}
	return nil, errNoRoom
}
