package puzzle

import (
	"crypto/hkdf"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/binary"
	"encoding/hex"
	"math"
	"strconv"
)

// Range is an inclusive numeric range.
type Range [2]float64

// Style is the look of one installation. Every number is drawn once per style
// secret (see DeriveStyle) inside the bounds of the human-friendly envelope,
// so two deployments produce pictures with different statistics (colour
// distribution, scene mix, grain, dithering, glyph set and outline) while
// every puzzle stays equally readable for a person. The style never changes
// what a puzzle asks, how it is judged or how random its layout is.
//
// A Style is immutable once built; share it freely.
type Style struct {
	// HueShift is the rotation (degrees) of the palette hue distribution.
	HueShift float64
	// HueGamma skews the base hue distribution (1 = uniform).
	HueGamma float64
	// PaletteSpread is the half-width (degrees) of the palette around its base hue.
	PaletteSpread     Range
	PaletteSaturation Range
	PaletteLightness  Range
	// FamilyWeights is the relative frequency of every scene family (all stay possible).
	FamilyWeights  [NumSceneFamilies]float64
	CloudAmplitude Range
	CloudCell      Range
	LineCount      [2]int
	LineWidth      Range
	LineOpacity    Range
	// Grain is the per-pixel grain amplitude of the scene (levels).
	Grain Range
	// DitherPhase is an offset into the 4x4 ordered-dither matrix (0..15).
	DitherPhase     int
	GlyphSaturation Range
	GlyphLightness  Range
	// GlyphHueJitter is the hue jitter (degrees) between glyph colours of one set.
	GlyphHueJitter float64
	// GlyphOutline is the blur radius (whole pixels, 1-2) that makes the white outline of a glyph.
	GlyphOutline int
	// GlyphShadow is the offset (whole pixels) and opacity of the glyph drop shadow.
	GlyphShadow GlyphShadow
	// DroppedGlyphs are glyph kinds this installation never draws.
	DroppedGlyphs []IconKind
	// DecoyVariation scales how far decoys deviate from the true shape (1 = the default).
	DecoyVariation float64
}

// GlyphShadow is the drop shadow of a glyph.
type GlyphShadow struct {
	DX, DY  int
	Opacity float64
}

// styleBounds are the hard limits of every derived value.
var styleBounds = struct {
	hueGamma, paletteSpread, paletteSaturation, paletteLightness, familyWeight Range
	cloudAmplitude, cloudCell, lineCount, lineWidth, lineOpacity, grain        Range
	glyphSaturation, glyphLightness, glyphHueJitter, glyphOutline              Range
	glyphShadowDx, glyphShadowDy, glyphShadowOpacity, droppedGlyphs            Range
	decoyVariation                                                             Range
	minGlyphs                                                                  int
}{
	hueGamma: Range{0.8, 1.3}, paletteSpread: Range{20, 95}, paletteSaturation: Range{0.3, 0.9},
	paletteLightness: Range{0.28, 0.78}, familyWeight: Range{0.5, 1.6},
	cloudAmplitude: Range{8, 28}, cloudCell: Range{8, 32}, lineCount: Range{3, 9},
	lineWidth: Range{0.7, 2.6}, lineOpacity: Range{0.12, 0.45}, grain: Range{5, 13},
	glyphSaturation: Range{0.6, 0.98}, glyphLightness: Range{0.38, 0.54},
	glyphHueJitter: Range{6, 10}, glyphOutline: Range{1, 2},
	glyphShadowDx: Range{0, 2}, glyphShadowDy: Range{1, 3}, glyphShadowOpacity: Range{0.35, 0.55},
	droppedGlyphs: Range{0, 3}, decoyVariation: Range{0.92, 1.08},
	minGlyphs: 24,
}

// DefaultStyle is the neutral style: the look of the unmodified generator.
var DefaultStyle = Style{
	HueShift:          0,
	HueGamma:          1,
	PaletteSpread:     Range{25, 90},
	PaletteSaturation: Range{0.35, 0.85},
	PaletteLightness:  Range{0.3, 0.75},
	FamilyWeights:     defaultFamilyWeights(),
	CloudAmplitude:    Range{10, 26},
	CloudCell:         Range{10, 30},
	LineCount:         [2]int{4, 8},
	LineWidth:         Range{0.8, 2.4},
	LineOpacity:       Range{0.15, 0.4},
	Grain:             Range{6, 12},
	DitherPhase:       0,
	GlyphSaturation:   Range{0.65, 0.95},
	GlyphLightness:    Range{0.4, 0.52},
	GlyphHueJitter:    8,
	GlyphOutline:      1,
	GlyphShadow:       GlyphShadow{DX: 1, DY: 2, Opacity: 0.45},
	DecoyVariation:    1,
}

func defaultFamilyWeights() (w [NumSceneFamilies]float64) {
	for i := range w {
		w[i] = 1
	}
	return w
}

// secretStream is a deterministic stream of floats in [0, 1) from a secret
// (HMAC-SHA256 in counter mode).
type secretStream struct {
	key     []byte
	counter int
	block   []byte
	at      int
}

func (s *secretStream) float() float64 {
	if s.at+4 > len(s.block) {
		mac := hmac.New(sha256.New, s.key)
		mac.Write([]byte("kelid/style/v1/" + strconv.Itoa(s.counter)))
		s.block = mac.Sum(nil)
		s.counter++
		s.at = 0
	}
	v := binary.BigEndian.Uint32(s.block[s.at:])
	s.at += 4
	return float64(v) / 4294967296
}

func (s *secretStream) between(lo, hi float64) float64 { return lo + s.float()*(hi-lo) }

func clampRange(v float64, r Range) float64 { return math.Min(r[1], math.Max(r[0], v)) }

// DefaultStyleSecret derives the default style secret of an installation from
// its main secret with HKDF, so one secret is enough and a leaked style
// secret does not reveal the signing key.
func DefaultStyleSecret(secret string) string {
	key, err := hkdf.Key(sha256.New, []byte(secret), nil, "kelid/style-secret/v1", 32)
	if err != nil { // only for an over-long output, which 32 bytes is not
		return ""
	}
	return hex.EncodeToString(key)
}

// DeriveStyle draws the style of an installation from its style secret (pure:
// the same secret gives the same style).
func DeriveStyle(styleSecret string) Style {
	stream := &secretStream{key: []byte(styleSecret)}
	b, base := &styleBounds, &DefaultStyle
	pairRange := func(r, limit Range, spread float64) Range {
		lo := clampRange(r[0]+stream.between(-spread, spread), limit)
		hi := clampRange(r[1]+stream.between(-spread, spread), limit)
		return Range{lo, hi}
	}
	ordered := func(r Range) Range {
		if r[0] <= r[1] {
			return r
		}
		return Range{r[1], r[0]}
	}
	widen := func(r Range, minWidth float64, limit Range) Range {
		if r[1]-r[0] >= minWidth {
			return r
		}
		low := math.Max(limit[0], r[0]-minWidth/2)
		return Range{low, math.Min(limit[1], low+minWidth)}
	}

	var weights [NumSceneFamilies]float64
	for i := range weights {
		weights[i] = stream.between(b.familyWeight[0], b.familyWeight[1])
	}
	dropCount := int(math.Floor(stream.between(0, b.droppedGlyphs[1]+1)))
	var dropped []IconKind
	isDropped := func(k IconKind) bool {
		for _, d := range dropped {
			if d == k {
				return true
			}
		}
		return false
	}
	for len(dropped) < dropCount && NumIconKinds-len(dropped) > b.minGlyphs {
		if k := IconKind(int(math.Floor(stream.float() * NumIconKinds))); !isDropped(k) {
			dropped = append(dropped, k)
		}
	}

	var s Style
	s.HueShift = stream.between(0, 360)
	s.HueGamma = stream.between(b.hueGamma[0], b.hueGamma[1])
	s.PaletteSpread = widen(ordered(pairRange(base.PaletteSpread, b.paletteSpread, 12)), 40, b.paletteSpread)
	s.PaletteSaturation = widen(ordered(pairRange(base.PaletteSaturation, b.paletteSaturation, 0.08)), 0.35, b.paletteSaturation)
	s.PaletteLightness = widen(ordered(pairRange(base.PaletteLightness, b.paletteLightness, 0.06)), 0.3, b.paletteLightness)
	s.FamilyWeights = weights
	s.CloudAmplitude = widen(ordered(pairRange(base.CloudAmplitude, b.cloudAmplitude, 3)), 8, b.cloudAmplitude)
	s.CloudCell = widen(ordered(pairRange(base.CloudCell, b.cloudCell, 4)), 12, b.cloudCell)
	lc0 := int(jsRound(clampRange(float64(base.LineCount[0])+stream.between(-1, 1), b.lineCount)))
	lc1 := int(jsRound(clampRange(float64(base.LineCount[1])+stream.between(-1, 1), b.lineCount)))
	if lc0 > lc1 {
		lc0, lc1 = lc1, lc0
	}
	s.LineCount = [2]int{lc0, lc1}
	s.LineWidth = widen(ordered(pairRange(base.LineWidth, b.lineWidth, 0.25)), 0.8, b.lineWidth)
	s.LineOpacity = widen(ordered(pairRange(base.LineOpacity, b.lineOpacity, 0.05)), 0.12, b.lineOpacity)
	s.Grain = widen(ordered(pairRange(base.Grain, b.grain, 1.5)), 4, b.grain)
	s.DitherPhase = int(math.Floor(stream.between(0, 16)))
	s.GlyphSaturation = widen(ordered(pairRange(base.GlyphSaturation, b.glyphSaturation, 0.05)), 0.2, b.glyphSaturation)
	s.GlyphLightness = widen(ordered(pairRange(base.GlyphLightness, b.glyphLightness, 0.03)), 0.1, b.glyphLightness)
	s.GlyphHueJitter = stream.between(b.glyphHueJitter[0], b.glyphHueJitter[1])
	s.GlyphOutline = 2
	if stream.float() < 0.7 {
		s.GlyphOutline = 1
	}
	s.GlyphShadow.DX = int(math.Floor(stream.between(b.glyphShadowDx[0], b.glyphShadowDx[1]+1)))
	s.GlyphShadow.DY = int(math.Floor(stream.between(b.glyphShadowDy[0], b.glyphShadowDy[1]+1)))
	s.GlyphShadow.Opacity = stream.between(b.glyphShadowOpacity[0], b.glyphShadowOpacity[1])
	s.DroppedGlyphs = dropped
	s.DecoyVariation = stream.between(b.decoyVariation[0], b.decoyVariation[1])
	return s
}

// allowedGlyphs are the glyph kinds of kinds this style draws (never fewer
// than minKeep of them: then all of kinds).
func allowedGlyphs(s *Style, kinds []IconKind, minKeep int) []IconKind {
	kept := make([]IconKind, 0, len(kinds))
	for _, k := range kinds {
		drop := false
		for _, d := range s.DroppedGlyphs {
			if d == k {
				drop = true
				break
			}
		}
		if !drop {
			kept = append(kept, k)
		}
	}
	if len(kept) >= minKeep {
		return kept
	}
	return kinds
}
