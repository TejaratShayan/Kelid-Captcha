package puzzle

import (
	"encoding/json"
	"math"
	"testing"

	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/wire"
)

// Answers must round-trip byte-identically to the reference JSON.stringify output.
func TestAnswerJSONRoundTrip(t *testing.T) {
	for _, s := range []string{
		`{"kind":"slider","x":-3,"y":43,"size":74,"start":{"x":6,"y":206},"tolerance":6}`,
		`{"kind":"gobang","columns":4,"rows":4,"tileWidth":60,"tileHeight":60,"from":{"col":1,"row":2},"to":{"col":3,"row":0}}`,
		`{"kind":"shadow","from":{"x":10.5,"y":20},"to":{"x":300,"y":120.25},"fromTolerance":19,"toTolerance":26}`,
		`{"kind":"icons","targets":[{"x":1,"y":2},{"x":3.5,"y":4}],"tolerance":17}`,
		`{"kind":"scale","targetScale":1.23,"tolerance":0.06}`,
		`{"kind":"accessible","expected":"seven"}`,
	} {
		var a Answer
		if err := json.Unmarshal([]byte(s), &a); err != nil {
			t.Fatalf("%s: %v", s, err)
		}
		out, err := json.Marshal(a)
		if err != nil || string(out) != s {
			t.Errorf("round trip\n got %s\nwant %s (err %v)", out, s, err)
		}
	}
	var a Answer
	if err := json.Unmarshal([]byte(`{"kind":"nope"}`), &a); err == nil {
		t.Error("unknown kind must be rejected")
	}
}

func TestAnswerNegativeZeroMarshalsAsZero(t *testing.T) {
	b, err := json.Marshal(Answer{Kind: Kind(wire.Rotate), ShownAngle: math.Copysign(0, -1), Tolerance: 12})
	if err != nil {
		t.Fatal(err)
	}
	if got, want := string(b), `{"kind":"rotate","shownAngle":0,"tolerance":12}`; got != want {
		t.Fatalf("got %s, want %s", got, want)
	}
}
