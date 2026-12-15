package testkit

import "github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/risk"

// SignalsJSON is the vector encoding of risk.ClientSignals.
type SignalsJSON struct {
	DeviceID   *string `json:"deviceId"`
	FillTimeMs *Num    `json:"fillTimeMs"`
	Webdriver  *bool   `json:"webdriver"`
	Untrusted  *bool   `json:"untrusted"`
	Tampered   *bool   `json:"tampered"`
	Hidden     *bool   `json:"hidden"`
	JSOK       *bool   `json:"jsOk"`
}

// Signals converts to the Go type (nil in, nil out).
func (s *SignalsJSON) Signals() *risk.ClientSignals {
	if s == nil {
		return nil
	}
	out := &risk.ClientSignals{DeviceID: s.DeviceID, Webdriver: s.Webdriver, Untrusted: s.Untrusted,
		Tampered: s.Tampered, Hidden: s.Hidden, JSOK: s.JSOK}
	if s.FillTimeMs != nil {
		out.FillTimeMs = risk.Ptr(s.FillTimeMs.F())
	}
	return out
}
