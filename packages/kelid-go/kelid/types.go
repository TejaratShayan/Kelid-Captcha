package kelid

import (
	"bytes"
	"crypto/rand"
	"encoding/json"
	"math/big"
	"time"

	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/internal/proof"
	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/kerr"
	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/wire"
)

// Proof is evidence that a challenge was just verified. Only Kelid.Verify (and
// the gate's out-of-band pass) can produce one: its fields are unexported and
// the minting function is internal to this module.
type Proof = proof.Proof

// Error is the infrastructure and configuration error (see package kerr).
type Error = kerr.Error

// Verdict is the result of Verify. A wrong answer is a failed Verdict, never an
// error. When OK, Proof is set; otherwise Reason says why: expired (never
// judged, a fresh puzzle is the remedy), invalid (judged and failed), or
// escalate (checkbox only: valid but doubtful, ask for a puzzle; it is not a
// failure and must never be shown as one). The reason never says which check failed.
type Verdict struct {
	OK     bool
	Reason wire.FailureReason
	Proof  *Proof
}

// Challenge is what the server sends to the browser. It is a wire.Challenge
// that marshals exactly like the reference: JavaScript key order and ISO
// timestamps with milliseconds ("2023-11-14T22:13:20.000Z").
type Challenge struct{ wire.Challenge }

// iso is Date.prototype.toISOString.
func iso(t time.Time) string { return t.UTC().Format("2006-01-02T15:04:05.000Z") }

// MarshalJSON writes the challenge in the reference key order.
func (c Challenge) MarshalJSON() ([]byte, error) {
	return marshal(struct {
		ID          string             `json:"id"`
		Level       wire.Level         `json:"level"`
		Accessible  bool               `json:"accessible,omitempty"`
		Prompt      string             `json:"prompt,omitempty"`
		Type        wire.Type          `json:"type,omitempty"`
		Image       string             `json:"image,omitempty"`
		Width       int                `json:"width,omitempty"`
		Height      int                `json:"height,omitempty"`
		Piece       string             `json:"piece,omitempty"`
		PieceWidth  int                `json:"pieceWidth,omitempty"`
		PieceHeight int                `json:"pieceHeight,omitempty"`
		Count       int                `json:"count,omitempty"`
		Columns     int                `json:"columns,omitempty"`
		Rows        int                `json:"rows,omitempty"`
		Pow         *wire.PowChallenge `json:"pow,omitempty"`
		IssuedAt    string             `json:"issuedAt"`
		ExpiresAt   string             `json:"expiresAt"`
	}{c.ID, c.Level, c.Accessible, c.Prompt, c.Type, c.Image, c.Width, c.Height, c.Piece, c.PieceWidth, c.PieceHeight,
		c.Count, c.Columns, c.Rows, c.Pow, iso(c.IssuedAt), iso(c.ExpiresAt)})
}

// marshal is json.Marshal without HTML escaping, like JSON.stringify.
func marshal(v any) ([]byte, error) {
	var b bytes.Buffer
	enc := json.NewEncoder(&b)
	enc.SetEscapeHTML(false)
	if err := enc.Encode(v); err != nil {
		return nil, err
	}
	return bytes.TrimRight(b.Bytes(), "\n"), nil
}

// Event says what happened, for metrics and logs. It never contains the answer
// or a user identifier.
type Event struct {
	// Kind is "challenge" or "verify".
	Kind string
	// Type is a puzzle type, "accessible" or "none".
	Type string
	// Outcome (verify only): ok; unknown (no such challenge: expired, used or
	// never issued); mismatch; malformed; level; tampered; pow; wrong;
	// too-fast; trace; escalate (checkbox only).
	Outcome string
	// Finding (trace and escalate only) says which check fired; logs only.
	Finding string
}

// Random is the source of randomness for ids, salts, proof-of-work secrets and
// the choice of puzzle type. The default is crypto/rand; tests inject a
// deterministic one.
type Random interface {
	// Bytes returns n random bytes.
	Bytes(n int) []byte
	// Int returns a uniform integer in [lo, hi).
	Int(lo, hi int) int
}

// secureRandom is Random over crypto/rand.
type secureRandom struct{}

func (secureRandom) Bytes(n int) []byte {
	b := make([]byte, n)
	if _, err := rand.Read(b); err != nil {
		panic("kelid: crypto/rand failed: " + err.Error()) // rand.Read does not fail on supported platforms
	}
	return b
}

func (secureRandom) Int(lo, hi int) int {
	n, err := rand.Int(rand.Reader, big.NewInt(int64(hi-lo)))
	if err != nil {
		panic("kelid: crypto/rand failed: " + err.Error())
	}
	return lo + int(n.Int64())
}
