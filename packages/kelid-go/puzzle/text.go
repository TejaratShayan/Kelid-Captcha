package puzzle

import (
	_ "embed" // the glyph outlines
	"encoding/json"
	"strings"
	"sync"
)

// PromptGlyph is the outline of one glyph at 1 em: advance width and
// flattened contours (x, y pairs; y down).
type PromptGlyph struct {
	Advance  float64     `json:"a"`
	Contours [][]float64 `json:"c"`
}

//go:embed prompt_glyphs.json
var promptGlyphsJSON []byte

// builtinGlyphs are the Vazirmatn Bold outlines (SIL Open Font License 1.1,
// Copyright 2015 The Vazirmatn Project Authors) the built-in prompts use.
var builtinGlyphs = sync.OnceValue(func() map[rune]PromptGlyph {
	raw := map[string]PromptGlyph{}
	if err := json.Unmarshal(promptGlyphsJSON, &raw); err != nil {
		panic("puzzle: corrupt embedded glyph data: " + err.Error()) // build-time data, covered by tests
	}
	out := make(map[rune]PromptGlyph, len(raw))
	for k, g := range raw {
		var code rune
		for _, c := range k {
			code = code*10 + (c - '0')
		}
		out[code] = g
	}
	return out
})

// arabicForms are the Arabic Presentation Forms of the letters the prompts
// use: isolated, final, initial, medial (0 = no such form).
var arabicForms = map[rune][4]rune{
	'ب': {0xfe8f, 0xfe90, 0xfe91, 0xfe92},
	'ت': {0xfe95, 0xfe96, 0xfe97, 0xfe98},
	'ر': {0xfead, 0xfeae, 0, 0},
	'س': {0xfeb1, 0xfeb2, 0xfeb3, 0xfeb4},
	'ل': {0xfedd, 0xfede, 0xfedf, 0xfee0},
	'م': {0xfee1, 0xfee2, 0xfee3, 0xfee4},
	'ن': {0xfee5, 0xfee6, 0xfee7, 0xfee8},
	'ه': {0xfee9, 0xfeea, 0xfeeb, 0xfeec},
	'د': {0xfea9, 0xfeaa, 0, 0},
	'ی': {0xfbfc, 0xfbfd, 0xfbfe, 0xfbff},
	'ک': {0xfb8e, 0xfb8f, 0xfb90, 0xfb91},
}

// shapePersian is minimal contextual shaping for the fixed prompt phrases: it
// picks the presentation form of each letter from its neighbours and returns
// the code points in VISUAL (left to right) order. Letters outside the table
// (spaces, digits) pass through unshaped.
func shapePersian(text string) []rune {
	chars := []rune(text)
	joinsNext := func(i int) bool {
		if i < 0 || i >= len(chars) {
			return false
		}
		f, ok := arabicForms[chars[i]]
		return ok && f[2] != 0
	}
	isLetter := func(i int) bool {
		if i < 0 || i >= len(chars) {
			return false
		}
		_, ok := arabicForms[chars[i]]
		return ok
	}
	out := make([]rune, len(chars))
	for i, ch := range chars {
		forms, ok := arabicForms[ch]
		if !ok {
			out[len(chars)-1-i] = ch
			continue
		}
		prev := joinsNext(i - 1)
		next := isLetter(i+1) && forms[2] != 0
		var form rune
		switch {
		case prev && next:
			form = forms[3]
		case prev:
			form = forms[1]
		case next:
			form = forms[2]
		default:
			form = forms[0]
		}
		if form == 0 {
			form = forms[0]
		}
		out[len(chars)-1-i] = form
	}
	return out
}

// textLayout is a line of text as glyph outlines.
type textLayout struct {
	contours [][]Point
	width    float64
}

// glyphOutline is the outline of a glyph at size, relative to its origin.
// Unknown glyphs are blank.
func glyphOutline(extra map[rune]PromptGlyph, code rune, size float64) (contours [][]Point, advance float64) {
	g, ok := extra[code]
	if !ok {
		g, ok = builtinGlyphs()[code]
	}
	if !ok {
		g, ok = builtinGlyphs()[0x20]
	}
	if !ok {
		return nil, size * 0.3
	}
	contours = make([][]Point, len(g.Contours))
	for i, flat := range g.Contours {
		pts := make([]Point, len(flat)/2)
		for j := range pts {
			pts[j] = Point{X: flat[2*j] * size, Y: flat[2*j+1] * size}
		}
		contours[i] = pts
	}
	return contours, g.Advance * size
}

func hasArabicRange(text string) bool {
	for _, r := range text {
		if r >= 0x600 && r <= 0x6ff {
			return true
		}
	}
	return false
}

// layoutText lays text out as glyph outlines (visual left to right; Persian is
// pre-shaped by shapePersian) with its left edge at x and its baseline at
// baseline. warp displaces every point by a smooth random function so the
// line is not an exact copy of the font outlines. Nothing here is text in the
// output image: the result is rasterised.
func layoutText(extra map[rune]PromptGlyph, text string, x, baseline, size float64, warp func(x, y float64) Point) textLayout {
	var contours [][]Point
	pen := x
	var order []rune
	if hasArabicRange(text) {
		order = shapePersian(text)
	} else {
		order = []rune(strings.ToValidUTF8(text, "�"))
	}
	for _, code := range order {
		cs, advance := glyphOutline(extra, code, size)
		for _, c := range cs {
			warped := make([]Point, len(c))
			for i, p := range c {
				warped[i] = warp(pen+p.X, baseline+p.Y)
			}
			contours = append(contours, warped)
		}
		pen += advance
	}
	return textLayout{contours: contours, width: pen - x}
}
