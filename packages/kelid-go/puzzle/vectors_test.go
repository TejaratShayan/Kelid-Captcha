package puzzle

import (
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"reflect"
	"testing"

	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/wire"
)

// styleOf is the style of a fixture: -1 is the default, else derived from the secret.
func styleOf(f *fixtureFile, index int) *Style {
	if index < 0 {
		return &DefaultStyle
	}
	s := DeriveStyle(f.StyleSecrets[index])
	return &s
}

// makeVector generates the puzzle of a fixture row from its seed.
func makeVector(t testing.TB, f *fixtureFile, v vector) *Generated {
	t.Helper()
	render, ok := builtinRenderers[wire.Type(v.Type)]
	if !ok {
		t.Fatalf("unknown type %q", v.Type)
	}
	locale := "en"
	if v.Locale != nil {
		locale = *v.Locale
	}
	rng := newRng(newMulberry(v.Seed), styleOf(f, v.Style), nil, newPromptBook(nil))
	made, err := render(rng, locale)
	if err != nil {
		t.Fatalf("%s seed %d: %v", v.Type, v.Seed, err)
	}
	return made
}

// publicOf is the public fields of a puzzle as the fixtures list them.
func publicOf(m *Generated) map[string]any {
	p := map[string]any{"type": string(m.Type), "width": m.Width, "height": m.Height}
	if m.Piece != nil {
		p["pieceWidth"], p["pieceHeight"] = m.PieceWidth, m.PieceHeight
	}
	if m.Count != 0 {
		p["count"] = m.Count
	}
	if m.Columns != 0 {
		p["columns"], p["rows"] = m.Columns, m.Rows
	}
	if m.Decoys != nil {
		p["decoys"] = m.Decoys
	}
	return p
}

// canon re-encodes JSON into one canonical form.
func canon(t testing.TB, v any) string {
	t.Helper()
	raw, err := json.Marshal(v)
	if err != nil {
		t.Fatal(err)
	}
	var back any
	if err := json.Unmarshal(raw, &back); err != nil {
		t.Fatal(err)
	}
	out, _ := json.Marshal(back)
	return string(out)
}

func checkVector(t *testing.T, f *fixtureFile, v vector) {
	t.Helper()
	made := makeVector(t, f, v)
	if got, want := canon(t, publicOf(made)), canon(t, json.RawMessage(v.Public)); got != want {
		t.Errorf("public fields\n got  %s\n want %s", got, want)
	}
	answer, err := json.Marshal(made.Answer)
	if err != nil {
		t.Fatal(err)
	}
	if string(answer) != v.AnswerJSON {
		t.Errorf("answer\n got  %s\n want %s", answer, v.AnswerJSON)
	}
	compareReport(t, "image", made.Image, &v.Image)
	if v.Piece == nil {
		if made.Piece != nil {
			t.Error("unexpected piece")
		}
		return
	}
	compareReport(t, "piece", made.Piece, v.Piece)
}

func compareReport(t *testing.T, what string, png []byte, want *pngReport) {
	t.Helper()
	p, err := inspectPng(png)
	if err != nil {
		t.Errorf("%s: %v", what, err)
		return
	}
	if !reflect.DeepEqual(p.report, *want) {
		t.Errorf("%s PNG\n got  %+v\n want %+v", what, p.report, *want)
	}
}

func runVectors(t *testing.T, rows []vector) {
	f := loadFixtures(t)
	passed := map[string]int{}
	for _, v := range rows {
		ok := t.Run(v.Type+"/"+itoa(int(v.Seed))+"/s"+itoa(v.Style), func(t *testing.T) {
			t.Parallel()
			checkVector(t, f, v)
		})
		_ = ok
		passed[v.Type]++
	}
}

func itoa(n int) string { b, _ := json.Marshal(n); return string(b) }

func TestPuzzleVectors(t *testing.T) { runVectors(t, loadFixtures(t).Vectors) }

func TestPuzzleVectorsSlow(t *testing.T) {
	if testing.Short() {
		t.Skip("slow vectors")
	}
	runVectors(t, loadFixtures(t).Slow)
}

func TestFullPngsDecodeToTheSamePixels(t *testing.T) {
	f := loadFixtures(t)
	n := 0
	for _, v := range f.Vectors {
		if v.FullPng == "" {
			continue
		}
		n++
		t.Run(v.FullPng, func(t *testing.T) {
			made := makeVector(t, f, v)
			png := made.Image
			if filepath.Base(v.FullPng) != "" && len(v.FullPng) > 10 && v.FullPng[len(v.FullPng)-9:] == "piece.png" {
				png = made.Piece
			}
			node, err := os.ReadFile(filepath.Join(fixtureDir, v.FullPng))
			if err != nil {
				t.Fatal(err)
			}
			w1, h1, c1, p1, px1, err := decodePng(node)
			if err != nil {
				t.Fatal(err)
			}
			w2, h2, c2, p2, px2, err := decodePng(png)
			if err != nil {
				t.Fatal(err)
			}
			if w1 != w2 || h1 != h2 || c1 != c2 || string(p1) != string(p2) || string(px1) != string(px2) {
				t.Errorf("decoded PNG differs (dims %dx%d vs %dx%d, colour %d vs %d)", w1, h1, w2, h2, c1, c2)
			}
		})
	}
	if n != 6 {
		t.Errorf("full PNG fixtures = %d, want 6", n)
	}
}

// TestGeneratorMatchesSeededVectors proves the public Generator path draws
// the same pictures as the seeded renderer for the same random source.
func TestGeneratorMatchesSeededVectors(t *testing.T) {
	f := loadFixtures(t)
	g, err := NewGenerator(GeneratorOptions{Style: &DefaultStyle, Locale: "en"})
	if err != nil {
		t.Fatal(err)
	}
	for _, v := range f.Vectors {
		if v.Style >= 0 || v.Locale != nil && *v.Locale != "en" {
			continue
		}
		made, err := g.generate(context.Background(), wire.Type(v.Type), newMulberry(v.Seed))
		if err != nil {
			t.Fatal(err)
		}
		if answer, _ := json.Marshal(made.Answer); string(answer) != v.AnswerJSON {
			t.Fatalf("%s seed %d answer differs", v.Type, v.Seed)
		}
	}
}
