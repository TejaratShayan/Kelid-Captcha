// Package kerr holds the error type shared by every Kelid package: the
// infrastructure and configuration failures of the reference implementation
// (KelidError). A wrong answer is never an error, only a failed Verdict.
package kerr

import "fmt"

// Code classifies an Error.
type Code string

// Codes.
const (
	// Busy: the puzzle generator is saturated; retry later.
	Busy Code = "busy"
	// Config: invalid configuration or invalid caller input.
	Config Code = "config"
	// Store: the store failed or refused a write.
	Store Code = "store"
)

// Error is a Kelid infrastructure or configuration error.
type Error struct {
	Code    Code
	Message string
	// RetryAfterSeconds is how long to wait before retrying (Busy); 0 when unknown.
	RetryAfterSeconds int
	// Err is the underlying cause, if any.
	Err error
}

// Error implements error.
func (e *Error) Error() string {
	if e.Err != nil {
		return e.Message + ": " + e.Err.Error()
	}
	return e.Message
}

// Unwrap returns the underlying cause.
func (e *Error) Unwrap() error { return e.Err }

// Newf makes an Error with a formatted message.
func Newf(code Code, format string, args ...any) *Error {
	return &Error{Code: code, Message: fmt.Sprintf(format, args...)}
}

// Configf makes a Config error.
func Configf(format string, args ...any) *Error { return Newf(Config, format, args...) }
