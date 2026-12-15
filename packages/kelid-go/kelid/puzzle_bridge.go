package kelid

// This is the ONLY file of the core that touches the puzzle renderer and the
// motion check, through the contract in puzzle/contract.go. Everything else in
// the core is written against the small types below, so when the real puzzle
// and motion packages land, adjusting this file is all that can break.
//
// Identifiers used (see the contract):
//
//	puzzle.DefaultStyleSecret, puzzle.DeriveStyle, puzzle.GeneratorOptions
//	  (fields Style, Locale, MaxPending), puzzle.NewGenerator,
//	  (*puzzle.Generator).Generate, puzzle.CheckAnswer, puzzle.GenerateAccessible,
//	  puzzle.DataURL
//	motion.Check, motion.Input (fields Type, Input, Trace, X, Y, Piece{Size,
//	  StartX, StartY}, Taps, Angle, Scale, Click, ElapsedMs), motion.Limits,
//	  motion.DefaultLimits. motion.Check is read as (reason, ok) with ok true
//	  when the trace passes.

import (
	"context"
	"errors"

	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/kerr"
	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/motion"
	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/puzzle"
	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/wire"
)

// TraceLimits tunes the motion check (the reference's TraceLimits).
type TraceLimits = motion.Limits

// DefaultTraceLimits are the reference's default limits.
var DefaultTraceLimits = motion.DefaultLimits

// newDefaultSource builds the real puzzle generator.
func newDefaultSource(secret, styleSecret, locale string, maxPending int) (PuzzleSource, error) {
	if styleSecret == "" {
		styleSecret = puzzle.DefaultStyleSecret(secret)
	}
	style := puzzle.DeriveStyle(styleSecret)
	g, err := puzzle.NewGenerator(puzzle.GeneratorOptions{
		Style:      &style,
		Locale:     locale,
		MaxPending: maxPending,
	})
	if err != nil {
		return nil, err
	}
	return generatorSource{g}, nil
}

type generatorSource struct{ g *puzzle.Generator }

func (s generatorSource) Generate(ctx context.Context, t wire.Type) (*puzzle.Generated, error) {
	gen, err := s.g.Generate(ctx, t)
	if errors.Is(err, puzzle.ErrBusy) {
		return nil, &kerr.Error{Code: kerr.Busy, Message: "The puzzle generator is busy", RetryAfterSeconds: 1, Err: err}
	}
	return gen, err
}

// checkAnswer judges the answer part of a solution.
func checkAnswer(a puzzle.Answer, s *wire.Solution) bool { return puzzle.CheckAnswer(a, s) }

// defaultAccessible draws the accessible challenge (English, whatever the locale).
func defaultAccessible(Random) (prompt, expected string) {
	prompt, a := puzzle.GenerateAccessible()
	return prompt, a.Expected
}

// dataURL is the data: URL of a PNG.
func dataURL(png []byte) string { return puzzle.DataURL(png) }

// checkTrace runs the motion check; it returns the finding, or "" when the
// trace is acceptable.
func checkTrace(in traceInput, limits TraceLimits) string {
	mi := motion.Input{
		Type: wire.Type(in.Type), Input: in.Input, Trace: in.Trace, X: in.X, Y: in.Y, Taps: in.Taps,
		Angle: in.Angle, Scale: in.Scale, Click: in.Click, ElapsedMs: in.ElapsedMs,
	}
	if in.Piece != nil {
		mi.Piece = &motion.Piece{Size: in.Piece.Size, StartX: in.Piece.StartX, StartY: in.Piece.StartY}
	}
	reason, ok := motion.Check(mi, limits)
	if ok {
		return ""
	}
	return reason
}
