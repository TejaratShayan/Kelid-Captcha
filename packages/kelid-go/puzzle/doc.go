// Package puzzle draws Kelid puzzles as PNGs and judges the answers. It is a
// port of packages/kelid/src/puzzle and must stay output-identical to it: the
// shared fixtures in packages/kelid-php/tests/Fixtures are the arbiter.
//
// A Generator renders one puzzle per call from the operating system's CSPRNG
// (every position, colour, shape and the answer itself), bounded by a
// concurrency limit and a queue limit. The Answer it returns is secret and must
// never be sent to a client. CheckAnswer judges a client's Solution against it.
package puzzle
