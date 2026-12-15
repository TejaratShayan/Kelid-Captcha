# kelid-go

The Go port of the Kelid server library: a drop-in backend for the unchanged `<kelid-captcha>`
element (`packages/web`). It issues and verifies the same challenges as the Node library
(`packages/kelid`) and the PHP port (`packages/kelid-php`).

```sh
go get github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go
```

Go 1.25 or newer. Dependencies: `pgx/v5` (PostgreSQL store only) and `golang.org/x/text`.

## Packages

| Package | What it does |
|---|---|
| `kelid` | `New`, `Issue`, `Verify`: single-use HMAC-protected challenges, proof of work, motion check, unforgeable `Proof` |
| `gate` | The full flow per request: risk score → allow / proof of work / checkbox / puzzle / block, clearance, rate limits |
| `risk` | Risk scoring from failures, velocity and client signals; attack mode |
| `clearance` | After a solved puzzle the device skips the puzzle of the same action family until something suspicious happens |
| `ratelimit` | Sliding-window rate limits on a store |
| `httpkelid` | `POST /kelid/challenge` handler, client address, signal parsing, guard middleware |
| `store/memory`, `store/pgstore` | Stores: in-process (one instance) and PostgreSQL (many instances) |
| `puzzle`, `motion`, `pow`, `wire` | The eleven puzzle types, the trace check, proof of work and the wire types |

## Quick start

The example in [`kelid/example_test.go`](kelid/example_test.go) (compiled by `go vet`) serves the
challenge endpoint and verifies a solution:

```go
k, err := kelid.New(kelid.Options{
	Secret: secret,                       // at least 16 bytes; 32 random bytes recommended
	Store:  memory.New(memory.Options{}), // pgstore.New for more than one process
})
mux.Handle("POST /kelid/challenge", httpkelid.ChallengeHandler(httpkelid.KelidSource(k),
	httpkelid.Options{Actions: []string{"sign-in"}}))

// In the form handler:
v, err := k.Verify(ctx, kelid.DecodeSolution(body.Kelid),
	kelid.VerifyContext{Action: "sign-in", BindTo: bind})
// err: store outage only. !v.OK: v.Reason is "expired" or "invalid"; the client fetches a new puzzle.
```

`BindTo` must be what the challenge was bound to: `KelidSource` binds to `"dev:"+deviceId` when
the element sent one, otherwise `"ip:"+address`.

For risk-based challenges (most users see nothing), use `gate.New` and `Gate.Enforce` instead of
calling `Verify` yourself.

## PostgreSQL store

```go
if err := pgstore.Migrate(ctx, pool, ""); err != nil { ... } // or apply store/pgstore/migrations/pgsql.sql yourself
st, err := pgstore.New(pool, pgstore.Options{})                // table kelid_kv
```

The SQL is parameterized. `GetDel` is atomic, so a challenge has exactly one winner under concurrent
redeems. Serialization and deadlock errors are retried. Expired rows are purged about once every
1000 writes, or by calling `PurgeExpired`. Everything in the table lives for minutes, so it may be
`UNLOGGED`.

## Parity with the Node library

All vectors are shared with Node and PHP and every one of them passes:
- **Puzzles:** each of the eleven types draws byte-identical pictures.
- **Motion:** the trace check gives the same result on every motion vector.
- **Answers:** every answer vector matches.
- **Server logic:** risk, gate, clearance, the HTTP endpoint and the PHP-issued challenges match.
  So do the exact store calls in those vectors.

Known differences, all deliberate and tested:

- `encoding/json` differs from `JSON.stringify` on `-0`, `NaN`/`±Infinity` and U+2028/U+2029. Stored
  answers normalise `-0`; the others cannot occur in a stored answer.
- The memory store evicts the least recently written key in O(1), and the `X-Forwarded-For` entry is
  validated as an IP address. `OutcomeForStatus` maps only 2xx/3xx to success and 401/403/422 to
  failure. These follow the fixes in the Node library (see the CHANGELOG).
- `ConsumeAll` is not atomic across rules, as in Node and PHP: rules before the refusing one have
  counted the event.

Picture parity depends on IEEE-754 results identical to V8's. It is verified on amd64. On arm64,
ppc64 and s390x the Go compiler may fuse multiply-adds, which can change pixels; verify there before
relying on cross-language picture parity (verification itself does not depend on it).

## Development

```sh
gofmt -l . && go vet ./... && go test -race ./...
KELID_TEST_DATABASE_URL=postgres://... go test ./store/pgstore/   # PostgreSQL contract
```

CI runs golangci-lint v2.16.0 and the tests with `-race` against PostgreSQL 18.
