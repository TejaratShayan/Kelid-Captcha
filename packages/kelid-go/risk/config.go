package risk

import (
	"encoding/json"
	"fmt"
	"math"
	"slices"

	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/kerr"
)

// Factor contributes min(Cap, units*PerUnit) points to the risk score.
type Factor struct {
	PerUnit float64 `json:"perUnit"`
	Cap     float64 `json:"cap"`
}

// Thresholds are the score bands: allow below Pow, pow from Pow, captcha from
// Captcha, block from Block.
type Thresholds struct {
	Pow     float64 `json:"pow"`
	Captcha float64 `json:"captcha"`
	Block   float64 `json:"block"`
}

// Factors are the counters that raise the score.
type Factors struct {
	// Failed attempts per entity and sliding window (units = failures in the window).
	AccountFailures15m  Factor `json:"accountFailures15m"`
	AccountFailures24h  Factor `json:"accountFailures24h"`
	IPFailures15m       Factor `json:"ipFailures15m"`
	IPFailures24h       Factor `json:"ipFailures24h"`
	IPPrefixFailures15m Factor `json:"ipPrefixFailures15m"`
	DeviceFailures15m   Factor `json:"deviceFailures15m"`
	// Requests of this action per IP in the last minute.
	IPVelocity1m Factor `json:"ipVelocity1m"`
	// Distinct subjects (usernames, phone numbers) beyond the first tried from
	// one IP / device in 24 h.
	DistinctSubjectsPerIP     Factor `json:"distinctSubjectsPerIp"`
	DistinctSubjectsPerDevice Factor `json:"distinctSubjectsPerDevice"`
}

// Signals are fixed additions (points).
type Signals struct {
	NewDevice float64 `json:"newDevice"`
	FastFill  float64 `json:"fastFill"`
	Webdriver float64 `json:"webdriver"`
	// Untrusted: synthetic JS-dispatched events (event.isTrusted === false).
	Untrusted float64 `json:"untrusted"`
	// Tampered: stealth / headless browser environment integrity anomalies.
	Tampered            float64 `json:"tampered"`
	MissingJS           float64 `json:"missingJs"`
	AutomationUserAgent float64 `json:"automationUserAgent"`
	// NoDevice: the account has known devices but this request names none.
	NoDevice float64 `json:"noDevice"`
}

// CheckboxBand configures the optional checkbox level: a score from
// Threshold up to the captcha threshold asks for the checkbox instead of the
// invisible proof of work (Threshold must lie between the pow and captcha
// thresholds, which gate.New checks). A keyboard or touch checkbox pass while
// the score is AssistedMargin or more above Threshold is not accepted: a puzzle
// follows.
type CheckboxBand struct {
	Threshold      float64 `json:"threshold"`
	AssistedMargin float64 `json:"assistedMargin"`
}

// AttackMode switches on when failures across the whole deployment pile up.
type AttackMode struct {
	// FailuresThreshold is the failures in the last WindowMinutes that switch it on.
	FailuresThreshold float64 `json:"failuresThreshold"`
	WindowMinutes     float64 `json:"windowMinutes"`
	// ScoreBoost is added to every score while under attack.
	ScoreBoost float64 `json:"scoreBoost"`
}

// Config holds the tunable weights and thresholds of the risk engine, see
// DefaultConfig. One failed attempt is counted per account, IP, /24 prefix and
// device at once, so the weights are chosen for the SUM. With the defaults
// (known device, one account) the 1st failure is allowed, the 2nd needs proof
// of work, the 3rd and 4th a puzzle, the 5th within 15 minutes is blocked; a
// new device is one step stricter.
type Config struct {
	Thresholds Thresholds   `json:"thresholds"`
	Factors    Factors      `json:"factors"`
	Signals    Signals      `json:"signals"`
	Checkbox   CheckboxBand `json:"checkbox"`
	// MinFillTimeMs: a form filled faster than this is not a human.
	MinFillTimeMs float64    `json:"minFillTimeMs"`
	AttackMode    AttackMode `json:"attackMode"`
	// DegradedPenalty is added when the counters could not be read (store
	// outage): fail safe, stricter.
	DegradedPenalty float64 `json:"degradedPenalty"`
	// BlockRetryAfterSeconds is the Retry-After of a block decision.
	BlockRetryAfterSeconds float64 `json:"blockRetryAfterSeconds"`
	// MaxTrackedEntries is the most entries kept per failure window.
	MaxTrackedEntries float64 `json:"maxTrackedEntries"`
	// MaxKnownDevices is the known devices remembered per account.
	MaxKnownDevices float64 `json:"maxKnownDevices"`
}

// DefaultConfig returns the documented defaults.
func DefaultConfig() Config {
	return Config{
		Thresholds: Thresholds{Pow: 30, Captcha: 60, Block: 90},
		Factors: Factors{
			AccountFailures15m:        Factor{PerUnit: 7, Cap: 60},
			AccountFailures24h:        Factor{PerUnit: 3, Cap: 30},
			IPFailures15m:             Factor{PerUnit: 4, Cap: 45},
			IPFailures24h:             Factor{PerUnit: 1, Cap: 20},
			IPPrefixFailures15m:       Factor{PerUnit: 1, Cap: 30},
			DeviceFailures15m:         Factor{PerUnit: 4, Cap: 40},
			IPVelocity1m:              Factor{PerUnit: 2, Cap: 30},
			DistinctSubjectsPerIP:     Factor{PerUnit: 3, Cap: 50},
			DistinctSubjectsPerDevice: Factor{PerUnit: 4, Cap: 40},
		},
		// A client that declares automation, or sends synthetic events, reaches
		// the puzzle level on its own (captcha threshold 60): a bot that admits
		// it is one gets no cheaper path.
		Signals: Signals{
			NewDevice: 15, FastFill: 25, Webdriver: 60, Untrusted: 60, Tampered: 60,
			MissingJS: 30, AutomationUserAgent: 40, NoDevice: 5,
		},
		Checkbox:               CheckboxBand{Threshold: 45, AssistedMargin: 10},
		MinFillTimeMs:          800,
		AttackMode:             AttackMode{FailuresThreshold: 300, WindowMinutes: 5, ScoreBoost: 30},
		DegradedPenalty:        30,
		BlockRetryAfterSeconds: 300,
		MaxTrackedEntries:      200,
		MaxKnownDevices:        20,
	}
}

// Validate checks the invariants of a Config.
func (c Config) Validate() error {
	t := c.Thresholds
	if !(t.Pow >= 1 && t.Pow < t.Captcha && t.Captcha < t.Block) {
		return kerr.Configf("risk thresholds must satisfy 1 <= pow < captcha < block")
	}
	if c.AttackMode.WindowMinutes < 1 || c.AttackMode.WindowMinutes > 30 {
		return kerr.Configf("risk attackMode.windowMinutes must be between 1 and 30")
	}
	if c.MaxTrackedEntries < 10 {
		return kerr.Configf("risk maxTrackedEntries must be at least 10")
	}
	return nil
}

// ResolveConfig merges dynamic overrides (the shape of Config as JSON, for
// example read from a settings file) into the defaults and validates the
// result. Every number must be finite and >= 0, unknown keys are refused. The
// error is a *kerr.Error with code Config.
func ResolveConfig(overrides map[string]any) (Config, error) {
	if overrides == nil {
		overrides = map[string]any{}
	}
	base, err := toMap(DefaultConfig())
	if err != nil {
		return Config{}, err
	}
	merged, err := merge(base, overrides, true, "risk")
	if err != nil {
		return Config{}, err
	}
	raw, err := json.Marshal(merged)
	if err != nil {
		return Config{}, fmt.Errorf("risk: encode config: %w", err)
	}
	var cfg Config
	if err := json.Unmarshal(raw, &cfg); err != nil {
		return Config{}, fmt.Errorf("risk: decode config: %w", err)
	}
	if err := cfg.Validate(); err != nil {
		return Config{}, err
	}
	return cfg, nil
}

func toMap(c Config) (map[string]any, error) {
	raw, err := json.Marshal(c)
	if err != nil {
		return nil, fmt.Errorf("risk: encode defaults: %w", err)
	}
	var m map[string]any
	if err := json.Unmarshal(raw, &m); err != nil {
		return nil, fmt.Errorf("risk: decode defaults: %w", err)
	}
	return m, nil
}

// merge overlays override on base, mirroring the reference merge: numbers must
// be finite and >= 0, objects must be objects, unknown keys are refused. present
// is false when the override is absent (as opposed to null).
func merge(base any, override any, present bool, path string) (any, error) {
	if !present {
		return base, nil
	}
	switch b := base.(type) {
	case float64:
		v, ok := override.(float64)
		if !ok || math.IsNaN(v) || math.IsInf(v, 0) || v < 0 {
			return nil, kerr.Configf("risk config %s must be a finite number >= 0", path)
		}
		return v, nil
	case map[string]any:
		o, ok := override.(map[string]any)
		if !ok || o == nil {
			return nil, kerr.Configf("risk config %s must be an object", path)
		}
		keys := make([]string, 0, len(o))
		for k := range o {
			keys = append(keys, k)
		}
		slices.Sort(keys)
		for _, k := range keys {
			if _, known := b[k]; !known {
				return nil, kerr.Configf("unknown risk config key %s.%s", path, k)
			}
		}
		out := make(map[string]any, len(b))
		for _, k := range orderedKeys(b) {
			ov, has := o[k]
			v, err := merge(b[k], ov, has, path+"."+k)
			if err != nil {
				return nil, err
			}
			out[k] = v
		}
		return out, nil
	}
	return base, nil
}

// orderedKeys lists the keys of the defaults in the reference declaration
// order (so that the first offending key is reported like the reference).
func orderedKeys(m map[string]any) []string {
	keys := make([]string, 0, len(m))
	for k := range m {
		keys = append(keys, k)
	}
	slices.SortFunc(keys, func(a, b string) int { return configOrder[a] - configOrder[b] })
	return keys
}

var configOrder = func() map[string]int {
	names := []string{
		"thresholds", "pow", "captcha", "block",
		"factors", "accountFailures15m", "accountFailures24h", "ipFailures15m", "ipFailures24h",
		"ipPrefixFailures15m", "deviceFailures15m", "ipVelocity1m", "distinctSubjectsPerIp", "distinctSubjectsPerDevice",
		"perUnit", "cap",
		"signals", "newDevice", "fastFill", "webdriver", "untrusted", "tampered", "missingJs", "automationUserAgent", "noDevice",
		"checkbox", "threshold", "assistedMargin",
		"minFillTimeMs",
		"attackMode", "failuresThreshold", "windowMinutes", "scoreBoost",
		"degradedPenalty", "blockRetryAfterSeconds", "maxTrackedEntries", "maxKnownDevices",
	}
	m := map[string]int{}
	for i, n := range names {
		if _, dup := m[n]; !dup {
			m[n] = i
		}
	}
	return m
}()
