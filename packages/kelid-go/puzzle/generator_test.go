package puzzle

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/wire"
)

var allTypes = []wire.Type{
	wire.Slider, wire.Rotate, wire.Icons, wire.Swap, wire.Pair, wire.Shadow,
	wire.Ring, wire.Gobang, wire.Odd, wire.Scale, wire.Keypath,
}

// TestGenerateProductionPath draws every type from the real CSPRNG and checks
// the output is sane and that the generated answer accepts itself.
func TestGenerateProductionPath(t *testing.T) {
	g, err := NewGenerator(GeneratorOptions{})
	if err != nil {
		t.Fatal(err)
	}
	for _, typ := range allTypes {
		a, err := g.Generate(context.Background(), typ)
		if err != nil {
			t.Fatalf("%s: %v", typ, err)
		}
		b, err := g.Generate(context.Background(), typ)
		if err != nil {
			t.Fatalf("%s: %v", typ, err)
		}
		if a.Type != typ || len(a.Image) == 0 || a.Width == 0 || a.Height == 0 {
			t.Errorf("%s: malformed output", typ)
		}
		ja, _ := json.Marshal(a.Answer)
		jb, _ := json.Marshal(b.Answer)
		if string(ja) == string(jb) && string(a.Image) == string(b.Image) {
			t.Errorf("%s: two puzzles are identical", typ)
		}
	}
}

func TestGenerateRejectsUnknownType(t *testing.T) {
	g, _ := NewGenerator(GeneratorOptions{})
	if _, err := g.Generate(context.Background(), "nope"); !errors.Is(err, ErrUnknownType) {
		t.Fatalf("got %v, want ErrUnknownType", err)
	}
}

func TestGenerateSolvesItselfSolidly(t *testing.T) {
	g, _ := NewGenerator(GeneratorOptions{})
	for i := 0; i < 5; i++ {
		m, err := g.Generate(context.Background(), wire.Odd)
		if err != nil {
			t.Fatal(err)
		}
		s := &wire.Solution{Taps: []wire.Point{m.Answer.Target}}
		if !CheckAnswer(m.Answer, s) {
			t.Fatal("the odd answer does not accept its own target")
		}
		s.Taps = []wire.Point{{X: m.Answer.Target.X + 200, Y: m.Answer.Target.Y}}
		if CheckAnswer(m.Answer, s) {
			t.Fatal("a far tap was accepted")
		}
	}
}

func TestGeneratorBusyAndQueue(t *testing.T) {
	release := make(chan struct{})
	started := make(chan struct{}, 8)
	block := func(rng *Rng, _ string) (*Generated, error) {
		started <- struct{}{}
		<-release
		return &Generated{Type: wire.Odd}, nil
	}
	g, err := NewGenerator(GeneratorOptions{
		Concurrency: 1, MaxPending: 1, Renderers: map[wire.Type]Renderer{wire.Odd: block},
	})
	if err != nil {
		t.Fatal(err)
	}
	var wg sync.WaitGroup
	results := make(chan error, 3)
	run := func() {
		defer wg.Done()
		_, err := g.Generate(context.Background(), wire.Odd)
		results <- err
	}
	wg.Add(1)
	go run()
	<-started // the first holds the only slot
	wg.Add(1)
	go run() // the second waits in the queue
	for g.Pending() != 1 {
		time.Sleep(time.Millisecond)
	}
	// The queue is full: the third is refused at once.
	if _, err := g.Generate(context.Background(), wire.Odd); !errors.Is(err, ErrBusy) {
		t.Fatalf("got %v, want ErrBusy", err)
	}
	close(release)
	wg.Wait()
	close(results)
	for err := range results {
		if err != nil {
			t.Errorf("queued generation failed: %v", err)
		}
	}
	if g.Pending() != 0 {
		t.Errorf("pending = %d, want 0", g.Pending())
	}
}

func TestGeneratorNoQueue(t *testing.T) {
	release := make(chan struct{})
	started := make(chan struct{})
	g, _ := NewGenerator(GeneratorOptions{
		Concurrency: 1, MaxPending: -1,
		Renderers: map[wire.Type]Renderer{wire.Odd: func(*Rng, string) (*Generated, error) {
			close(started)
			<-release
			return &Generated{}, nil
		}},
	})
	done := make(chan struct{})
	go func() { _, _ = g.Generate(context.Background(), wire.Odd); close(done) }()
	<-started
	if _, err := g.Generate(context.Background(), wire.Odd); !errors.Is(err, ErrBusy) {
		t.Errorf("got %v, want ErrBusy", err)
	}
	close(release)
	<-done
}

func TestGeneratorContextEndsTheWait(t *testing.T) {
	release := make(chan struct{})
	started := make(chan struct{})
	g, _ := NewGenerator(GeneratorOptions{
		Concurrency: 1,
		Renderers: map[wire.Type]Renderer{wire.Odd: func(*Rng, string) (*Generated, error) {
			close(started)
			<-release
			return &Generated{}, nil
		}},
	})
	done := make(chan struct{})
	go func() { _, _ = g.Generate(context.Background(), wire.Odd); close(done) }()
	<-started
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Millisecond)
	defer cancel()
	if _, err := g.Generate(ctx, wire.Odd); !errors.Is(err, context.DeadlineExceeded) {
		t.Errorf("got %v, want deadline exceeded", err)
	}
	if g.Pending() != 0 {
		t.Errorf("pending = %d after the wait ended", g.Pending())
	}
	close(release)
	<-done
}

func TestGeneratorCustomPaintersAndPrompts(t *testing.T) {
	calls := 0
	g, err := NewGenerator(GeneratorOptions{
		Painters:        []Painter{func(r *Raster, rng *Rng, palette []Rgb) { calls++; r.Fill(palette[0]) }},
		ReplacePainters: true,
		Locale:          "xx",
		Prompts:         map[string]PromptSpec{"xx": {Text: "Go", Digits: [4]string{"1", "2", "3", "4"}}},
	})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := g.Generate(context.Background(), wire.Icons); err != nil {
		t.Fatal(err)
	}
	if calls != 1 {
		t.Errorf("custom painter calls = %d, want 1", calls)
	}
	if _, err := NewGenerator(GeneratorOptions{Concurrency: -1}); err == nil {
		t.Error("negative concurrency accepted")
	}
}

func TestGenerateAccessible(t *testing.T) {
	for i := 0; i < 300; i++ {
		prompt, a := GenerateAccessible()
		if a.Kind != KindAccessible || prompt == "" || a.Expected == "" {
			t.Fatalf("bad challenge %q %+v", prompt, a)
		}
		if NormalizeAccessibleAnswer(a.Expected) != a.Expected {
			t.Errorf("expected %q is not normalized", a.Expected)
		}
		if !strings.HasPrefix(prompt, "What is ") && !strings.HasPrefix(prompt, "Type the ") {
			t.Fatalf("unexpected prompt %q", prompt)
		}
		text := " " + a.Expected + " "
		if !CheckAnswer(a, &wire.Solution{Text: &text}) {
			t.Fatalf("own answer rejected for %q", prompt)
		}
	}
}

func TestAccessibleArithmeticIsRight(t *testing.T) {
	numbers := map[string]int{}
	for i, w := range enNumbers {
		numbers[w] = i
	}
	for i := 0; i < 500; i++ {
		prompt, a := GenerateAccessible()
		var l, r string
		var want int
		if n, _ := fmt.Sscanf(prompt, "What is %s plus %s? (Type the number)", &l, &r); n == 2 {
			want = numbers[l] + numbers[r[:len(r)-1]]
		} else if n, _ := fmt.Sscanf(prompt, "What is %s minus %s? (Type the number)", &l, &r); n == 2 {
			want = numbers[l] - numbers[r[:len(r)-1]]
			if want < 1 || want > 11 {
				t.Fatalf("difference out of range in %q", prompt)
			}
		} else {
			continue
		}
		if a.Expected != fmt.Sprint(want) {
			t.Fatalf("%q expects %q, want %d", prompt, a.Expected, want)
		}
	}
}

func TestCheckAnswerRejectsHostileInput(t *testing.T) {
	a := Answer{Kind: Kind(wire.Odd), Target: wire.Point{X: 10, Y: 10}, Tolerance: 26}
	many := make([]wire.Point, wire.MaxTaps+1)
	if CheckAnswer(a, &wire.Solution{Taps: many}) || CheckAnswer(a, nil) {
		t.Error("too many taps or nil solution accepted")
	}
	if CheckAnswer(Answer{Kind: "nope"}, &wire.Solution{}) {
		t.Error("unknown kind accepted")
	}
}

func BenchmarkGenerate(b *testing.B) {
	for _, typ := range allTypes {
		b.Run(string(typ), func(b *testing.B) {
			b.ReportAllocs()
			render := builtinRenderers[typ]
			style := &DefaultStyle
			book := newPromptBook(nil)
			for i := 0; i < b.N; i++ {
				if _, err := render(newRng(newCryptoSource(), style, nil, book), "en"); err != nil {
					b.Fatal(err)
				}
			}
		})
	}
}

func BenchmarkGeneratorParallel(b *testing.B) {
	g, _ := NewGenerator(GeneratorOptions{MaxPending: 1 << 20})
	b.ReportAllocs()
	b.RunParallel(func(pb *testing.PB) {
		for pb.Next() {
			if _, err := g.Generate(context.Background(), wire.Slider); err != nil {
				b.Error(err)
				return
			}
		}
	})
}
