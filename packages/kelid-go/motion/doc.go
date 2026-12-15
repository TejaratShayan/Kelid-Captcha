// Package motion judges the interaction trace that comes with a puzzle
// answer. It rejects traces that are clearly synthetic: too few samples, no
// duration, impossible speed, constant velocity, a perfectly straight line,
// metronome timing, or a path that does not lead to the claimed answer. It is a
// port of packages/kelid/src/puzzle/trace-check.ts. The reason it returns is
// for logs and metrics only; a client is only ever told "wrong".
package motion
