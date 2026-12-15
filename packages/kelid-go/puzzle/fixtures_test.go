package puzzle

import (
	"bytes"
	"compress/zlib"
	"crypto/sha256"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"sync"
	"testing"
)

const fixtureDir = "../../kelid-php/tests/Fixtures"

// pngReport is the structure summary of a PNG stored in the fixtures.
type pngReport struct {
	Width     int      `json:"width"`
	Height    int      `json:"height"`
	Chunks    []string `json:"chunks"`
	IHDR      string   `json:"ihdr"`
	PLTE      *string  `json:"plte"`
	Other     *string  `json:"other"`
	IDAT      string   `json:"idat"`
	IDATBytes int      `json:"idatBytes"`
	ColorType int      `json:"colorType"`
}

// vector is one golden puzzle of puzzle-vectors.json.
type vector struct {
	Type       string          `json:"type"`
	Seed       uint32          `json:"seed"`
	Style      int             `json:"style"`
	Locale     *string         `json:"locale"`
	Public     json.RawMessage `json:"public"`
	AnswerJSON string          `json:"answerJson"`
	Image      pngReport       `json:"image"`
	Piece      *pngReport      `json:"piece"`
	FullPng    string          `json:"fullPng"`
}

type fixtureFile struct {
	StyleSecrets []string               `json:"styleSecrets"`
	Vectors      []vector               `json:"vectors"`
	Slow         []vector               `json:"slow"`
	Glyphs       []glyphFixture         `json:"glyphs"`
	Pieces       []pieceFixture         `json:"pieces"`
	SeededRng    []seededFixture        `json:"seededRng"`
	DefaultStyle json.RawMessage        `json:"defaultStyle"`
	Derived      []derivedFixture       `json:"derivedStyles"`
	StyleSecret  []secretFixture        `json:"styleSecretDerivation"`
	Accessible   []accessibleCase       `json:"accessible"`
	Num          map[string][][]float64 `json:"num"`
}

type glyphFixture struct {
	Kind  string `json:"kind"`
	Masks []struct {
		CX     float64 `json:"cx"`
		CY     float64 `json:"cy"`
		Radius float64 `json:"radius"`
		Angle  float64 `json:"angle"`
		Mirror bool    `json:"mirror"`
		X0     int     `json:"x0"`
		Y0     int     `json:"y0"`
		Width  int     `json:"width"`
		Height int     `json:"height"`
		Sha    string  `json:"sha"`
	} `json:"masks"`
	Drawn []struct {
		Style int    `json:"style"`
		Sha   string `json:"sha"`
	} `json:"drawn"`
}

type pieceFixture struct {
	Kind   string  `json:"kind"`
	Seed   uint32  `json:"seed"`
	Size   float64 `json:"size"`
	X0     int     `json:"x0"`
	Y0     int     `json:"y0"`
	Width  int     `json:"width"`
	Height int     `json:"height"`
	Sha    string  `json:"sha"`
	Next   float64 `json:"next"`
}

type seededFixture struct {
	Seed       uint32    `json:"seed"`
	Floats     []float64 `json:"floats"`
	PixelNoise []float64 `json:"pixelNoise"`
	Raw        []float64 `json:"raw"`
}

type derivedFixture struct {
	Secret  string          `json:"secret"`
	Style   json.RawMessage `json:"style"`
	Allowed []string        `json:"allowed"`
}

type secretFixture struct {
	Secret  string `json:"secret"`
	Derived string `json:"derived"`
}

type accessibleCase struct {
	Raw        string `json:"raw"`
	Normalized string `json:"normalized"`
}

var (
	fixturesOnce sync.Once
	fixtures     fixtureFile
	fixturesErr  error
)

// loadFixtures reads the golden vectors made by the Node reference.
func loadFixtures(t testing.TB) *fixtureFile {
	t.Helper()
	fixturesOnce.Do(func() {
		data, err := os.ReadFile(filepath.Join(fixtureDir, "puzzle-vectors.json"))
		if err != nil {
			fixturesErr = err
			return
		}
		fixturesErr = json.Unmarshal(data, &fixtures)
	})
	if fixturesErr != nil {
		t.Fatalf("fixtures: %v", fixturesErr)
	}
	return &fixtures
}

func shaHex(b []byte) string {
	sum := sha256.Sum256(b)
	return hex.EncodeToString(sum[:])
}

// parsedPng is a PNG split into the parts the fixtures compare.
type parsedPng struct {
	report pngReport
	raw    []byte
	plte   []byte
}

// inspectPng mirrors tools/lib/png-inspect.mjs.
func inspectPng(png []byte) (*parsedPng, error) {
	if len(png) < 8 || !bytes.Equal(png[:8], []byte("\x89PNG\r\n\x1a\n")) {
		return nil, fmt.Errorf("not a PNG")
	}
	var (
		chunks   []string
		idat     []byte
		other    = sha256.New()
		hasOther bool
		ihdr     []byte
		plte     []byte
	)
	for off := 8; off < len(png); {
		length := int(binary.BigEndian.Uint32(png[off:]))
		kind := string(png[off+4 : off+8])
		data := png[off+8 : off+8+length]
		off += 12 + length
		if kind != "IDAT" || len(chunks) == 0 || chunks[len(chunks)-1] != "IDAT" {
			chunks = append(chunks, kind)
		}
		switch kind {
		case "IDAT":
			idat = append(idat, data...)
		case "IHDR":
			ihdr = data
		case "PLTE":
			plte = data
		case "IEND":
		default:
			other.Write([]byte(kind))
			other.Write(data)
			hasOther = true
		}
	}
	zr, err := zlib.NewReader(bytes.NewReader(idat))
	if err != nil {
		return nil, err
	}
	raw, err := io.ReadAll(zr)
	if err != nil {
		return nil, err
	}
	p := &parsedPng{raw: raw, plte: plte}
	p.report = pngReport{
		Width: int(binary.BigEndian.Uint32(ihdr)), Height: int(binary.BigEndian.Uint32(ihdr[4:])),
		Chunks: chunks, IHDR: shaHex(ihdr), IDAT: shaHex(raw), IDATBytes: len(raw), ColorType: int(ihdr[9]),
	}
	if plte != nil {
		s := shaHex(plte)
		p.report.PLTE = &s
	}
	if hasOther {
		s := hex.EncodeToString(other.Sum(nil))
		p.report.Other = &s
	}
	return p, nil
}

// decodePng reverses the row filters of an 8 bit PNG.
func decodePng(png []byte) (width, height, colorType int, palette, pixels []byte, err error) {
	p, err := inspectPng(png)
	if err != nil {
		return 0, 0, 0, nil, nil, err
	}
	bpp := map[int]int{3: 1, 6: 4, 2: 3}[p.report.ColorType]
	if bpp == 0 {
		return 0, 0, 0, nil, nil, fmt.Errorf("unsupported colour type")
	}
	w, h := p.report.Width, p.report.Height
	rowBytes := w * bpp
	prev := make([]byte, rowBytes)
	for row := 0; row < h; row++ {
		base := row * (rowBytes + 1)
		filter := p.raw[base]
		line := append([]byte(nil), p.raw[base+1:base+1+rowBytes]...)
		for i := range line {
			var a, b, c int
			if i >= bpp {
				a, c = int(line[i-bpp]), int(prev[i-bpp])
			}
			b = int(prev[i])
			var add int
			switch filter {
			case 1:
				add = a
			case 2:
				add = b
			case 3:
				add = (a + b) >> 1
			case 4:
				pp := a + b - c
				pa, pb, pc := abs(pp-a), abs(pp-b), abs(pp-c)
				switch {
				case pa <= pb && pa <= pc:
					add = a
				case pb <= pc:
					add = b
				default:
					add = c
				}
			}
			line[i] = byte(int(line[i]) + add)
		}
		pixels = append(pixels, line...)
		prev = line
	}
	return w, h, p.report.ColorType, p.plte, pixels, nil
}
