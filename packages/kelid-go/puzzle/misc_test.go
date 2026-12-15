package puzzle

import (
	"encoding/binary"
	"encoding/json"
	"math"
	"testing"

	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/puzzle/jsrt"
)

func maskSha(m *Mask) string {
	buf := make([]byte, 4*len(m.Data))
	for i, v := range m.Data {
		binary.LittleEndian.PutUint32(buf[4*i:], math.Float32bits(v))
	}
	return shaHex(buf)
}

func rngOf(seed uint32, s *Style) *Rng {
	return newRng(newMulberry(seed), s, nil, newPromptBook(nil))
}

func TestSeededRngMatchesNode(t *testing.T) {
	for _, v := range loadFixtures(t).SeededRng {
		rng := rngOf(v.Seed, &DefaultStyle)
		for i, want := range v.Floats {
			if got := rng.Float(); got != want {
				t.Fatalf("seed %d float #%d = %v, want %v", v.Seed, i, got, want)
			}
		}
		noise := rngOf(v.Seed, &DefaultStyle).pixelNoise()
		for i, want := range v.PixelNoise {
			if got := noise.next(); got != want {
				t.Fatalf("seed %d noise #%d = %v, want %v", v.Seed, i, got, want)
			}
		}
		raw := newMulberry(v.Seed)
		for i, want := range v.Raw {
			if got := float64(raw.uint32()); got != want {
				t.Fatalf("seed %d raw #%d = %v, want %v", v.Seed, i, got, want)
			}
		}
	}
}

func kindByName(t *testing.T, name string) IconKind {
	t.Helper()
	for _, k := range allIconKinds {
		if k.String() == name {
			return k
		}
	}
	t.Fatalf("unknown glyph %q", name)
	return 0
}

func TestGlyphMasksAndDrawingMatchNode(t *testing.T) {
	f := loadFixtures(t)
	if len(f.Glyphs) != int(NumIconKinds) {
		t.Fatalf("glyph fixtures = %d, want %d", len(f.Glyphs), NumIconKinds)
	}
	for index, g := range f.Glyphs {
		kind := kindByName(t, g.Kind)
		for i, m := range g.Masks {
			frame := Frame{
				X0: int(math.Floor(m.CX - m.Radius - 4)), Y0: int(math.Floor(m.CY - m.Radius - 4)),
				Width: int(math.Ceil(m.Radius*2 + 8)), Height: int(math.Ceil(m.Radius*2 + 8)),
			}
			mask := iconMask(kind, m.CX, m.CY, m.Radius, m.Angle, frame, m.Mirror)
			if mask.X0 != m.X0 || mask.Y0 != m.Y0 || mask.Width != m.Width || mask.Height != m.Height {
				t.Errorf("%s mask %d frame differs", g.Kind, i)
			}
			if got := maskSha(mask); got != m.Sha {
				t.Errorf("%s mask %d hash differs", g.Kind, i)
			}
		}
		for _, d := range g.Drawn {
			r := NewRaster(88, 88)
			r.Fill(Rgb{200, 210, 220})
			color := Rgb{float64(30 + index*5), 120, float64(200 - index*4)}
			drawIcon(r, icon{kind, color}, 44, 44, 28, 0.4+float64(index)*0.17, index%2 == 1, styleOf(f, d.Style))
			if got := shaHex(r.Data); got != d.Sha {
				t.Errorf("%s drawn with style %d differs", g.Kind, d.Style)
			}
		}
	}
}

func TestPieceMasksMatchNode(t *testing.T) {
	names := map[string]PieceKind{"jigsaw": PieceJigsaw, "polygon": PiecePolygon, "star": PieceStar, "blob": PieceBlob}
	pieces := loadFixtures(t).Pieces
	if len(pieces) != 12 {
		t.Fatalf("piece fixtures = %d, want 12", len(pieces))
	}
	for _, p := range pieces {
		rng := rngOf(p.Seed, &DefaultStyle)
		mask := pieceMask(names[p.Kind], 60.5, 58, p.Size, Frame{0, 0, 128, 120}, rng)
		if mask.X0 != p.X0 || mask.Y0 != p.Y0 || mask.Width != p.Width || mask.Height != p.Height {
			t.Errorf("%s seed %d frame differs", p.Kind, p.Seed)
		}
		if got := maskSha(mask); got != p.Sha {
			t.Errorf("%s seed %d mask differs", p.Kind, p.Seed)
		}
		if got := rng.Float(); got != p.Next {
			t.Errorf("%s seed %d next float %v, want %v", p.Kind, p.Seed, got, p.Next)
		}
	}
}

// styleMap lists a style under the reference's field names.
func styleMap(s *Style) map[string]any {
	weights := map[string]any{}
	for i, w := range s.FamilyWeights {
		weights[SceneFamily(i).String()] = w
	}
	dropped := []any{}
	for _, k := range s.DroppedGlyphs {
		dropped = append(dropped, k.String())
	}
	rng := func(r Range) []any { return []any{r[0], r[1]} }
	return map[string]any{
		"hueShift": s.HueShift, "hueGamma": s.HueGamma, "paletteSpread": rng(s.PaletteSpread),
		"paletteSaturation": rng(s.PaletteSaturation), "paletteLightness": rng(s.PaletteLightness),
		"familyWeights": weights, "cloudAmplitude": rng(s.CloudAmplitude), "cloudCell": rng(s.CloudCell),
		"lineCount": []any{float64(s.LineCount[0]), float64(s.LineCount[1])}, "lineWidth": rng(s.LineWidth),
		"lineOpacity": rng(s.LineOpacity), "grain": rng(s.Grain), "ditherPhase": float64(s.DitherPhase),
		"glyphSaturation": rng(s.GlyphSaturation), "glyphLightness": rng(s.GlyphLightness),
		"glyphHueJitter": s.GlyphHueJitter, "glyphOutline": float64(s.GlyphOutline),
		"glyphShadow": map[string]any{
			"dx": float64(s.GlyphShadow.DX), "dy": float64(s.GlyphShadow.DY), "opacity": s.GlyphShadow.Opacity,
		},
		"droppedGlyphs": dropped, "decoyVariation": s.DecoyVariation,
	}
}

func sameJSON(t *testing.T, what string, got any, want json.RawMessage) {
	t.Helper()
	var w any
	if err := json.Unmarshal(want, &w); err != nil {
		t.Fatal(err)
	}
	if g, wv := canon(t, got), canon(t, w); g != wv {
		t.Errorf("%s\n got  %s\n want %s", what, g, wv)
	}
}

func TestStylesMatchNode(t *testing.T) {
	f := loadFixtures(t)
	sameJSON(t, "default style", styleMap(&DefaultStyle), f.DefaultStyle)
	if len(f.Derived) != 12 {
		t.Fatalf("derived style fixtures = %d, want 12", len(f.Derived))
	}
	for _, d := range f.Derived {
		s := DeriveStyle(d.Secret)
		sameJSON(t, "style of "+d.Secret, styleMap(&s), d.Style)
		var names []string
		for _, k := range allowedGlyphs(&s, allIconKinds, 8) {
			names = append(names, k.String())
		}
		if canon(t, names) != canon(t, d.Allowed) {
			t.Errorf("allowed glyphs of %q differ", d.Secret)
		}
	}
	for _, c := range f.StyleSecret {
		if got := DefaultStyleSecret(c.Secret); got != c.Derived {
			t.Errorf("DefaultStyleSecret(%q) = %s, want %s", c.Secret, got, c.Derived)
		}
	}
}

func TestNormalizeAccessibleAnswerMatchesNode(t *testing.T) {
	cases := loadFixtures(t).Accessible
	for _, c := range cases {
		if got := NormalizeAccessibleAnswer(c.Raw); got != c.Normalized {
			t.Errorf("normalize(%q) = %q, want %q", c.Raw, got, c.Normalized)
		}
	}
	t.Logf("%d accessible normalization cases", len(cases))
}

func TestNumHelpersMatchNode(t *testing.T) {
	num := loadFixtures(t).Num
	for _, c := range num["round"] {
		if got := jsrt.Round(c[0]); got != c[1] {
			t.Errorf("round(%v) = %v, want %v", c[0], got, c[1])
		}
	}
	for _, c := range num["byte"] {
		if got := float64(jsrt.Byte(c[0])); got != c[1] {
			t.Errorf("byte(%v) = %v, want %v", c[0], got, c[1])
		}
	}
	for _, c := range num["f32"] {
		if got := float64(float32(c[0])); got != c[1] {
			t.Errorf("f32(%v) = %v, want %v", c[0], got, c[1])
		}
	}
	for _, c := range num["mod"] {
		if got := math.Mod(c[0], c[1]); got != c[2] {
			t.Errorf("mod(%v, %v) = %v, want %v", c[0], c[1], got, c[2])
		}
	}
	if jsrt.Byte(math.NaN()) != 0 || jsrt.Byte(math.Inf(1)) != 255 || jsrt.Byte(math.Inf(-1)) != 0 {
		t.Error("byte store of NaN / Infinity")
	}
}
