package motion

import (
	"fmt"
	"math"
	"reflect"
)

// Limits are the tunable limits of the trace check (the reference
// TRACE_LIMITS). The JSON names are the reference field names.
type Limits struct {
	// MinDragSamples is the fewest samples of a drag.
	MinDragSamples float64 `json:"minDragSamples"`
	// MinKeySamples is the fewest samples of a key trace.
	MinKeySamples float64 `json:"minKeySamples"`
	// MinDragDurationMs is the shortest drag (also the shortest key trace).
	MinDragDurationMs float64 `json:"minDragDurationMs"`
	// MaxDurationMs is the longest trace.
	MaxDurationMs float64 `json:"maxDurationMs"`
	// MaxZeroDtRatio is the largest share of samples with the same timestamp as the previous one.
	MaxZeroDtRatio float64 `json:"maxZeroDtRatio"`
	// MaxSpeed is in pixels per millisecond (image pixels): ~10 000 px/s is beyond any hand.
	MaxSpeed float64 `json:"maxSpeed"`
	// MaxZeroDtJump is the largest jump (pixels) between two samples of the same timestamp.
	MaxZeroDtJump float64 `json:"maxZeroDtJump"`
	// MinSpeedVariation is the coefficient of variation of the segment speeds below which the motion is "constant".
	MinSpeedVariation float64 `json:"minSpeedVariation"`
	// MinLateralDeviation is the largest distance (pixels) of the path from the straight chord below which it is a ruler line.
	MinLateralDeviation float64 `json:"minLateralDeviation"`
	// MinPathLength is the shortest path (pixels).
	MinPathLength float64 `json:"minPathLength"`
	// MinTapGapMs is the shortest gap between two taps.
	MinTapGapMs float64 `json:"minTapGapMs"`
	// MinTapSpanMs is the shortest span of a tap sequence.
	MinTapSpanMs float64 `json:"minTapSpanMs"`
	// TapMatchDistance is how far (pixels) a tap sample may be from the claimed tap.
	TapMatchDistance float64 `json:"tapMatchDistance"`
	// MinLinkTapGapMs is the shortest gap between the two taps of a link puzzle.
	MinLinkTapGapMs float64 `json:"minLinkTapGapMs"`
	// LinkEndDistance is how far (pixels) a link drag may start and end from the claimed points.
	LinkEndDistance float64 `json:"linkEndDistance"`
	// LinkTapSlop is the distance (pixels) below which a pointer gesture is a tap, not a drag (client rule).
	LinkTapSlop float64 `json:"linkTapSlop"`
	// MinCheckboxSamples is the fewest samples of a checkbox approach.
	MinCheckboxSamples float64 `json:"minCheckboxSamples"`
	// MinCheckboxDurationMs is the shortest checkbox approach.
	MinCheckboxDurationMs float64 `json:"minCheckboxDurationMs"`
	// CheckboxEndDistance is how close (pixels) the approach must end to where the box was clicked.
	CheckboxEndDistance float64 `json:"checkboxEndDistance"`
}

// DefaultLimits are the reference limits.
var DefaultLimits = Limits{
	MinDragSamples:        8,
	MinKeySamples:         3,
	MinDragDurationMs:     300,
	MaxDurationMs:         180_000,
	MaxZeroDtRatio:        0.3,
	MaxSpeed:              10,
	MaxZeroDtJump:         25,
	MinSpeedVariation:     0.08,
	MinLateralDeviation:   0.6,
	MinPathLength:         15,
	MinTapGapMs:           120,
	MinTapSpanMs:          700,
	TapMatchDistance:      3,
	MinLinkTapGapMs:       250,
	LinkEndDistance:       3,
	LinkTapSlop:           12,
	MinCheckboxSamples:    8,
	MinCheckboxDurationMs: 150,
	CheckboxEndDistance:   6,
}

// WithOverrides returns a copy of l with some limits replaced, by their JSON
// (reference) names. Unknown names and non-finite values are refused: a typo
// in a configuration must not silently keep the default.
func (l Limits) WithOverrides(overrides map[string]float64) (Limits, error) {
	v := reflect.ValueOf(&l).Elem()
	byName := make(map[string]int, v.NumField())
	for i := 0; i < v.NumField(); i++ {
		byName[v.Type().Field(i).Tag.Get("json")] = i
	}
	for name, value := range overrides {
		i, ok := byName[name]
		if !ok {
			return Limits{}, fmt.Errorf("motion: unknown trace limit %q", name)
		}
		if math.IsNaN(value) || math.IsInf(value, 0) {
			return Limits{}, fmt.Errorf("motion: trace limit %q must be a finite number", name)
		}
		v.Field(i).SetFloat(value)
	}
	return l, nil
}
