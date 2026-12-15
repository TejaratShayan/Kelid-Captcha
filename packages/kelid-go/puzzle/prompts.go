package puzzle

import "strings"

// PromptSpec is the prompt drawn into the icons picture.
type PromptSpec struct {
	// Text is the instruction, e.g. "Tap in order".
	Text string
	// Digits are the four numerals shown next to the icons.
	Digits [4]string
	// RTL lays the prompt out right to left.
	RTL bool
	// Glyphs are optional extra glyph outlines (Unicode code point to glyph)
	// needed by Text and Digits.
	Glyphs map[rune]PromptGlyph
}

var (
	promptFa = PromptSpec{Text: "به ترتیب لمس کنید", Digits: [4]string{"۱", "۲", "۳", "۴"}, RTL: true}
	promptEn = PromptSpec{Text: "Tap in order", Digits: [4]string{"1", "2", "3", "4"}}
)

// promptBook holds the prompt locales of one generator (the built-in fa and en
// plus registered ones) and the extra glyph outlines they bring.
type promptBook struct {
	locales map[string]PromptSpec
	glyphs  map[rune]PromptGlyph
}

// newPromptBook registers custom prompts by lower-cased locale code.
func newPromptBook(custom map[string]PromptSpec) *promptBook {
	b := &promptBook{locales: map[string]PromptSpec{}, glyphs: map[rune]PromptGlyph{}}
	for code, spec := range custom {
		key := strings.ToLower(strings.TrimSpace(code))
		if key == "" {
			continue
		}
		for r, g := range spec.Glyphs {
			b.glyphs[r] = g
		}
		b.locales[key] = spec
	}
	return b
}

// resolve picks the prompt of a locale: a registered one by full code or
// language, else Persian for fa, else English.
func (b *promptBook) resolve(locale string) PromptSpec {
	key := strings.ToLower(strings.TrimSpace(locale))
	primary, _, _ := strings.Cut(key, "-")
	if b != nil {
		if s, ok := b.locales[key]; ok {
			return s
		}
		if s, ok := b.locales[primary]; ok {
			return s
		}
	}
	if primary == "fa" {
		return promptFa
	}
	return promptEn
}

func (b *promptBook) extraGlyphs() map[rune]PromptGlyph {
	if b == nil {
		return nil
	}
	return b.glyphs
}
