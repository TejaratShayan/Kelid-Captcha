package motion

import (
	"math"

	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/puzzle"
	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/puzzle/jsrt"
	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/wire"
)

// TypeCheckbox is the Input.Type of the "I'm not a robot" box (the approach
// of the pointer to the box).
const TypeCheckbox wire.Type = "checkbox"

// Reasons of a rejected trace. They are for logs and metrics only.
const (
	ReasonNoTrace           = "no-trace"
	ReasonTooManySamples    = "too-many-samples"
	ReasonInvalidSample     = "invalid-sample"
	ReasonTimeGoesBackwards = "time-goes-backwards"
	ReasonNoClick           = "no-click"
	ReasonTooFewSamples     = "too-few-samples"
	ReasonTooFast           = "too-fast"
	ReasonTooSlow           = "too-slow"
	ReasonTeleport          = "teleport"
	ReasonImpossibleSpeed   = "impossible-speed"
	ReasonZeroIntervals     = "zero-intervals"
	ReasonNoMovement        = "no-movement"
	ReasonConstantSpeed     = "constant-speed"
	ReasonMetronome         = "metronome"
	ReasonRulerLine         = "ruler-line"
	ReasonPathMissesAnswer  = "path-does-not-reach-answer"
	ReasonTapsTraceDiffer   = "taps-and-trace-differ"
	ReasonTapsTooFast       = "taps-too-fast"
	ReasonTraceLongerView   = "trace-longer-than-view"
)

// keyStepMax is the largest turn of one key or button press in the widget (degrees).
const keyStepMax = 15.5

// Piece is the slider piece: its side and where it started (the tray).
type Piece struct {
	Size, StartX, StartY float64
}

// Input is what the trace check looks at: the interaction trace plus the
// claimed answer it must lead to. Fields a caller leaves out (nil) skip the
// comparison they feed.
type Input struct {
	// Type is a puzzle type, or TypeCheckbox.
	Type wire.Type
	// Input is how the puzzle was operated.
	Input wire.Input
	// Trace is the sampled path; nil when the client sent none.
	Trace []wire.TraceSample
	// X and Y are the slider's claimed piece position (top-left of the sprite).
	X, Y *float64
	// Piece is the slider piece's side and start.
	Piece *Piece
	// Taps are the claimed taps (the link types send exactly two: from, to).
	Taps []wire.Point
	// Angle is the claimed rotate/ring angle; Scale the claimed scale. Their
	// key traces end on the state they report (angle in x, scale times 100 in x).
	Angle, Scale *float64
	// Click is where the checkbox was activated; ElapsedMs how long it was on screen.
	Click     *wire.Point
	ElapsedMs *float64
}

// linkType reports whether a type is answered with two points (from, to).
func linkType(t wire.Type) bool {
	switch t {
	case wire.Swap, wire.Pair, wire.Shadow, wire.Gobang, wire.Keypath:
		return true
	}
	return false
}

// Check judges a trace. ok is true when it is accepted; otherwise reason says
// which rule rejected it. An empty trace is never accepted, whatever the
// limits say (the reference would fault on it).
func Check(in Input, l Limits) (reason string, ok bool) {
	reason = check(in, l)
	return reason, reason == ""
}

func check(in Input, l Limits) string {
	trace := in.Trace
	// A keyboard or touch activation has no pointer approach to look at.
	if in.Type == TypeCheckbox && in.Input != wire.InputPointer {
		return ""
	}
	if trace == nil {
		return ReasonNoTrace
	}
	// Bounded work: the transport limits the length, this keeps the function safe on its own.
	if len(trace) > wire.MaxTraceSamples {
		return ReasonTooManySamples
	}
	// NaN or infinity would make every comparison below false and so wave the trace through.
	for _, s := range trace {
		if !finite(s.T) || !finite(s.X) || !finite(s.Y) || s.T < 0 {
			return ReasonInvalidSample
		}
	}
	for i := 1; i < len(trace); i++ {
		if trace[i].T < trace[i-1].T {
			return ReasonTimeGoesBackwards
		}
	}
	switch {
	case in.Type == TypeCheckbox:
		return checkCheckbox(in, trace, l)
	case in.Type == wire.Icons:
		return checkTaps(in, trace, l)
	case in.Type == wire.Odd:
		return checkSingleTap(in, trace, l)
	case linkType(in.Type):
		return checkLink(in, trace, l)
	case in.Input == wire.InputKeyboard:
		return checkKeys(in, trace, l)
	}
	return checkDrag(in, trace, l)
}

func finite(v float64) bool { return !math.IsNaN(v) && !math.IsInf(v, 0) }

func dist(ax, ay, bx, by float64) float64 { return jsrt.Hypot(ax-bx, ay-by) }

// checkCheckbox: the samples are the pointer's approach inside the widget. It
// must move like a hand, end on the click, and not outlast the time the box was
// on screen.
func checkCheckbox(in Input, trace []wire.TraceSample, l Limits) string {
	if in.Click == nil {
		return ReasonNoClick
	}
	if len(trace) == 0 || float64(len(trace)) < l.MinCheckboxSamples {
		return ReasonTooFewSamples
	}
	motion := l
	motion.MinDragSamples = l.MinCheckboxSamples
	motion.MinDragDurationMs = l.MinCheckboxDurationMs
	if r := checkMotion(trace, motion); r != "" {
		return r
	}
	first, last := trace[0], trace[len(trace)-1]
	if dist(last.X, last.Y, in.Click.X, in.Click.Y) > l.CheckboxEndDistance {
		return ReasonPathMissesAnswer
	}
	// Samples are timed from the first one, so the approach cannot be longer than the view time.
	if in.ElapsedMs != nil && last.T-first.T > *in.ElapsedMs+50 {
		return ReasonTraceLongerView
	}
	return ""
}

func checkSingleTap(in Input, trace []wire.TraceSample, l Limits) string {
	// One tap, one sample: the widget records exactly the tap, so extra samples are made up.
	if len(in.Taps) != 1 || len(trace) != 1 {
		return ReasonTapsTraceDiffer
	}
	tap, last := in.Taps[0], trace[len(trace)-1]
	if dist(tap.X, tap.Y, last.X, last.Y) > l.TapMatchDistance {
		return ReasonTapsTraceDiffer
	}
	return ""
}

func checkDrag(in Input, trace []wire.TraceSample, l Limits) string {
	if r := checkMotion(trace, l); r != "" {
		return r
	}
	last := trace[len(trace)-1]
	path := pathLength(trace)
	if in.Type == wire.Slider && in.X != nil && in.Y != nil {
		// The pointer ends on the piece it dragged: inside the sprite box at the claimed position.
		var size float64
		if in.Piece != nil {
			size = in.Piece.Size
		}
		x, y := *in.X, *in.Y
		if last.X < x-8 || last.X > x+size+8 || last.Y < y-8 || last.Y > y+size+8 {
			return ReasonPathMissesAnswer
		}
		// The pointer must have travelled about as far as the piece did (start to answer).
		if in.Piece != nil {
			needed := dist(x, y, in.Piece.StartX, in.Piece.StartY)
			if path < needed*0.5-10 {
				return ReasonPathMissesAnswer
			}
		}
	}
	return ""
}

func pathLength(trace []wire.TraceSample) float64 {
	var path float64
	for i := 1; i < len(trace); i++ {
		a, b := trace[i-1], trace[i]
		path += dist(b.X, b.Y, a.X, a.Y)
	}
	return path
}

// checkMotion asks whether the motion looks like a hand (timing, speed,
// jitter). It is shared by every dragging puzzle.
func checkMotion(trace []wire.TraceSample, l Limits) string {
	// An empty trace has no first sample, whatever the minimum says.
	if len(trace) == 0 || float64(len(trace)) < l.MinDragSamples {
		return ReasonTooFewSamples
	}
	first, last := trace[0], trace[len(trace)-1]
	duration := last.T - first.T
	if duration < l.MinDragDurationMs {
		return ReasonTooFast
	}
	if duration > l.MaxDurationMs {
		return ReasonTooSlow
	}

	var speeds []float64
	gaps := make([]float64, 0, len(trace))
	zeroDt := 0
	var path float64
	for i := 1; i < len(trace); i++ {
		a, b := trace[i-1], trace[i]
		distance := dist(b.X, b.Y, a.X, a.Y)
		dt := b.T - a.T
		path += distance
		gaps = append(gaps, dt)
		if dt == 0 {
			zeroDt++
			if distance > l.MaxZeroDtJump {
				return ReasonTeleport
			}
			continue
		}
		speed := distance / dt
		if speed > l.MaxSpeed {
			return ReasonImpossibleSpeed
		}
		if distance > 0 {
			speeds = append(speeds, speed)
		}
	}
	if float64(zeroDt)/float64(len(trace)-1) > l.MaxZeroDtRatio {
		return ReasonZeroIntervals
	}
	if path < l.MinPathLength {
		return ReasonNoMovement
	}
	if len(speeds) >= 4 && variation(speeds) < l.MinSpeedVariation {
		return ReasonConstantSpeed
	}
	if len(trace) >= 12 && variation(gaps) == 0 {
		return ReasonMetronome
	}
	if lateralDeviation(trace) < l.MinLateralDeviation {
		return ReasonRulerLine
	}
	return ""
}

func checkKeys(in Input, trace []wire.TraceSample, l Limits) string {
	if len(trace) == 0 || float64(len(trace)) < l.MinKeySamples {
		return ReasonTooFewSamples
	}
	first, last := trace[0], trace[len(trace)-1]
	if last.T-first.T < l.MinDragDurationMs {
		return ReasonTooFast
	}
	if last.T-first.T > l.MaxDurationMs {
		return ReasonTooSlow
	}
	for i := 1; i < len(trace); i++ {
		if trace[i].T == trace[i-1].T {
			return ReasonZeroIntervals
		}
	}
	// Keyboard samples carry the piece position (x, y): the last one is the answer.
	if in.Type == wire.Slider && in.X != nil && in.Y != nil && dist(last.X, last.Y, *in.X, *in.Y) > 3 {
		return ReasonPathMissesAnswer
	}
	// No fixed-interval ("metronome") rule for keys: a held arrow key
	// auto-repeats at a constant rate and timestamps are whole milliseconds.
	if in.Type == wire.Rotate || in.Type == wire.Ring {
		// Every key press turns by at most keyStepMax degrees, from upright at the start.
		for i := 1; i < len(trace); i++ {
			if puzzle.AngleDistance(trace[i].X, trace[i-1].X) > keyStepMax {
				return ReasonImpossibleSpeed
			}
		}
		if in.Angle != nil {
			if puzzle.AngleDistance(last.X, *in.Angle) > 0.5 {
				return ReasonPathMissesAnswer
			}
			// Fewer presses than the distance needs: the trace was cut or made up.
			if float64(len(trace)) < math.Floor(puzzle.AngleDistance(*in.Angle, 0)/keyStepMax) {
				return ReasonTooFewSamples
			}
		}
	}
	if in.Type == wire.Scale && in.Scale != nil && math.Abs(last.X-*in.Scale*100) > 1 {
		return ReasonPathMissesAnswer
	}
	return ""
}

// checkLink: two points, made by one drag (grab, move, drop), by two separate
// taps, or with the keys. The trace must lead exactly to the claimed points.
func checkLink(in Input, trace []wire.TraceSample, l Limits) string {
	if len(in.Taps) != 2 {
		return ReasonTapsTraceDiffer
	}
	from, to := in.Taps[0], in.Taps[1]
	if len(trace) == 0 {
		return ReasonTooFewSamples
	}
	first, last := trace[0], trace[len(trace)-1]
	at := func(s wire.TraceSample, tap wire.Point) bool {
		return dist(s.X, s.Y, tap.X, tap.Y) <= l.LinkEndDistance
	}

	if in.Input == wire.InputKeyboard {
		if r := checkKeys(in, trace, l); r != "" {
			return r
		}
		if at(last, to) {
			return ""
		}
		return ReasonPathMissesAnswer
	}
	if len(trace) == 2 {
		// Two separate taps.
		if !at(first, from) || !at(last, to) {
			return ReasonTapsTraceDiffer
		}
		gap := last.T - first.T
		if gap < l.MinLinkTapGapMs {
			return ReasonTapsTooFast
		}
		if gap > l.MaxDurationMs {
			return ReasonTooSlow
		}
		return ""
	}
	if r := checkMotion(trace, l); r != "" {
		return r
	}
	if !at(first, from) || !at(last, to) {
		return ReasonPathMissesAnswer
	}
	// The pointer must have travelled about as far as from one point to the other.
	needed := dist(to.X, to.Y, from.X, from.Y)
	if pathLength(trace) < needed*0.5-10 {
		return ReasonPathMissesAnswer
	}
	return ""
}

func checkTaps(in Input, trace []wire.TraceSample, l Limits) string {
	taps := in.Taps
	if len(taps) == 0 || len(trace) != len(taps) {
		return ReasonTapsTraceDiffer
	}
	for i, tap := range taps {
		if dist(tap.X, tap.Y, trace[i].X, trace[i].Y) > l.TapMatchDistance {
			return ReasonTapsTraceDiffer
		}
	}
	gaps := make([]float64, 0, len(trace))
	for i := 1; i < len(trace); i++ {
		gap := trace[i].T - trace[i-1].T
		if gap < l.MinTapGapMs {
			return ReasonTapsTooFast
		}
		gaps = append(gaps, gap)
	}
	span := trace[len(trace)-1].T - trace[0].T
	if span < l.MinTapSpanMs {
		return ReasonTooFast
	}
	if span > l.MaxDurationMs {
		return ReasonTooSlow
	}
	if len(gaps) >= 2 && variation(gaps) == 0 {
		return ReasonMetronome
	}
	return ""
}

// variation is the standard deviation divided by the mean (0 for an empty or
// constant list).
func variation(values []float64) float64 {
	if len(values) == 0 {
		return 0
	}
	var sum float64
	for _, v := range values {
		sum += v
	}
	mean := sum / float64(len(values))
	if mean == 0 {
		return 0
	}
	var squares float64
	for _, v := range values {
		d := v - mean
		squares += d * d
	}
	return math.Sqrt(squares/float64(len(values))) / mean
}

// lateralDeviation is the largest distance of a sample from the straight line
// first to last (the distance from the first sample if they coincide).
func lateralDeviation(trace []wire.TraceSample) float64 {
	a, b := trace[0], trace[len(trace)-1]
	dx, dy := b.X-a.X, b.Y-a.Y
	length := jsrt.Hypot(dx, dy)
	var widest float64
	for _, s := range trace {
		var d float64
		if length == 0 {
			d = dist(s.X, s.Y, a.X, a.Y)
		} else {
			d = math.Abs(dy*(s.X-a.X)-dx*(s.Y-a.Y)) / length
		}
		if d > widest {
			widest = d
		}
	}
	return widest
}
