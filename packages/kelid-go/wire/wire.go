// Package wire holds the types shared by every part of Kelid and the JSON
// wire format exchanged with the <kelid-captcha> element. It is a port of
// packages/kelid/src/types.ts; field names and JSON keys must stay identical
// so the unchanged web component works with this server.
package wire

import "time"

// Type is a puzzle type.
type Type string

// The 11 built-in puzzle types.
const (
	Slider  Type = "slider"
	Rotate  Type = "rotate"
	Icons   Type = "icons"
	Swap    Type = "swap"
	Pair    Type = "pair"
	Shadow  Type = "shadow"
	Ring    Type = "ring"
	Gobang  Type = "gobang"
	Odd     Type = "odd"
	Scale   Type = "scale"
	Keypath Type = "keypath"
)

// Types lists every built-in type in the reference order.
var Types = []Type{Slider, Rotate, Icons, Swap, Pair, Shadow, Ring, Gobang, Odd, Scale, Keypath}

// DefaultTypes is every type except Scale (a one-number answer is guessed
// about 10% of the time; opt in explicitly).
var DefaultTypes = []Type{Slider, Rotate, Icons, Swap, Pair, Shadow, Ring, Gobang, Odd, Keypath}

// Valid reports whether t is a built-in type.
func (t Type) Valid() bool {
	for _, k := range Types {
		if k == t {
			return true
		}
	}
	return false
}

// Level is what a challenge asks for.
type Level string

// Levels, weakest first.
const (
	LevelPow      Level = "pow"
	LevelCheckbox Level = "checkbox"
	LevelCaptcha  Level = "captcha"
)

// Rank orders levels: a solved higher level satisfies a lower requirement.
func (l Level) Rank() int {
	switch l {
	case LevelPow:
		return 0
	case LevelCheckbox:
		return 1
	case LevelCaptcha:
		return 2
	}
	return -1
}

// FailureReason is why a solution was refused. Expired: never judged;
// Invalid: judged and failed; Escalate (checkbox only): valid but doubtful,
// ask for a puzzle (not a failure).
type FailureReason string

// Failure reasons.
const (
	ReasonExpired  FailureReason = "expired"
	ReasonInvalid  FailureReason = "invalid"
	ReasonEscalate FailureReason = "escalate"
)

// Limits on client-supplied arrays.
const (
	MaxTraceSamples = 400
	MaxTaps         = 6
)

// CheckboxBoxMin and CheckboxBoxMax bound the reported checkbox edge (CSS px).
const (
	CheckboxBoxMin = 8
	CheckboxBoxMax = 600
)

// Input is how the puzzle or checkbox was operated.
type Input string

// Inputs.
const (
	InputPointer  Input = "pointer"
	InputKeyboard Input = "keyboard"
	InputTouch    Input = "touch"
)

// Point is a position in image pixels.
type Point struct {
	X float64 `json:"x"`
	Y float64 `json:"y"`
}

// TraceSample is one pointer or key sample; T is ms since the first sample.
type TraceSample struct {
	T float64 `json:"t"`
	X float64 `json:"x"`
	Y float64 `json:"y"`
}

// Size is a width and height.
type Size struct {
	Width  float64 `json:"width"`
	Height float64 `json:"height"`
}

// Solution is the answer the browser sends. Optional fields are pointers so
// "absent" and "zero" stay distinct, as in the reference implementation.
type Solution struct {
	ID        string        `json:"id"`
	PowNumber float64       `json:"powNumber"`
	Type      string        `json:"type,omitempty"` // a Type, or "checkbox"
	X         *float64      `json:"x,omitempty"`
	Y         *float64      `json:"y,omitempty"`
	Angle     *float64      `json:"angle,omitempty"`
	Scale     *float64      `json:"scale,omitempty"`
	Taps      []Point       `json:"taps,omitempty"`
	Text      *string       `json:"text,omitempty"`
	Input     Input         `json:"input,omitempty"`
	Trace     []TraceSample `json:"trace,omitempty"`
	Click     *Point        `json:"click,omitempty"`
	Box       *Size         `json:"box,omitempty"`
	ElapsedMs *float64      `json:"elapsedMs,omitempty"`
}

// PowChallenge holds the proof-of-work parameters (ALTCHA-style SHA-256).
type PowChallenge struct {
	Algorithm string `json:"algorithm"` // always "SHA-256"
	Salt      string `json:"salt"`
	Challenge string `json:"challenge"` // lowercase hex SHA-256 of salt + decimal(n)
	MaxNumber int64  `json:"maxNumber"`
	Signature string `json:"signature"`
}

// Challenge is what the server sends to the browser.
type Challenge struct {
	ID          string        `json:"id"`
	Level       Level         `json:"level"`
	Type        Type          `json:"type,omitempty"`
	Accessible  bool          `json:"accessible,omitempty"`
	Prompt      string        `json:"prompt,omitempty"`
	Image       string        `json:"image,omitempty"`
	Piece       string        `json:"piece,omitempty"`
	Width       int           `json:"width,omitempty"`
	Height      int           `json:"height,omitempty"`
	PieceWidth  int           `json:"pieceWidth,omitempty"`
	PieceHeight int           `json:"pieceHeight,omitempty"`
	Count       int           `json:"count,omitempty"`
	Columns     int           `json:"columns,omitempty"`
	Rows        int           `json:"rows,omitempty"`
	Pow         *PowChallenge `json:"pow,omitempty"`
	IssuedAt    time.Time     `json:"issuedAt"`
	ExpiresAt   time.Time     `json:"expiresAt"`
}
