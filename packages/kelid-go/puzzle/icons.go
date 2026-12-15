package puzzle

import (
	"errors"
	"math"

	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/puzzle/jsrt"
	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/wire"
)

// Icons puzzle geometry.
const (
	iconsWidth  = 340
	iconsHeight = 210
	// iconsStrip is the height of the prompt strip at the top; the tappable scene is below it.
	iconsStrip = 46
	// iconsTolerance is the accepted distance between a tap and the icon centre, in image pixels.
	iconsTolerance = 17

	// Legend geometry: margin from the picture edge, width of one numbered
	// icon, smallest and largest gap.
	legendMargin  = 10
	legendItem    = 48
	legendMinGap  = 4
	legendMaxGap  = 9
	legendTextGap = 8
)

// legendItemBox is where one numbered icon of the legend goes.
type legendItemBox struct {
	digitX, iconX float64
}

// legendLayout places the prompt text and the numbered icons in the strip so
// everything stays inside the margins: the text shrinks (down to 14) if it
// does not fit next to all the items, and the gap between items is clamped to
// 0..9. Persian: text at the right, items leftwards; English mirrored.
func legendLayout(rtl bool, count int, textWidth func(fontSize float64) float64) (fontSize, textLeft float64, items []legendItemBox) {
	room := float64(iconsWidth - 2*legendMargin - legendTextGap - count*legendItem)
	fontSize = 19
	for fontSize > 14 && textWidth(fontSize)+float64(count-1)*legendMinGap > room {
		fontSize -= 0.5
	}
	width := textWidth(fontSize)
	gap := math.Min(legendMaxGap, math.Max(0, (room-width)/math.Max(1, float64(count-1))))
	if rtl {
		textLeft = iconsWidth - legendMargin - width
	} else {
		textLeft = legendMargin
	}
	cursor := textLeft + width + legendTextGap
	if rtl {
		cursor = textLeft - legendTextGap
	}
	for i := 0; i < count; i++ {
		if rtl {
			items = append(items, legendItemBox{digitX: cursor - 12, iconX: cursor - 31})
			cursor -= legendItem + gap
		} else {
			items = append(items, legendItemBox{digitX: cursor, iconX: cursor + 31})
			cursor += legendItem + gap
		}
	}
	return fontSize, textLeft, items
}

// textWarp is a smooth, small, different-every-time warp used on the prompt text.
func textWarp(rng *Rng) func(x, y float64) Point {
	ax := rng.Between(0.4, 1.0)
	ay := rng.Between(0.4, 1.0)
	fx := rng.Between(0.08, 0.16)
	fy := rng.Between(0.08, 0.16)
	px := rng.Between(0, math.Pi*2)
	py := rng.Between(0, math.Pi*2)
	return func(x, y float64) Point {
		return Point{X: x + ax*jsSin(y*fy+px), Y: y + ay*jsSin(x*fx+py)}
	}
}

func identityWarp(x, y float64) Point { return Point{X: x, Y: y} }

// generateIcons draws the ordered icon click: a prompt strip (text and the
// icons to tap, numbered, all rasterised into the picture) above a busy scene
// that contains the targets among decoys. The expected taps are the target
// centres in order. Targets and decoys all have different shapes, so the
// order never depends on colour alone.
func generateIcons(rng *Rng, locale string) (*Generated, error) {
	spec := rng.prompts.resolve(locale)
	extra := rng.prompts.extraGlyphs()
	image := NewRaster(iconsWidth, iconsHeight)
	paintBackground(image, rng, allFamilies)
	// The prompt strip: a calm light panel.
	stripBase := hsl(rng.Between(0, 360), 0.25, 0.94)
	polygon(image, quad(pt(0, 0), pt(iconsWidth, 0), pt(iconsWidth, iconsStrip), pt(0, iconsStrip)), stripBase, 1)
	image.addGrain(rng.pixelNoise(), 4)

	count := rng.Int(3, 4)
	kinds := shuffle(rng, allowedGlyphs(rng.style, allIconKinds, 8))
	hue := rng.Between(0, 360)
	targets := make([]icon, count)
	for i := range targets {
		targets[i] = icon{kinds[i], iconColor(rng, hue+float64(i)*(360/float64(count)))}
	}
	decoyCount := rng.Int(3, 4)
	decoys := make([]icon, 0, decoyCount)
	for _, kind := range kinds[count : count+decoyCount] {
		decoys = append(decoys, icon{kind, iconColor(rng, rng.Between(0, 360))})
	}

	// Persian reads right to left: the text at the right edge, then the
	// numbered icons leftwards. English reads left to right: the text at the
	// left edge, then the icons rightwards.
	textColor := Rgb{28, 36, 60}
	fontSize, textLeft, items := legendLayout(spec.RTL, count, func(size float64) float64 {
		return layoutText(extra, spec.Text, 0, 0, size, identityWarp).width
	})
	text := layoutText(extra, spec.Text, textLeft, 29, fontSize, textWarp(rng))
	drawPolygons(image, text.contours, textColor, 1)
	for i, ic := range targets {
		slot := items[i]
		// The number comes first in reading order, then the icon it stands for.
		digit := layoutText(extra, spec.Digits[i], slot.digitX, 31, 17, textWarp(rng))
		drawIcon(image, ic, slot.iconX, iconsStrip/2, 12, 0, false, rng.style)
		drawPolygons(image, digit.contours, textColor, 1)
	}

	// The scene: targets and decoys at random non-overlapping places.
	var placed []Point
	placeSpot := func() (Point, error) {
		for attempt := 0; attempt < 200; attempt++ {
			c := Point{X: rng.Between(26, iconsWidth-26), Y: rng.Between(iconsStrip+26, iconsHeight-26)}
			ok := true
			for _, o := range placed {
				if !(jsrt.Hypot(o.X-c.X, o.Y-c.Y) > 50) {
					ok = false
					break
				}
			}
			if ok {
				placed = append(placed, c)
				return c, nil
			}
		}
		return Point{}, errors.New("puzzle: no room for the icons")
	}
	targetSpots := make([]Point, len(targets))
	for i := range targetSpots {
		s, err := placeSpot()
		if err != nil {
			return nil, err
		}
		targetSpots[i] = s
	}
	decoySpots := make([]Point, len(decoys))
	for i := range decoySpots {
		s, err := placeSpot()
		if err != nil {
			return nil, err
		}
		decoySpots[i] = s
	}
	// Lines behind the icons; a few more in front (low opacity) break up clean segmentation.
	for i := 0; i < 4; i++ {
		from := Point{X: rng.Between(0, iconsWidth), Y: rng.Between(iconsStrip, iconsHeight)}
		to := Point{X: rng.Between(0, iconsWidth), Y: rng.Between(iconsStrip, iconsHeight)}
		width := rng.Between(1.5, 3)
		drawLine(image, from, to, width, hsl(rng.Between(0, 360), 0.6, 0.5), 0.5)
	}
	radius := func() float64 { return rng.Between(15, 18.5) }
	for i, ic := range decoys {
		s := decoySpots[i]
		rad := radius()
		drawIcon(image, ic, s.X, s.Y, rad, rng.Between(-0.7, 0.7), false, rng.style)
	}
	for i, ic := range targets {
		s := targetSpots[i]
		rad := radius()
		drawIcon(image, ic, s.X, s.Y, rad, rng.Between(-0.7, 0.7), false, rng.style)
	}
	for i := 0; i < 3; i++ {
		from := Point{X: rng.Between(0, iconsWidth), Y: rng.Between(iconsStrip, iconsHeight)}
		to := Point{X: rng.Between(0, iconsWidth), Y: rng.Between(iconsStrip, iconsHeight)}
		drawLine(image, from, to, rng.Between(0.8, 1.6), white, 0.3)
	}

	snapToPalette(image, true, rng.style.DitherPhase)
	answerTargets := make([]Point, len(targetSpots))
	for i, s := range targetSpots {
		answerTargets[i] = Point{X: jsRound(s.X), Y: jsRound(s.Y)}
	}
	return &Generated{
		Type: wire.Icons, Image: encodeIndexedPng(image), Width: iconsWidth, Height: iconsHeight, Count: count,
		Answer: Answer{Kind: Kind(wire.Icons), Targets: answerTargets, Tolerance: iconsTolerance},
	}, nil
}
