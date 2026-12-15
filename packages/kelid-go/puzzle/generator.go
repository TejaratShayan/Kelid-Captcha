package puzzle

import (
	"context"
	"errors"
	"fmt"
	"runtime"
	"sync/atomic"

	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/wire"
)

// Errors returned by Generator.Generate.
var (
	// ErrBusy means every generation slot is taken and the queue is full.
	ErrBusy = errors.New("puzzle: generator is busy")
	// ErrUnknownType means no renderer exists for the requested type.
	ErrUnknownType = errors.New("puzzle: unknown puzzle type")
)

// defaultMaxPending is how many requests may wait for a slot by default.
const defaultMaxPending = 24

// Renderer draws one puzzle of a type. Custom renderers replace the built-in
// one; they draw randomness from rng and must be safe for concurrent calls.
type Renderer func(rng *Rng, locale string) (*Generated, error)

// GeneratorOptions configures a Generator. The zero value is valid.
type GeneratorOptions struct {
	// Concurrency is the number of generations running at once
	// (default runtime.GOMAXPROCS).
	Concurrency int
	// MaxPending is how many requests may wait for a slot before Generate
	// fails with ErrBusy (0: 24; negative: no queue).
	MaxPending int
	// Style is the look of the puzzles (nil: DefaultStyle).
	Style *Style
	// Locale is the language of the icons prompt (default "en").
	Locale string
	// Painters are extra background painters.
	Painters []Painter
	// ReplacePainters uses only Painters for backgrounds when there are any.
	ReplacePainters bool
	// Renderers override built-in puzzle types.
	Renderers map[wire.Type]Renderer
	// Prompts registers custom icons prompts by locale code.
	Prompts map[string]PromptSpec
}

// Generator draws puzzles. Generation is CPU work (milliseconds each), so a
// flood of challenge requests must not starve everything else: at most
// Concurrency generations run at once and at most MaxPending wait for a slot.
// A Generator is safe for concurrent use.
type Generator struct {
	slots      chan struct{}
	waiting    atomic.Int64
	maxPending int64
	style      *Style
	locale     string
	custom     *customPainters
	prompts    *promptBook
	renderers  map[wire.Type]Renderer
}

// renderers are the built-in puzzle renderers.
var builtinRenderers = map[wire.Type]Renderer{
	wire.Slider:  generateSlider,
	wire.Rotate:  generateRotate,
	wire.Icons:   generateIcons,
	wire.Swap:    generateSwap,
	wire.Pair:    generatePair,
	wire.Shadow:  generateShadow,
	wire.Ring:    generateRing,
	wire.Gobang:  generateGobang,
	wire.Odd:     generateOdd,
	wire.Scale:   generateScale,
	wire.Keypath: generateKeypath,
}

// NewGenerator validates opts and returns a Generator.
func NewGenerator(opts GeneratorOptions) (*Generator, error) {
	concurrency := opts.Concurrency
	switch {
	case concurrency == 0:
		concurrency = runtime.GOMAXPROCS(0)
	case concurrency < 0:
		return nil, fmt.Errorf("puzzle: concurrency must not be negative, got %d", concurrency)
	}
	maxPending := int64(opts.MaxPending)
	switch {
	case maxPending == 0:
		maxPending = defaultMaxPending
	case maxPending < 0:
		maxPending = 0
	}
	g := &Generator{
		slots:      make(chan struct{}, concurrency),
		maxPending: maxPending,
		style:      opts.Style,
		locale:     opts.Locale,
		prompts:    newPromptBook(opts.Prompts),
		renderers:  opts.Renderers,
	}
	if g.style == nil {
		g.style = &DefaultStyle
	} else {
		style := *g.style
		g.style = &style
	}
	if g.locale == "" {
		g.locale = "en"
	}
	if len(opts.Painters) > 0 {
		g.custom = &customPainters{painters: append([]Painter(nil), opts.Painters...), replace: opts.ReplacePainters}
	}
	for t, r := range opts.Renderers {
		if r == nil {
			return nil, fmt.Errorf("puzzle: nil renderer for type %q", t)
		}
	}
	return g, nil
}

// Pending is the number of requests waiting for a slot (tests and metrics).
func (g *Generator) Pending() int { return int(g.waiting.Load()) }

// acquire takes a slot, waiting in the bounded queue if none is free.
func (g *Generator) acquire(ctx context.Context) error {
	select {
	case g.slots <- struct{}{}:
		return nil
	default:
	}
	if g.waiting.Add(1) > g.maxPending {
		g.waiting.Add(-1)
		return ErrBusy
	}
	defer g.waiting.Add(-1)
	select {
	case g.slots <- struct{}{}:
		return nil
	case <-ctx.Done():
		return fmt.Errorf("puzzle: waiting for a generation slot: %w", ctx.Err())
	}
}

// Generate draws one puzzle of type t. It fails with ErrBusy when the queue is
// full, with ErrUnknownType for an unknown type, and with the context's error
// when ctx ends while waiting for a slot.
func (g *Generator) Generate(ctx context.Context, t wire.Type) (*Generated, error) {
	return g.generate(ctx, t, newCryptoSource())
}

// generate is Generate over an explicit random source (tests seed it).
func (g *Generator) generate(ctx context.Context, t wire.Type, src source) (*Generated, error) {
	render, ok := g.renderers[t]
	if !ok {
		render, ok = builtinRenderers[t]
	}
	if !ok {
		return nil, fmt.Errorf("%w: %q", ErrUnknownType, t)
	}
	if err := g.acquire(ctx); err != nil {
		return nil, err
	}
	defer func() { <-g.slots }()
	if err := ctx.Err(); err != nil {
		return nil, fmt.Errorf("puzzle: generate %s: %w", t, err)
	}
	out, err := render(newRng(src, g.style, g.custom, g.prompts), g.locale)
	if err != nil {
		return nil, fmt.Errorf("puzzle: generate %s: %w", t, err)
	}
	return out, nil
}
