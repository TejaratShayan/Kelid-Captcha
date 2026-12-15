// Package proof holds the evidence type of a verified challenge. It is internal
// so that only packages of this module (kelid.Verify, gate.PassOutOfBand) can
// call Mint; kelid re-exports the type as kelid.Proof. The fields are
// unexported, so no code outside this package can construct a verified Proof
// (the zero value is not verified).
package proof

import (
	"time"

	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/wire"
)

// Proof is evidence that a challenge was just verified. A clearance can only be
// granted with one, so a clearance can never be minted without a verified answer.
type Proof struct {
	action     string
	level      wire.Level
	typ        wire.Type
	bindTo     string
	verifiedAt time.Time
	accessible bool
	input      wire.Input
	minted     bool
}

// Mint creates a verified proof. Only importable inside the module.
func Mint(action string, level wire.Level, typ wire.Type, bindTo string, verifiedAt time.Time, accessible bool, input wire.Input) *Proof {
	return &Proof{action: action, level: level, typ: typ, bindTo: bindTo, verifiedAt: verifiedAt, accessible: accessible, input: input, minted: true}
}

// Verified reports whether the proof was minted by Verify (false for the zero value and nil).
func (p *Proof) Verified() bool { return p != nil && p.minted }

// Action is the action the challenge was issued for.
func (p *Proof) Action() string { return p.action }

// Level is the level that was solved.
func (p *Proof) Level() wire.Level { return p.level }

// Type is the puzzle type, empty for pow, checkbox and accessible challenges.
func (p *Proof) Type() wire.Type { return p.typ }

// BindTo is the binding presented at verification, empty when none.
func (p *Proof) BindTo() string { return p.bindTo }

// VerifiedAt is when the solution was verified.
func (p *Proof) VerifiedAt() time.Time { return p.verifiedAt }

// Accessible is true when verified via the opt-in accessible non-visual
// challenge (which does not grant a clearance).
func (p *Proof) Accessible() bool { return p.accessible }

// Input is how a checkbox was operated, empty for other levels.
func (p *Proof) Input() wire.Input { return p.input }
