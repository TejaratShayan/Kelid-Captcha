package risk

import (
	"math"
	"regexp"
)

// Level is what the application must do before letting an action through.
// LevelCheckbox is never returned by LevelFor: the gate derives it from the
// score when the checkbox level is enabled.
type Level string

// Levels, mildest first.
const (
	LevelAllow    Level = "allow"
	LevelPow      Level = "pow"
	LevelCheckbox Level = "checkbox"
	LevelCaptcha  Level = "captcha"
	LevelBlock    Level = "block"
)

// Order ranks levels (allow < pow < checkbox < captcha < block).
func (l Level) Order() int {
	switch l {
	case LevelAllow:
		return 0
	case LevelPow:
		return 1
	case LevelCheckbox:
		return 2
	case LevelCaptcha:
		return 3
	case LevelBlock:
		return 4
	}
	return -1
}

// Ptr returns a pointer to v, for the optional fields of ClientSignals.
func Ptr[T any](v T) *T { return &v }

// ClientSignals are the signals the browser sends with a request (the web
// component collects them). All are hints from an untrusted client: they can
// only make a request look MORE suspicious to a careless attacker, never replace
// the server-side counters. A nil field is absent. Build them from request data
// with httpkelid.ParseSignals, which validates them.
type ClientSignals struct {
	// DeviceID is a stable per-browser id (a random value kept in local storage).
	DeviceID *string
	// FillTimeMs is the time between the form being shown and being submitted.
	FillTimeMs *float64
	// Webdriver is navigator.webdriver or known automation runtime globals.
	Webdriver *bool
	// Untrusted: synthetic JS-dispatched events (event.isTrusted === false).
	Untrusted *bool
	// Tampered: stealth/headless browser integrity anomalies were detected.
	Tampered *bool
	// Hidden: activated while the document was hidden.
	Hidden *bool
	// JSOK: the client script ran at all (plain HTTP bots do not send it).
	JSOK *bool
}

// Snapshot holds the counters read from the store for one assessment (plain
// numbers: scoring is a pure function).
type Snapshot struct {
	AccountFailures15m        float64
	AccountFailures24h        float64
	IPFailures15m             float64
	IPFailures24h             float64
	IPPrefixFailures15m       float64
	DeviceFailures15m         float64
	IPVelocity1m              float64
	DistinctSubjectsPerIP     float64
	DistinctSubjectsPerDevice float64
	// ClusterFailures are the failures across the deployment in the attack window.
	ClusterFailures float64
	// AccountHasDevices: the account has at least one remembered device.
	AccountHasDevices bool
	// DeviceKnown: this request's device is among the account's remembered devices.
	DeviceKnown bool
}

// Input is what Score needs.
type Input struct {
	Snapshot  Snapshot
	Signals   *ClientSignals
	UserAgent string // "" is absent
	// Degraded: the counters could not be read.
	Degraded bool
}

// Assessment is the result of scoring.
type Assessment struct {
	Score int
	Level Level
	// Reasons names the contributing factors: for logs and metrics only, never
	// send them to clients.
	Reasons     []string
	UnderAttack bool
	// Degraded: the store was unavailable; the score was computed without
	// counters (plus a penalty).
	Degraded bool
}

// automationUA matches user agents of scripts and headless clients.
var automationUA = regexp.MustCompile(`(?i)(headless|headlesschrome|phantomjs|selenium|puppeteer|playwright|python-requests|python-urllib|aiohttp|httpx|curl/|wget/|go-http-client|okhttp/[0-3]\.|java/|libwww|scrapy|node-fetch|undici|axios/|got/|superagent|mechanize|colly|deno/|bun/|postmanruntime|insomnia)`)

// IsAutomationUA reports whether a user agent names a script.
func IsAutomationUA(ua string) bool { return automationUA.MatchString(ua) }

// LevelFor maps a score to the required level.
func LevelFor(score float64, c Config) Level {
	switch {
	case score >= c.Thresholds.Block:
		return LevelBlock
	case score >= c.Thresholds.Captcha:
		return LevelCaptcha
	case score >= c.Thresholds.Pow:
		return LevelPow
	}
	return LevelAllow
}

type namedFactor struct {
	name     string
	factor   Factor
	units    float64
	distinct bool
}

func (c Config) factors(s Snapshot) []namedFactor {
	f := c.Factors
	return []namedFactor{
		{"accountFailures15m", f.AccountFailures15m, s.AccountFailures15m, false},
		{"accountFailures24h", f.AccountFailures24h, s.AccountFailures24h, false},
		{"ipFailures15m", f.IPFailures15m, s.IPFailures15m, false},
		{"ipFailures24h", f.IPFailures24h, s.IPFailures24h, false},
		{"ipPrefixFailures15m", f.IPPrefixFailures15m, s.IPPrefixFailures15m, false},
		{"deviceFailures15m", f.DeviceFailures15m, s.DeviceFailures15m, false},
		{"ipVelocity1m", f.IPVelocity1m, s.IPVelocity1m, false},
		{"distinctSubjectsPerIp", f.DistinctSubjectsPerIP, s.DistinctSubjectsPerIP, true},
		{"distinctSubjectsPerDevice", f.DistinctSubjectsPerDevice, s.DistinctSubjectsPerDevice, true},
	}
}

func flag(b *bool) bool { return b != nil && *b }

// Score is the pure scoring: the same input and config always give the same result.
func Score(in Input, c Config) Assessment {
	reasons := []string{}
	score := 0.0
	add := func(reason string, points float64) {
		if points <= 0 {
			return
		}
		score += points
		reasons = append(reasons, reason)
	}
	for _, nf := range c.factors(in.Snapshot) {
		units := nf.units
		if nf.distinct {
			// One subject is the normal case: only the subjects beyond the first count.
			units = math.Max(0, units-1)
		}
		add(nf.name, math.Min(nf.factor.Cap, units*nf.factor.PerUnit))
	}
	w, sig := c.Signals, in.Signals
	if in.Snapshot.AccountHasDevices {
		switch {
		case sig == nil || sig.DeviceID == nil:
			add("noDevice", w.NoDevice)
		case !in.Snapshot.DeviceKnown:
			add("newDevice", w.NewDevice)
		}
	}
	if sig != nil && sig.FillTimeMs != nil && *sig.FillTimeMs < c.MinFillTimeMs {
		add("fastFill", w.FastFill)
	}
	if sig != nil {
		if flag(sig.Webdriver) {
			add("webdriver", w.Webdriver)
		}
		if flag(sig.Untrusted) {
			add("untrusted", w.Untrusted)
		}
		if flag(sig.Tampered) {
			add("tampered", w.Tampered)
		}
	}
	// A browser client always runs the probe; plain HTTP bots do not send the signal at all.
	if sig == nil || !flag(sig.JSOK) {
		add("missingJs", w.MissingJS)
	}
	if in.UserAgent == "" || IsAutomationUA(in.UserAgent) {
		add("automationUserAgent", w.AutomationUserAgent)
	}
	under := in.Snapshot.ClusterFailures >= c.AttackMode.FailuresThreshold
	if under {
		add("attackMode", c.AttackMode.ScoreBoost)
	}
	if in.Degraded {
		add("degraded", c.DegradedPenalty)
	}
	rounded := math.Round(score)
	return Assessment{Score: int(rounded), Level: LevelFor(rounded, c), Reasons: reasons, UnderAttack: under, Degraded: in.Degraded}
}
