package puzzle

import (
	"math"

	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/puzzle/jsrt"
)

func jsRound(x float64) float64 { return jsrt.Round(x) }

// IconKind is a glyph shape a user can tell apart at a glance (also without
// colour). The order is part of the seeded behaviour.
type IconKind int

// The glyph kinds, in reference order.
const (
	KindStar IconKind = iota
	KindHeart
	KindTriangle
	KindDiamond
	KindRing
	KindCross
	KindMoon
	KindHexagon
	KindArrow
	KindDrop
	KindBolt
	KindHouse
	KindTree
	KindFish
	KindLeaf
	KindFlag
	KindBoat
	KindCloud
	KindBell
	KindKey
	KindMug
	KindUmbrella
	KindSun
	KindFlower
	KindHourglass
	KindPentagon
	KindOctagon
	KindChevron
	KindCrown
	KindRocket
	KindPlane
	KindAnchor
	KindCamera
	KindShield
	KindTrophy
	KindMusicNote
	KindWrench
	KindButterfly
	KindLamp
	KindMagnet
	// NumIconKinds is the number of glyph kinds.
	NumIconKinds = iota
)

var iconNames = [NumIconKinds]string{
	"star", "heart", "triangle", "diamond", "ring", "cross", "moon", "hexagon", "arrow", "drop",
	"bolt", "house", "tree", "fish", "leaf", "flag", "boat", "cloud", "bell", "key", "mug",
	"umbrella", "sun", "flower", "hourglass", "pentagon", "octagon", "chevron", "crown", "rocket",
	"plane", "anchor", "camera", "shield", "trophy", "musicNote", "wrench", "butterfly", "lamp", "magnet",
}

// String is the reference name of the kind.
func (k IconKind) String() string {
	if k < 0 || int(k) >= NumIconKinds {
		return "unknown"
	}
	return iconNames[k]
}

var allIconKinds = func() []IconKind {
	out := make([]IconKind, NumIconKinds)
	for i := range out {
		out[i] = IconKind(i)
	}
	return out
}()

// orientedKinds look different when turned by 70 degrees or more (no
// near-symmetric shapes).
var orientedKinds = []IconKind{
	KindArrow, KindMoon, KindHeart, KindDrop, KindBolt, KindHouse, KindTree, KindFish, KindLeaf,
	KindFlag, KindBoat, KindBell, KindKey, KindMug, KindUmbrella, KindChevron, KindCloud, KindCrown,
	KindRocket, KindPlane, KindAnchor, KindCamera, KindShield, KindTrophy, KindMusicNote,
	KindWrench, KindButterfly, KindLamp, KindMagnet,
}

// handedKinds are oriented glyphs whose mirror image differs from them (not
// left-right symmetric).
var handedKinds = []IconKind{
	KindMoon, KindFish, KindLeaf, KindFlag, KindBoat, KindKey, KindMug, KindChevron, KindBolt,
	KindUmbrella, KindMusicNote, KindWrench,
}

func isHanded(k IconKind) bool {
	for _, h := range handedKinds {
		if h == k {
			return true
		}
	}
	return false
}

func unit(c ...float64) []Point {
	out := make([]Point, len(c)/2)
	for i := range out {
		out[i] = Point{X: c[2*i], Y: c[2*i+1]}
	}
	return out
}

func regular(sides int, rotation float64) []Point {
	out := make([]Point, sides)
	for i := range out {
		angle := rotation + (float64(i)/float64(sides))*math.Pi*2
		out[i] = Point{X: jsCos(angle), Y: jsSin(angle)}
	}
	return out
}

func starPoints(points int, inner float64) []Point {
	out := make([]Point, points*2)
	for i := range out {
		angle := -math.Pi/2 + (float64(i)/float64(points*2))*math.Pi*2
		radius := 1.0
		if i%2 != 0 {
			radius = inner
		}
		out[i] = Point{X: jsCos(angle) * radius, Y: jsSin(angle) * radius}
	}
	return out
}

func heartPoints() []Point {
	out := make([]Point, 48)
	for i := range out {
		t := (float64(i) / 48) * math.Pi * 2
		out[i] = Point{
			X: (16 * jsrt.Cube(jsSin(t))) / 16,
			Y: -(13*jsCos(t)-5*jsCos(2*t)-2*jsCos(3*t)-jsCos(4*t))/16 + 0.1,
		}
	}
	return out
}

func dropPoints() []Point {
	body := circlePoints(0, 0.3, 0.7, 28)
	// The tip joins the circle tangentially: start the loop at the circle point after the tip.
	out := []Point{{X: 0, Y: -1}}
	for _, p := range body {
		if p.Y > -0.1 || math.Abs(p.X) > 0.55 {
			out = append(out, p)
		}
	}
	return out
}

func rectPoints(x0, y0, x1, y1 float64) []Point { return unit(x0, y0, x1, y0, x1, y1, x0, y1) }

// clockwise gives a contour positive (clockwise on screen) area, so
// overlapping parts never cancel out.
func clockwise(contour []Point) []Point {
	var area float64
	for i, p := range contour {
		q := contour[(i+1)%len(contour)]
		area += p.X*q.Y - q.X*p.Y
	}
	if area < 0 {
		out := make([]Point, len(contour))
		for i, p := range contour {
			out[len(contour)-1-i] = p
		}
		return out
	}
	return contour
}

func ellipsePoints(cx, cy, rx, ry float64) []Point {
	out := make([]Point, 32)
	for i := range out {
		t := (float64(i) / 32) * math.Pi * 2
		out[i] = Point{X: cx + jsCos(t)*rx, Y: cy + jsSin(t)*ry}
	}
	return out
}

func rays() [][]Point {
	out := make([][]Point, 8)
	for i := range out {
		a := (float64(i) / 8) * math.Pi * 2
		at := func(radius, offset float64) Point {
			return Point{X: jsCos(a)*radius - jsSin(a)*offset, Y: jsSin(a)*radius + jsCos(a)*offset}
		}
		out[i] = []Point{at(0.6, -0.14), at(1, 0), at(0.6, 0.14)}
	}
	return out
}

// iconPolygons is the contour set of every polygon glyph (ring and moon are
// built from discs), clockwise-normalised once.
var iconPolygons = func() [NumIconKinds][][]Point {
	var raw [NumIconKinds][][]Point
	raw[KindStar] = [][]Point{starPoints(5, 0.45)}
	raw[KindHeart] = [][]Point{heartPoints()}
	raw[KindTriangle] = [][]Point{regular(3, -math.Pi/2)}
	raw[KindDiamond] = [][]Point{unit(0, -1, 0.72, 0, 0, 1, -0.72, 0)}
	raw[KindCross] = [][]Point{unit(-0.3, -1, 0.3, -1, 0.3, -0.3, 1, -0.3, 1, 0.3, 0.3, 0.3, 0.3, 1, -0.3, 1, -0.3, 0.3, -1, 0.3, -1, -0.3, -0.3, -0.3)}
	raw[KindHexagon] = [][]Point{regular(6, 0)}
	raw[KindArrow] = [][]Point{unit(0, -1, 0.9, 0, 0.4, 0, 0.4, 1, -0.4, 1, -0.4, 0, -0.9, 0)}
	raw[KindDrop] = [][]Point{dropPoints()}
	raw[KindBolt] = [][]Point{unit(0.2, -1, -0.55, 0.1, -0.05, 0.1, -0.25, 1, 0.6, -0.15, 0.05, -0.15)}
	raw[KindHouse] = [][]Point{unit(-0.9, -0.05, 0, -0.95, 0.9, -0.05, 0.65, -0.05, 0.65, 0.9, -0.65, 0.9, -0.65, -0.05)}
	raw[KindTree] = [][]Point{
		unit(0, -1, 0.55, -0.35, -0.55, -0.35),
		unit(0, -0.65, 0.7, 0.15, -0.7, 0.15),
		unit(0, -0.25, 0.85, 0.65, -0.85, 0.65),
		rectPoints(-0.12, 0.6, 0.12, 1),
	}
	raw[KindFish] = [][]Point{ellipsePoints(-0.15, 0, 0.8, 0.5), unit(0.5, 0, 1, -0.55, 1, 0.55)}
	leaf := make([]Point, 24)
	for i := range leaf {
		t := (float64(i) / 24) * math.Pi * 2
		side := 0.3
		if jsSin(t) >= 0 {
			side = 0.62
		}
		leaf[i] = Point{X: jsSin(t) * side, Y: -jsCos(t) * 0.9}
	}
	raw[KindLeaf] = [][]Point{leaf, rectPoints(-0.06, 0.8, 0.06, 1.2)}
	raw[KindFlag] = [][]Point{rectPoints(-0.75, -1, -0.58, 1), unit(-0.58, -1, 0.85, -0.5, -0.58, 0)}
	raw[KindBoat] = [][]Point{
		unit(-0.95, 0.2, 0.95, 0.2, 0.6, 0.85, -0.6, 0.85),
		unit(0.05, -1, 0.8, 0.12, 0.05, 0.12),
		unit(-0.05, -0.65, -0.05, 0.12, -0.75, 0.12),
	}
	raw[KindCloud] = [][]Point{
		circlePoints(-0.45, 0.15, 0.4, 20), circlePoints(0.05, -0.2, 0.55, 24),
		circlePoints(0.55, 0.15, 0.4, 20), rectPoints(-0.45, 0.15, 0.55, 0.55),
	}
	raw[KindBell] = [][]Point{
		unit(0, -1, 0.35, -0.8, 0.5, -0.3, 0.55, 0.3, 0.95, 0.65, -0.95, 0.65, -0.55, 0.3, -0.5, -0.3, -0.35, -0.8),
		circlePoints(0, 0.8, 0.2, 14),
	}
	raw[KindKey] = [][]Point{
		circlePoints(0, -0.6, 0.4, 24), rectPoints(-0.1, -0.3, 0.1, 1),
		rectPoints(0.1, 0.5, 0.42, 0.66), rectPoints(0.1, 0.78, 0.34, 0.94),
	}
	raw[KindMug] = [][]Point{
		rectPoints(-0.75, -0.65, 0.45, 0.85),
		unit(0.45, -0.35, 0.95, -0.35, 0.95, 0.45, 0.45, 0.45, 0.45, 0.2, 0.72, 0.2, 0.72, -0.1, 0.45, -0.1),
	}
	umb := make([]Point, 21)
	for i := range umb {
		t := math.Pi + (float64(i)/20)*math.Pi
		umb[i] = Point{X: jsCos(t) * 0.95, Y: jsSin(t)*0.95 + 0.1}
	}
	raw[KindUmbrella] = [][]Point{umb, rectPoints(-0.05, 0.1, 0.05, 0.9), rectPoints(-0.32, 0.8, 0.05, 0.92)}
	raw[KindSun] = append([][]Point{circlePoints(0, 0, 0.5, 28)}, rays()...)
	var petals [][]Point
	for i := 0; i < 5; i++ {
		a := -math.Pi/2 + (float64(i)/5)*math.Pi*2
		petals = append(petals, circlePoints(jsCos(a)*0.58, jsSin(a)*0.58, 0.42, 16))
	}
	raw[KindFlower] = append(petals, circlePoints(0, 0, 0.3, 16))
	raw[KindHourglass] = [][]Point{unit(-0.7, -1, 0.7, -1, 0.05, 0, 0.7, 1, -0.7, 1, -0.05, 0)}
	raw[KindPentagon] = [][]Point{regular(5, -math.Pi/2)}
	raw[KindOctagon] = [][]Point{regular(8, math.Pi/8)}
	raw[KindChevron] = [][]Point{unit(-0.9, -0.7, -0.4, -0.7, 0.9, 0, -0.4, 0.7, -0.9, 0.7, 0.4, 0)}
	raw[KindCrown] = [][]Point{unit(-0.9, 0.65, -0.95, -0.45, -0.42, 0.05, 0, -0.75, 0.42, 0.05, 0.95, -0.45, 0.9, 0.65), rectPoints(-0.9, 0.65, 0.9, 0.88)}
	raw[KindRocket] = [][]Point{unit(0, -1, 0.42, -0.35, 0.42, 0.52, 0.82, 0.85, 0.35, 0.75, 0.18, 1, -0.18, 1, -0.35, 0.75, -0.82, 0.85, -0.42, 0.52, -0.42, -0.35)}
	raw[KindPlane] = [][]Point{unit(0, -1, 0.18, -0.65, 0.18, -0.15, 1, 0.2, 1, 0.42, 0.18, 0.25, 0.16, 0.7, 0.48, 0.88, 0.48, 1, 0, 0.88, -0.48, 1, -0.48, 0.88, -0.16, 0.7, -0.18, 0.25, -1, 0.42, -1, 0.2, -0.18, -0.15, -0.18, -0.65)}
	raw[KindAnchor] = [][]Point{
		circlePoints(0, -0.76, 0.22, 16), rectPoints(-0.1, -0.6, 0.1, 0.88), rectPoints(-0.52, -0.36, 0.52, -0.18),
		unit(-0.82, 0.22, -0.58, 0.22, -0.45, 0.58, 0, 0.72, 0.45, 0.58, 0.58, 0.22, 0.82, 0.22, 0.64, 0.78, 0, 0.98, -0.64, 0.78),
	}
	raw[KindCamera] = [][]Point{rectPoints(-0.92, -0.42, 0.92, 0.74), unit(-0.44, -0.42, -0.28, -0.78, 0.28, -0.78, 0.44, -0.42)}
	raw[KindShield] = [][]Point{unit(0, -0.96, 0.84, -0.62, 0.78, 0.12, 0.44, 0.66, 0, 0.98, -0.44, 0.66, -0.78, 0.12, -0.84, -0.62)}
	raw[KindTrophy] = [][]Point{
		unit(-0.64, -0.9, 0.64, -0.9, 0.52, -0.05, 0.18, 0.28, -0.18, 0.28, -0.52, -0.05),
		rectPoints(-0.14, 0.22, 0.14, 0.72), rectPoints(-0.52, 0.68, 0.52, 0.94),
		unit(-0.94, -0.72, -0.56, -0.72, -0.52, -0.18, -0.86, -0.24),
		unit(0.56, -0.72, 0.94, -0.72, 0.86, -0.24, 0.52, -0.18),
	}
	raw[KindMusicNote] = [][]Point{circlePoints(-0.34, 0.62, 0.32, 18), rectPoints(-0.12, -0.88, 0.12, 0.64), unit(0.08, -0.88, 0.76, -0.58, 0.76, -0.22, 0.08, -0.52)}
	raw[KindWrench] = [][]Point{
		unit(-0.18, -0.2, 0.18, -0.2, 0.22, 0.94, -0.22, 0.94),
		unit(-0.58, -0.92, -0.24, -0.92, -0.24, -0.48, 0.24, -0.48, 0.24, -0.92, 0.58, -0.92, 0.66, -0.34, 0.28, -0.06, -0.28, -0.06, -0.66, -0.34),
	}
	raw[KindButterfly] = [][]Point{
		rectPoints(-0.1, -0.68, 0.1, 0.74),
		unit(-0.08, -0.14, -0.94, -0.82, -0.96, -0.06, -0.24, 0.14),
		unit(0.08, -0.14, 0.94, -0.82, 0.96, -0.06, 0.24, 0.14),
		unit(-0.08, 0.08, -0.78, 0.2, -0.62, 0.86, -0.08, 0.5),
		unit(0.08, 0.08, 0.78, 0.2, 0.62, 0.86, 0.08, 0.5),
	}
	raw[KindLamp] = [][]Point{unit(-0.56, -0.88, 0.56, -0.88, 0.86, 0.02, -0.86, 0.02), rectPoints(-0.12, -0.02, 0.12, 0.72), rectPoints(-0.5, 0.68, 0.5, 0.94)}
	raw[KindMagnet] = [][]Point{unit(-0.78, -0.88, -0.34, -0.88, -0.34, 0.24, 0, 0.48, 0.34, 0.24, 0.34, -0.88, 0.78, -0.88, 0.78, 0.34, 0.44, 0.84, 0, 0.96, -0.44, 0.84, -0.78, 0.34)}
	for k := range raw {
		for i, c := range raw[k] {
			raw[k][i] = clockwise(c)
		}
	}
	return raw
}()

// iconMask is the anti-aliased mask of one icon of "radius" radius centred at
// (cx, cy), rotated by angle, optionally mirrored left-right.
func iconMask(kind IconKind, cx, cy, radius, angle float64, f Frame, mirror bool) *Mask {
	switch kind {
	case KindRing:
		outer := fillPolygons([][]Point{circlePoints(cx, cy, radius, 28)}, f)
		hole := fillPolygons([][]Point{circlePoints(cx, cy, radius*0.5, 28)}, f)
		return outer.subtract(hole)
	case KindMoon:
		outer := fillPolygons([][]Point{circlePoints(cx, cy, radius, 28)}, f)
		sign := 1.0
		if mirror {
			sign = -1
		}
		dx := sign * jsCos(angle) * radius * 0.55
		dy := jsSin(angle) * radius * 0.55
		bite := fillPolygons([][]Point{circlePoints(cx+dx, cy+dy, radius*0.82, 28)}, f)
		return outer.subtract(bite)
	}
	contours := iconPolygons[kind]
	placed := make([][]Point, len(contours))
	for i, contour := range contours {
		src := contour
		if mirror {
			// Mirroring flips x before turning: the glyph's own left-right axis, whatever the angle.
			src = make([]Point, len(contour))
			for j, p := range contour {
				src[j] = Point{X: -p.X, Y: p.Y}
			}
		}
		placed[i] = place(src, cx, cy, angle, radius)
	}
	return fillPolygons(placed, f)
}

// PieceKind is the outline family of a slider piece / gap.
type PieceKind int

// The piece kinds, in reference order.
const (
	PieceJigsaw PieceKind = iota
	PiecePolygon
	PieceStar
	PieceBlob
)

var pieceKinds = []PieceKind{PieceJigsaw, PiecePolygon, PieceStar, PieceBlob}

// pieceMask is the mask of a slider piece / gap with its centre at (cx, cy)
// and a body of about size pixels. Jigsaw has random tabs and notches on its
// sides; the others are regular polygons, stars and smooth blobs.
func pieceMask(kind PieceKind, cx, cy, size float64, f Frame, rng *Rng) *Mask {
	half := size / 2
	switch kind {
	case PieceJigsaw:
		corner := size * 0.18
		var rounded []Point
		centres := [4][3]float64{
			{cx + half - corner, cy - half + corner, -math.Pi / 2},
			{cx + half - corner, cy + half - corner, 0},
			{cx - half + corner, cy + half - corner, math.Pi / 2},
			{cx - half + corner, cy - half + corner, math.Pi},
		}
		for _, c := range centres {
			for step := 0; step <= 5; step++ {
				a := c[2] + (float64(step)/5)*(math.Pi/2)
				rounded = append(rounded, Point{X: c[0] + jsCos(a)*corner, Y: c[1] + jsSin(a)*corner})
			}
		}
		mask := fillPolygons([][]Point{rounded}, f)
		tab := size * rng.Between(0.17, 0.22)
		sides := [][2]float64{{1, 0}, {0, -1}, {-1, 0}, {0, 1}}
		outward := 0
		shuffled := shuffle(rng, sides)
		take := rng.Int(2, 3)
		for _, s := range shuffled[:take] {
			dx, dy := s[0], s[1]
			bump := fillPolygons([][]Point{circlePoints(cx+dx*(half+tab*0.2), cy+dy*(half+tab*0.2), tab, 28)}, f)
			if outward == 0 || rng.Chance(0.6) {
				mask = mask.union(bump)
				outward++
			} else {
				notch := fillPolygons([][]Point{circlePoints(cx+dx*(half-tab*0.2), cy+dy*(half-tab*0.2), tab, 28)}, f)
				mask = mask.subtract(notch)
			}
		}
		return mask
	case PiecePolygon:
		sides := rng.Int(5, 8)
		angle := rng.Between(0, math.Pi)
		return fillPolygons([][]Point{place(regular(sides, -math.Pi/2), cx, cy, angle, half*1.08)}, f)
	case PieceStar:
		points := rng.Int(5, 7)
		inner := rng.Between(0.5, 0.62)
		angle := rng.Between(-0.3, 0.3)
		return fillPolygons([][]Point{place(starPoints(points, inner), cx, cy, angle, half*1.15)}, f)
	}
	phase1 := rng.Between(0, math.Pi*2)
	phase2 := rng.Between(0, math.Pi*2)
	wobble1 := rng.Between(0.1, 0.18)
	wobble2 := rng.Between(0.05, 0.1)
	blob := make([]Point, 48)
	for i := range blob {
		t := (float64(i) / 48) * math.Pi * 2
		r := half * (1 + wobble1*jsSin(3*t+phase1) + wobble2*jsSin(5*t+phase2))
		blob[i] = Point{X: cx + jsCos(t)*r, Y: cy + jsSin(t)*r}
	}
	return fillPolygons([][]Point{blob}, f)
}
