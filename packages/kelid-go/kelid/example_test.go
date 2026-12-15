package kelid_test

import (
	"encoding/json"
	"net/http"

	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/httpkelid"
	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/kelid"
	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/store/memory"
)

// The element fetches puzzles from POST /kelid/challenge; the form handler
// verifies the solution it sends along.
func Example() {
	k, err := kelid.New(kelid.Options{
		Secret: []byte("replace with 32 random bytes!!!!"),
		Store:  memory.New(memory.Options{}), // pgstore.New for more than one process
	})
	if err != nil {
		panic(err)
	}

	mux := http.NewServeMux()
	mux.Handle("POST /kelid/challenge", httpkelid.ChallengeHandler(httpkelid.KelidSource(k), httpkelid.Options{
		Actions: []string{"sign-in"},
	}))
	mux.HandleFunc("POST /sign-in", func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			Kelid   json.RawMessage `json:"kelid"`
			Signals any             `json:"kelidSignals"`
		}
		if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 64<<10)).Decode(&body); err != nil {
			http.Error(w, "bad request", http.StatusBadRequest)
			return
		}
		// BindTo must match what the challenge was bound to: KelidSource binds
		// to "dev:"+deviceId when the element sent one, else "ip:"+address.
		bind := "ip:" + httpkelid.RequestIP(r, false)
		if sig := httpkelid.ParseSignals(body.Signals); sig != nil && sig.DeviceID != nil {
			bind = "dev:" + *sig.DeviceID
		}
		v, err := k.Verify(r.Context(), kelid.DecodeSolution(body.Kelid), kelid.VerifyContext{Action: "sign-in", BindTo: bind})
		if err != nil {
			http.Error(w, "unavailable", http.StatusServiceUnavailable) // store outage
			return
		}
		if !v.OK {
			http.Error(w, string(v.Reason), http.StatusForbidden) // "expired" or "invalid": fetch a new puzzle
			return
		}
		// v.Proof says who solved what; check credentials now.
	})
	_ = mux
}
