# Kelid for PHP

<p align="center">
  <strong>The PHP server for the <code>&lt;kelid-captcha&gt;</code> web element: self-hosted puzzle captcha, proof of work, motion check, rate limiting and risk scoring.</strong>
</p>

Kelid (Persian `کلید`, "key") draws its puzzles itself, checks them on your server and sends no data to
any third party. This package is the PHP port of the Node library
[`@tejaratshayan/kelid`](../kelid): it speaks the same wire format, so the **unchanged**
[`<kelid-captcha>`](../web) element works against a PHP backend exactly as it does against Node.

<div dir="rtl">

**کلید** یک کپچای پازلی و خودمیزبان است. این بسته نسخه‌ی PHP کتابخانه‌ی Node به نام
[`@tejaratshayan/kelid`](../kelid) است و همان قالب پیام را به کار می‌برد؛ بنابراین وب‌کامپوننت
بدون تغییرِ `<kelid-captcha>` با بک‌اندِ PHP درست مثل بک‌اندِ Node کار می‌کند. پازل‌ها روی سرور شما
ساخته و بررسی می‌شوند و هیچ داده‌ای به سرویس خارجی نمی‌رود. [بخش فارسی](#کلید-برای-php) در انتهای همین
فایل است.

</div>

- PHP 8.2+, no runtime dependencies (`ext-json`, `ext-zlib`, `ext-hash`; `ext-mbstring` for the risk keys).
- Eleven puzzle types drawn as PNGs on the server: `slider`, `rotate`, `icons`, `swap`, `pair`, `shadow`, `ring`, `gobang`, `odd`, `scale`, `keypath`.
- Single use and atomic: a challenge is redeemed once, even under parallel requests.
- Proof of work, a motion check, per-deployment look, risk-based escalation, the optional "I'm not a robot" checkbox.
- Stores: Redis/Valkey (phpredis or Predis), PostgreSQL, MySQL/MariaDB, SQLite (all through PDO), memory.
- Framework-free HTTP helpers plus PSR-7 / PSR-15 integration; works with Laravel, Symfony, Slim, Mezzio.
- Verified against the Node library with golden vectors, byte-identical drawing where Node is deterministic.

## Contents

[Install](#install) · [Requirements](#requirements) · [Quick start](#quick-start-plain-php) · [Wiring all layers](#wiring-all-layers) · [PSR-7 and PSR-15](#psr-7-and-psr-15-slim-mezzio) · [Laravel](#laravel) · [The web element](#the-web-element) · [Stores](#store-adapters) · [Configuration](#configuration) · [Rate limiting](#rate-limiting) · [Risk scoring](#risk-scoring) · [Clearance](#clearance-and-the-costly-action-budget) · [Checkbox](#the-im-not-a-robot-checkbox-level) · [Out-of-band](#out-of-band-alternative) · [Accessibility](#accessibility) · [Security model](#security-model-and-limitations) · [Performance and deployment](#performance-and-deployment) · [Parity with Node](#parity-with-the-node-library) · [Development](#development-and-testing) · [Packagist](#publishing-to-packagist) · [License](#license) · [فارسی](#کلید-برای-php)

## Install

```sh
composer require tejaratshayan/kelid
```

Inside this monorepo, `examples/php` shows the package used through a Composer path repository.
The browser element comes from npm (`@tejaratshayan/kelid-web`) or the single-file bundle
`dist/kelid.min.js`; see [The web element](#the-web-element).

## Requirements

| What                                                                                                                                                    | Needed                                                                                                  |
| ------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| PHP                                                                                                                                                     | 8.2 or newer (tested on 8.2, 8.3 and 8.4)                                                               |
| `ext-json`, `ext-zlib`, `ext-hash`                                                                                                                      | required (PNG encoding, wire format, HMAC and SHA-256)                                                  |
| `ext-mbstring`                                                                                                                                          | needed by the risk keys and length checks (enabled almost everywhere)                                   |
| `ext-intl`                                                                                                                                              | optional: full Unicode NFKC normalisation of account names; without it only full-width forms are folded |
| `ext-redis` (phpredis) or `predis/predis`                                                                                                               | optional: `RedisStore`                                                                                  |
| `ext-pdo_pgsql`, `ext-pdo_mysql`, `ext-pdo_sqlite`                                                                                                      | optional: `PdoStore` on PostgreSQL, MySQL/MariaDB, SQLite                                               |
| `psr/http-message`, `psr/http-server-handler`, `psr/http-server-middleware`, `psr/http-factory` and a PSR-17 factory (`nyholm/psr7`, `guzzlehttp/psr7`) | optional: the PSR-7 / PSR-15 integration (`Kelid\Http\Psr`)                                             |

## Quick start: plain PHP

A contact form that needs a solved puzzle. Create the store once (here SQLite; see
[Store adapters](#store-adapters)), then two endpoints: one issues challenges, one checks the answer.

```php
<?php
// bootstrap.php
use TejaratShayan\Kelid\Config\KelidOptions;
use TejaratShayan\Kelid\Kelid;
use TejaratShayan\Kelid\Store\Pdo\PdoStore;

$pdo = new PDO('sqlite:' . __DIR__ . '/var/kelid.sqlite');
PdoStore::migrate($pdo);                       // CREATE TABLE IF NOT EXISTS, idempotent
$store = new PdoStore($pdo);

$kelid = new Kelid(new KelidOptions(
    secret: getenv('KELID_SECRET'),            // 16+ characters, private, stable
    store: $store,                             // MemoryStore does NOT work under PHP-FPM
));
```

```php
<?php
// kelid/challenge.php : POST /kelid/challenge
use TejaratShayan\Kelid\Http\{ChallengeEndpoint, HttpOptions, PlainHttp};

require __DIR__ . '/../bootstrap.php';

PlainHttp::serveChallenge(new ChallengeEndpoint($kelid, new HttpOptions(actions: ['contact'])));
```

```php
<?php
// contact.php : POST /contact
use TejaratShayan\Kelid\Challenge\VerifyContext;
use TejaratShayan\Kelid\Http\{BodyDecoder, BodyException, ClientIp, PlainHttp, SignalsParser};

require __DIR__ . '/bootstrap.php';

$request = PlainHttp::fromGlobals();                          // body read with a bound (64 KiB)
try {
    $body = BodyDecoder::decode($request->body, 65_536);      // JSON object -> array
} catch (BodyException) {
    http_response_code(400);
    exit;
}
$body = is_array($body) ? $body : [];
$ip = ClientIp::resolve($request->header('x-forwarded-for'), $request->remoteAddr);   // proxies: see HttpOptions::trustProxy
$deviceId = SignalsParser::parse($body['kelidSignals'] ?? null)?->deviceId;

// The SAME action and binding the challenge was issued with: the device id the browser sent,
// else the address. (The challenge endpoint binds `dev:<deviceId>` or `ip:<address>`.)
$verdict = $kelid->verify(
    $body['kelid'] ?? null,
    new VerifyContext('contact', bindTo: $deviceId !== null ? 'dev:' . $deviceId : 'ip:' . $ip),
);

header('Content-Type: application/json');
if (!$verdict->ok) {
    http_response_code(403);
    exit(json_encode(['error' => 'challenge_required', 'reason' => $verdict->reason?->value]));  // 'expired' | 'invalid'
}
// $verdict->proof: evidence that a puzzle was just solved. Do the real work here.
echo json_encode(['ok' => true]);
```

`verify()` never throws for a wrong answer (it returns `Verdict::refused(...)`); it throws a
`KelidException` only when the store fails: answer that with 503. The challenge is consumed whatever
the outcome, so a wrong answer burns it. A bare `Kelid` does not rate limit challenge issuance: use
the gate (below), or limit `/kelid/challenge` yourself.

## Wiring all layers

Login protected by risk scoring, rate-limited challenge issuance, puzzle, proof of work, motion check
and clearance, plus a costly SMS action that always needs a puzzle and is covered by one solved
puzzle only a few times.

```php
use TejaratShayan\Kelid\Challenge\Level;
use TejaratShayan\Kelid\Clearance\Clearance;
use TejaratShayan\Kelid\Config\KelidOptions;
use TejaratShayan\Kelid\Gate\Gate;
use TejaratShayan\Kelid\Http\{ChallengeEndpoint, GateGuard, HttpOptions, PlainHttp};
use TejaratShayan\Kelid\Kelid;
use TejaratShayan\Kelid\Risk\{Risk, RiskOutcome};

// $store: RedisStore or PdoStore shared by every PHP worker (see Store adapters)
$kelid = new Kelid(new KelidOptions(secret: getenv('KELID_SECRET'), store: $store));   // layers 1-3
$risk = new Risk($store);                                                              // layer 4: scoring
$clearance = new Clearance($store, $risk, ttlSeconds: 1800, costlyBudget: 3);
$gate = new Gate($kelid, $risk, $store, $clearance);   // challenge issuance is rate limited by default

// Behind a proxy YOU control that overwrites X-Forwarded-For: new HttpOptions(trustProxy: true).
$http = new HttpOptions(actions: ['login', 'send-sms']);
```

**The endpoint** (`POST /kelid/challenge`):

```php
PlainHttp::serveChallenge(new ChallengeEndpoint($gate, $http));
```

**A guarded route** (`POST /login`). The guard enforces the gate and answers a refusal itself; you
report how the attempt ended:

```php
$guard = new GateGuard(
    $gate,
    'login',
    keys: fn (array $body) => ['account' => $body['user'] ?? null, 'subject' => $body['user'] ?? null],
);

$request = PlainHttp::fromGlobals();                    // bounded body, headers, REMOTE_ADDR
$outcome = $guard->checkRequest($request, $http);
if (!$outcome->isAllowed()) {
    PlainHttp::emit($outcome->response);                // 403 challenge_required, 429 blocked, 503, ...
    exit;
}

$ok = checkPassword($user, $password);                  // your code
// Failures raise the next score; a success forgets the account's failures and trusts the device.
$gate->recordOutcome($outcome->request, $ok ? RiskOutcome::Success : RiskOutcome::Failure);
```

**A costly action** (always a puzzle, one solved puzzle covers 3 sends):

```php
$guard = new GateGuard($gate, 'send-sms', minLevel: Level::Captcha, cost: 1);
$outcome = $guard->checkRequest(PlainHttp::fromGlobals(), $http);
if (!$outcome->isAllowed()) { PlainHttp::emit($outcome->response); exit; }
sendSms($phone);
```

By default the solution is read from `$body['kelid']` and the client signals from
`$body['kelidSignals']`; pass the `solution:` and `signals:` closures to `GateGuard` to read them
elsewhere. `GuardOutcome::$result` (a `GateResult`: `level`, `assessment`, `cleared`) is set when the
request may proceed.

Responses of the gate (bodies and `Retry-After` equal the Node server's):

| Situation                     | Status | Body                                                              |
| ----------------------------- | ------ | ----------------------------------------------------------------- |
| Let through                   | 200    | your handler runs; `GuardOutcome::$result` has `level`, `cleared` |
| Challenge needed or refused   | 403    | `{ error: 'challenge_required', level, action, reason? }`         |
| Blocked                       | 429    | `{ error: 'blocked', retryAfterSeconds }` plus `Retry-After`      |
| Too many challenges asked     | 429    | `{ error: 'rate_limited', retryAfterSeconds }` plus `Retry-After` |
| Store down, solution to check | 503    | `{ error: 'unavailable' }` (fail closed)                          |
| Anything unexpected           | 500    | `{ error: 'internal' }` (details go to `HttpOptions::$onError`)   |

The complete program with a page, the checkbox, a costly action and the out-of-band pass is
[`examples/php`](../../examples/php).

## PSR-7 and PSR-15 (Slim, Mezzio)

Needs `psr/http-server-handler`, `psr/http-server-middleware` and a PSR-17 factory
(`composer require nyholm/psr7`). No framework dependency:

```php
use Nyholm\Psr7\Factory\Psr17Factory;
use TejaratShayan\Kelid\Http\Psr\{ChallengeHandler, GateMiddleware};

$psr17 = new Psr17Factory();                       // response and stream factory in one

// POST /kelid/challenge
$app->post('/kelid/challenge', new ChallengeHandler(new ChallengeEndpoint($gate, $http), $psr17, $psr17));

// POST /login: the middleware enforces the gate, then calls your handler.
$loginGuard = new GateGuard($gate, 'login', keys: fn (array $b) => ['account' => $b['user'] ?? null]);
$app->post('/login', $loginHandler)->add(new GateMiddleware($loginGuard, $psr17, $psr17, $http, recordOutcome: true));
```

`GateMiddleware` stores the `GateResult` in the request attribute `kelid`
(`$request->getAttribute('kelid')`). With `recordOutcome: true` it reports the outcome from the
response status after your handler ran (401, 403 and 422 are failures, anything else a success); leave
it off and call `$gate->recordOutcome()` yourself when "failure" is business logic. It reads the body
from `getParsedBody()` when your framework parsed it, otherwise from the JSON body (bounded by
`HttpOptions::$maxBodyBytes`, 64 KiB by default; a larger `Content-Length` is refused unread).

In Mezzio, register `ChallengeHandler` as a route and `GateMiddleware` in the route's pipeline
(`$app->post('/login', [GateMiddleware::class, LoginHandler::class])`) with factories that build them
from your container.

## Laravel

### 1. The store

On several servers use **Redis** (`RedisStore`, fastest). Without Redis use the database you already
run through `PdoStore`. Whichever you pick, bind it once in a service provider.

`PdoStore` needs **its own connection**: it must not share one with Laravel's request transactions
(`DB::transaction`). Add a second connection to the same database in `config/database.php`:

```php
'connections' => [
    // ... your 'pgsql' / 'mysql' connection ...
    'kelid' => [                         // same server, own PDO object; copy your pgsql/mysql settings
        'driver' => 'pgsql',
        'host' => env('DB_HOST'),
        'port' => env('DB_PORT', '5432'),
        'database' => env('DB_DATABASE'),
        'username' => env('DB_USERNAME'),
        'password' => env('DB_PASSWORD'),
        'charset' => 'utf8',
        'options' => [PDO::ATTR_TIMEOUT => 3],   // never wait for a dead database for a minute
    ],
],
```

The table, as a Laravel migration (`php artisan make:migration create_kelid_kv_table`). It runs the
package's own SQL, which is idempotent:

```php
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;
use TejaratShayan\Kelid\Store\Pdo\PdoStore;

return new class extends Migration {
    protected $connection = 'kelid';

    public function up(): void
    {
        PdoStore::migrate(DB::connection('kelid')->getPdo());   // runs migrations/pdo/<driver>.sql
        // The same thing by hand, from the file:
        // DB::connection('kelid')->unprepared(file_get_contents(
        //     base_path('vendor/tejaratshayan/kelid/migrations/pdo/pgsql.sql')));   // or mysql.sql
    }

    public function down(): void
    {
        DB::connection('kelid')->unprepared('DROP TABLE IF EXISTS kelid_kv');
    }
};
```

Expired rows stay until something deletes them: schedule the purge (`routes/console.php` in Laravel
11 and later, `app/Console/Kernel.php` before):

```php
use Illuminate\Support\Facades\Schedule;
use TejaratShayan\Kelid\Store\Pdo\PdoStore;

Schedule::call(fn () => app(PdoStore::class)->purgeExpired())->everyMinute()->name('kelid-purge')->onOneServer();
```

(The store also purges opportunistically, about one write in a thousand, so a stopped scheduler does
not grow the table without bound.) For Redis, connect with short timeouts and bind `RedisStore`
instead; see [docs/stores.md](docs/stores.md).

### 2. The service provider

```php
namespace App\Providers;

use Illuminate\Support\Facades\DB;
use Illuminate\Support\ServiceProvider;
use TejaratShayan\Kelid\Clearance\Clearance;
use TejaratShayan\Kelid\Config\KelidOptions;
use TejaratShayan\Kelid\Gate\Gate;
use TejaratShayan\Kelid\Http\HttpOptions;
use TejaratShayan\Kelid\Kelid;
use TejaratShayan\Kelid\Risk\Risk;
use TejaratShayan\Kelid\Store\Pdo\PdoStore;
use TejaratShayan\Kelid\Store\StoreInterface;

final class KelidServiceProvider extends ServiceProvider
{
    public function register(): void
    {
        // The store. For Redis: new RedisStore(new PhpRedisClient($redis), 'myapp:kelid:').
        $this->app->singleton(PdoStore::class, fn () => new PdoStore(DB::connection('kelid')->getPdo()));
        $this->app->alias(PdoStore::class, StoreInterface::class);

        $this->app->singleton(Kelid::class, fn ($app) => new Kelid(new KelidOptions(
            secret: config('services.kelid.secret'),      // env('KELID_SECRET'), 16+ characters
            store: $app->make(StoreInterface::class),
            checkbox: true,
        )));
        $this->app->singleton(Risk::class, fn ($app) => new Risk(
            $app->make(StoreInterface::class),
            onError: fn (\Throwable $e) => report($e),
        ));
        $this->app->singleton(Gate::class, fn ($app) => new Gate(
            $app->make(Kelid::class),
            $app->make(Risk::class),
            $app->make(StoreInterface::class),
            new Clearance($app->make(StoreInterface::class), $app->make(Risk::class)),
            onError: fn (\Throwable $e) => report($e),
        ));
        $this->app->singleton(HttpOptions::class, fn () => new HttpOptions(
            trustProxy: false,                            // Laravel's TrustProxies resolves $request->ip()
            actions: ['login', 'contact', 'send-sms'],
            onError: fn (\Throwable $e) => report($e),
        ));
    }
}
```

Register it in `bootstrap/providers.php`. **Proxies:** let Laravel resolve the client address. Configure
`TrustProxies` (`$middleware->trustProxies(at: ['10.0.0.0/8'])` in `bootstrap/app.php`), hand Kelid
`$request->ip()` and keep `trustProxy: false`: Kelid then never parses `X-Forwarded-For` itself.

### 3. Routes: a pure Laravel middleware

No PSR packages. The controller issues challenges, the middleware guards any route:

```php
namespace App\Http\Controllers;

use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;
use TejaratShayan\Kelid\Http\{ChallengeEndpoint, RequestInfo};

final class KelidChallengeController
{
    public function __invoke(Request $request, ChallengeEndpoint $endpoint): Response
    {
        $result = $endpoint->handle($request->json()->all(), new RequestInfo($request->ip(), $request->userAgent()));

        // json() is formatted like the Node server's JSON.stringify; responseHeaders() has Content-Type and Cache-Control.
        return response($result->json(), $result->status, $result->responseHeaders());
    }
}
```

(Bind `ChallengeEndpoint` with `new ChallengeEndpoint($app->make(Gate::class), $app->make(HttpOptions::class))`.)

```php
namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;
use TejaratShayan\Kelid\Challenge\Level;
use TejaratShayan\Kelid\Gate\Gate;
use TejaratShayan\Kelid\Http\{GateGuard, RequestInfo};
use TejaratShayan\Kelid\Risk\RiskOutcome;

/** Usage: ->middleware('kelid:login')  or  ->middleware('kelid:send-sms,captcha,1')  (action, min level, cost) */
final class KelidGate
{
    public function __construct(private readonly Gate $gate) {}

    public function handle(Request $request, Closure $next, string $action, string $minLevel = '', string $cost = '0'): Response
    {
        $guard = new GateGuard(
            $this->gate,
            $action,
            minLevel: $minLevel === '' ? null : Level::from($minLevel),
            cost: (float) $cost,
            keys: fn (array $body) => [                       // what identifies the account being used
                'account' => is_string($body['user'] ?? null) ? $body['user'] : null,
                'subject' => is_string($body['user'] ?? null) ? $body['user'] : null,
            ],
        );
        $body = $request->isJson() ? $request->json()->all() : $request->post();

        // $request->ip() is already resolved by Laravel's TrustProxies: no X-Forwarded-For handling in Kelid.
        $outcome = $guard->check($body, new RequestInfo($request->ip(), $request->userAgent()));
        if (!$outcome->isAllowed()) {
            $refusal = $outcome->response;                    // 403 challenge_required, 429 blocked, 503, ...

            return response($refusal->json(), $refusal->status, $refusal->responseHeaders());
        }

        $response = $next($request);
        // 401 / 403 / 422 from your controller count as failures (feeds the risk counters).
        $failed = in_array($response->getStatusCode(), [401, 403, 422], true);
        $this->gate->recordOutcome($outcome->request, $failed ? RiskOutcome::Failure : RiskOutcome::Success);

        return $response;
    }
}
```

```php
// bootstrap/app.php
->withMiddleware(function (Middleware $middleware) {
    $middleware->alias(['kelid' => \App\Http\Middleware\KelidGate::class]);
})

// routes/api.php (the api group has no CSRF check; for web routes exclude these paths with
// $middleware->validateCsrfTokens(except: ['kelid/*']) or send the X-CSRF-TOKEN header)
Route::post('/kelid/challenge', \App\Http\Controllers\KelidChallengeController::class);
Route::post('/login', LoginController::class)->middleware('kelid:login');
Route::post('/sms', SmsController::class)->middleware('kelid:send-sms,captcha,1');
```

### 4. Routes: the PSR-7 bridge

If you already use the PSR-7 bridge (`composer require symfony/psr-http-message-bridge nyholm/psr7`),
the PSR classes can be used as they are:

```php
use Nyholm\Psr7\Factory\Psr17Factory;
use Symfony\Bridge\PsrHttpMessage\Factory\{HttpFoundationFactory, PsrHttpFactory};
use TejaratShayan\Kelid\Http\Psr\ChallengeHandler;

Route::post('/kelid/challenge', function (Illuminate\Http\Request $request) {
    $psr17 = new Psr17Factory();
    $handler = new ChallengeHandler(app(ChallengeEndpoint::class), $psr17, $psr17);
    $psrRequest = (new PsrHttpFactory($psr17, $psr17, $psr17, $psr17))->createRequest($request);

    return (new HttpFoundationFactory())->createResponse($handler->handle($psrRequest));
});
```

Prefer the pure-Laravel version when you can: it needs no conversion and `$request->ip()` is already
the right address. The PSR bridge sees only `REMOTE_ADDR` unless you set `trustProxy: true`.

Octane (Swoole, RoadRunner, FrankenPHP): the singletons above are shared by the worker; use
`PdoStore`/`RedisStore` as shown (a long-lived `MemoryStore` would work in one worker only).

## The web element

Serve the element's single-file bundle from your own server (no CDN needed): copy
`node_modules/@tejaratshayan/kelid-web/dist/kelid.min.js` into `public/`, or use the monorepo build.

```html
<script type="module" src="/kelid.min.js"></script>
<kelid-captcha id="captcha" endpoint="/kelid/challenge" action="contact"></kelid-captcha>
<script type="module">
  const captcha = document.getElementById('captcha');
  captcha.addEventListener('kelid-solved', async (event) => {
    // event.detail is the solution object: send it as it is, with the client signals.
    const response = await fetch('/contact', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kelid: event.detail, kelidSignals: captcha.signals }),
    });
    if (response.ok)
      captcha.confirm(); // only now the widget says "Verified"
    else captcha.reset((await response.json()).reason); // 'invalid' or 'expired': a fresh puzzle
  });
</script>
```

For a gated route (`/login`), send the request first without a solution. When the answer is `403`
with `{ error: 'challenge_required', level, action, reason? }`, set the element's `level` and `action`
from it, call `captcha.reset(reason)`, and send the request again when `kelid-solved` fires. The
full flow (including `captcha.escalate()` for a doubtful checkbox) is in
[`examples/php/public/index.html`](../../examples/php/public/index.html) and the element's attributes,
events and theming are documented in the [root README](../../README.md#quick-start-browser). The
browser sends `deviceId`, `fillTimeMs`, `webdriver`, `jsOk` ... as `kelidSignals`; the server treats
them as untrusted hints.

## Store adapters

| Store         | Class                                                         | Shared by                 | Use it for                                           |
| ------------- | ------------------------------------------------------------- | ------------------------- | ---------------------------------------------------- |
| Redis, Valkey | `Store\Redis\RedisStore` + `PhpRedisClient` or `PredisClient` | every server              | several servers, high rates (recommended)            |
| SQL           | `Store\Pdo\PdoStore` (PostgreSQL, MySQL/MariaDB, SQLite)      | every process with the DB | no Redis; the database you already run               |
| Memory        | `Store\MemoryStore`                                           | one process               | tests, CLI, Swoole/RoadRunner/FrankenPHP worker mode |

```php
use TejaratShayan\Kelid\Store\Redis\{PhpRedisClient, PredisClient, RedisStore};
use TejaratShayan\Kelid\Store\Pdo\PdoStore;

$redis = new Redis();
$redis->connect('redis.internal', 6379, 1.0, null, 0, 1.0);        // connect timeout 1 s
$redis->setOption(Redis::OPT_READ_TIMEOUT, 1.0);                    // read timeout 1 s
$store = new RedisStore(new PhpRedisClient($redis), prefix: 'myapp:kelid:');

$store = new RedisStore(new PredisClient(new Predis\Client(['host' => 'redis.internal', 'timeout' => 1.0, 'read_write_timeout' => 1.0])));

PdoStore::migrate($pdo);                                            // once per deploy; idempotent
$store = new PdoStore($pdo);                                        // purgeExpired() from a scheduler
```

`MemoryStore` under PHP-FPM, `mod_php` or `php -S` keeps nothing between requests: no challenge could
ever be verified. Always set connect and read timeouts on the Redis or database connection, or a dead
server holds every PHP worker for a minute. Details, cluster notes, SQLite WAL, purge scheduling:
[docs/stores.md](docs/stores.md). Write your own by implementing `StoreInterface` (the contract
tests in `tests/Store` are the reference). A PHP and a Node deployment can share one Redis with the
same `secret` and prefix.

## Configuration

`new KelidOptions(...)` (named arguments; validation happens in the `Kelid` constructor and throws
`ConfigException`):

| Option                 | Default                  | Meaning                                                                                                                                       |
| ---------------------- | ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `secret`               | required                 | Signs challenges and protects stored answers (16+ characters).                                                                                |
| `store`                | required                 | A `StoreInterface`.                                                                                                                           |
| `ttlSeconds`           | `120`                    | Lifetime of a challenge (10 to 3600).                                                                                                         |
| `types`                | all except `scale`       | `list<PuzzleType>` in rotation. `scale` (one-number answer, about 10% blind guess) is opt-in.                                                 |
| `locale`               | `'en'`                   | Language of the prompt drawn inside the `icons` picture: `en` or `fa` (more through `PromptRegistry`). Accessible prompts are always English. |
| `accessible`           | `false`                  | Opt-in non-visual text challenge (WCAG) for screen-reader users; see [Accessibility](#accessibility).                                         |
| `styleSecret`          | derived from `secret`    | Per-deployment look of the pictures.                                                                                                          |
| `powDifficulty`        | `100_000`                | Largest secret number of the proof of work (expected work is half). `false` switches proof of work off.                                       |
| `trace`                | `true`                   | Motion check on or off; tune with `traceLimits: new TraceLimits(...)` (`withOverrides()`).                                                    |
| `detectTraceReplay`    | `true`                   | Refuse an exactly replayed pointer trace.                                                                                                     |
| `minSolveMs`           | `800`                    | An answer sooner than this after issue is a script.                                                                                           |
| `checkbox`             | `false`                  | Enables the opt-in [checkbox level](#the-im-not-a-robot-checkbox-level) (needs proof of work).                                                |
| `checkboxMinElapsedMs` | `400`                    | A box activated sooner than this after it was shown is answered with `escalate`.                                                              |
| `generator`            | built from the two above | A `PuzzleGenerator` with custom `painters`, per-type `renderers`, a `PromptRegistry` (plain synchronous closures).                            |
| `clock`, `random`      | wall clock, CSPRNG       | Injected in tests.                                                                                                                            |
| `onEvent`              | none                     | Metrics hook: `KelidEvent('challenge', type)` and `KelidEvent('verify', type, outcome, finding)`; exceptions in it are swallowed.             |

`new Gate($kelid, $risk, $store, $clearance = null, challengeLimits: ChallengeLimits|false|null, clock:, onError:)`:
`ChallengeLimits` defaults to 20 per minute per address, 100 per minute per /24 (/48) and 20 per minute
per device; `false` switches issuance limiting off (the accessible challenge is always limited).
`new HttpOptions(trustProxy: false, maxBodyBytes: 65_536, actions: null, onError: null)` is shared by
the endpoint, the guard and the PSR classes.

## Rate limiting

**Challenge issuance** is rate limited by the gate to stop puzzle harvesting (see `ChallengeLimits`),
as a sliding window per address, network prefix and device, atomic across processes. Refusals are
`429` with `Retry-After`.

**Your own limits** use the same engine:

```php
use TejaratShayan\Kelid\RateLimit\{RateLimiter, RateLimitRule};

$limiter = new RateLimiter($store, [
    'sms:ip' => new RateLimitRule(limit: 5, windowSeconds: 3600),
    'sms:account' => new RateLimitRule(3, 3600),
], onStoreError: 'deny');                                  // fail safe (the default); 'allow' prefers availability

$result = $limiter->consumeAll([['sms:ip', $ip], ['sms:account', $userId]]);
if (!$result->allowed) {
    header('Retry-After: ' . $result->retryAfterSeconds);
    http_response_code(429);
    exit;
}
```

Refused events are not counted, so a client that keeps hammering does not extend its own lock-out.
Keys are hashed before they are stored. The gate exposes its limiter as `$gate->limiter`.

## Risk scoring

`$risk->assess($action, new RiskKeys($ip, $account, $subject), new RiskContext($signals, $userAgent))`
scores an attempt from failure counters of the account, address, network and device, request velocity,
the number of distinct accounts tried and the client signals; `$risk->recordOutcome(...)` feeds the
counters (the gate calls both for you). The score becomes `allow`, `pow` (invisible proof of work),
`checkbox` (when enabled), `captcha` or `block`. A store outage never throws: the score is computed from
the client signals alone plus `degradedPenalty` and is flagged `degraded`.

```php
$risk = new Risk($store, config: [
    'thresholds' => ['pow' => 30, 'captcha' => 60, 'block' => 90],
    'factors' => ['accountFailures15m' => ['perUnit' => 7, 'cap' => 60]],
]);                                                         // deep-partial overrides of the defaults
```

The defaults equal the Node library's (`pow 30`, `captcha 60`, `block 90`; the first failure is let
through, the second asks for proof of work, the third and fourth for a puzzle, the fifth within 15
minutes is blocked; a new device is one step stricter). Invalid overrides throw `ConfigException`.
Account and subject strings are normalised (NFKC, trim, lower case) so a changed spelling cannot dodge
the failure counters.

## Clearance and the costly-action budget

After a correct puzzle `Clearance` remembers (per action family, device, network prefix and subject;
default 30 minutes) that this device passed, so its next attempts are not challenged again. A
clearance ends as soon as new failures pile up, the score rises, attack mode starts, an automation
signal appears, a block happens, or the **costly-action budget** is used up. A costly action is one that
costs money or reputation (SMS, e-mail, payment): pass `cost: 1` and `minLevel: Level::Captcha` to the
guard; a clearance covers only `costlyBudget` of them (default 3, an atomic counter: of N parallel
sends exactly the budget passes). Only a `KelidProof` from a successful `verify` can grant a
clearance.

## The "I'm not a robot" checkbox level

An opt-in level between the invisible proof of work and the puzzle: `new KelidOptions(..., checkbox: true)`
and `new Gate(...)`. Risk scores 45 to 59 (`checkbox.threshold` of the risk config) ask for the box;
`minLevel: Level::Checkbox` works too. In the browser use `<kelid-captcha level="checkbox">`. The box
is one-time, bound to the action and device, carries proof of work and is judged on how it was
operated (input type, click, view time, pointer approach). A doubtful answer is not a failure: the gate
answers `challenge_required` with `level: 'captcha'` (no reason) and the same widget moves on to a
puzzle with `element.escalate()`. A checkbox pass never grants a clearance and never satisfies a
`captcha` requirement. It spares ordinary visitors a puzzle; do not use it alone to guard a costly
action. Details and limits: the [root README](../../README.md#the-im-not-a-robot-checkbox-level).

## Out-of-band alternative

People who cannot solve a puzzle or a checkbox need another way (WCAG 2.2 SC 3.3.8). Kelid cannot send
an SMS or e-mail; you do, and tell the gate **after your own verification succeeded**:

```php
use TejaratShayan\Kelid\Gate\OutOfBandRequest;
use TejaratShayan\Kelid\Http\SignalsParser;

// Only AFTER the code you sent was checked, never on a client's say-so.
$gate->passOutOfBand(new OutOfBandRequest('login', $ip, $account, SignalsParser::parse($body['kelidSignals'] ?? null)));
// ... then the client repeats the request without a solution: the gate lets it through once.
```

It leaves a single-use pass (5 minutes) for exactly this action, device (or address) and account at
the `pow` or `checkbox` level, never at `captcha`; it is limited to 3 per hour per account and per
address (`GateException` `rate_limited`).

## Accessibility

Every puzzle has a pointer, touch and keyboard path in the web element; the PHP server accepts the
keyboard traces under their own rules. The opt-in non-visual challenge (`accessible: true` on the
server, `<kelid-captcha accessible>` in the page) is a short randomized English prompt that
can be read aloud, and Persian and Arabic digits in the answer are accepted. Honest trade-off:
text prompts are easier for language-model solvers than pictures, so it is off by default; the gate
always rate limits it (5 per 15 minutes per address and per device) and asks 4 times the proof of work.

## Security model and limitations

Honest summary: **Kelid slows bots down and makes them expensive. It does not stop a determined
attacker.** Use it as one part of a defence, not as the whole.

What it does:

- The answer never leaves the server. The browser receives pictures (PNG data URLs); the answer is
  stored server-side, authenticated with an HMAC under your secret, and a challenge is bound to its
  action and, optionally, a device or address.
- A challenge is **single use**: `verify` consumes it with the store's atomic `getDel`, so of any
  number of parallel submissions exactly one can succeed, and a wrong answer burns the challenge (no
  guessing on one challenge).
- Pictures are randomised from the OS CSPRNG (`random_bytes`), drawn fresh for every challenge. A
  failed check never says which part failed; a client only learns `expired` (never judged) or
  `invalid` (judged and failed).
- Proof of work, a motion check and the risk engine bound the number of attempts and raise the price of
  each; stores fail closed for solutions and stricter for scoring.

What it does **not** protect against: human captcha farms; a vision model driving a human-like trace
(the motion check is a heuristic that rejects scripted, constant-speed, instant, straight-line or
off-target traces, but a replayed or generated human-like trace can pass); compromised client devices
and stolen sessions; anything that is not a form submission it was asked to guard (it is not a WAF).
The proof of work is a small bounded cost, not a security boundary. The per-deployment `styleSecret`
makes models trained on locally generated samples less transferable; it does not make a vision model
impossible. Blind-guess odds per puzzle and the full discussion are in the
[root README](../../README.md#security-model-and-limitations); they are identical here.

PHP specifics: keep `secret` out of source control (environment or a secret manager; constructors mark
it `#[SensitiveParameter]` so it stays out of stack traces); never run `trustProxy: true` unless your
proxy overwrites `X-Forwarded-For`; give the Redis or database connection timeouts; do not log
the solution objects.

## Performance and deployment

**Drawing a puzzle is CPU work in PHP.** Verification is a store round trip plus a SHA-256, well
under a millisecond of CPU. Drawing is the cost: each challenge draws and PNG-encodes a picture in pure
PHP. It is much slower than the Node library (which takes tens of milliseconds): on a loaded Windows
and Docker development machine `tools/bench-puzzles.php` measured roughly 0.5 to 0.9 s per puzzle with
opcache enabled; a current Linux server core is considerably faster, and the figure depends on the
puzzle type, so **measure on your hardware** with

```sh
php -d opcache.enable_cli=1 tools/bench-puzzles.php 5
```

and size your capacity from that number. Practical consequences:

- **Opcache is a must.** Enable it for PHP-FPM (`opcache.enable=1`; 64 MB of `opcache.memory_consumption` is plenty for the library) and `opcache.validate_timestamps=0` in production with a reload on
  deploy. The first request of a cold worker also compiles the library, which can take seconds;
  warm workers after a deploy (a few requests, or `opcache.preload`).
- **JIT** (`opcache.jit=tracing`, `opcache.jit_buffer_size=64M`) can help the pixel loops; measure it
  with the benchmark, it is not a guaranteed win and some PHP extensions (Xdebug, Blackfire, New Relic)
  disable it.
- **`pm.max_children`:** a drawing request occupies a worker for the whole drawing time. Rate limiting
  (20 challenges per minute per address by default) is your first defence against someone who asks for
  puzzles to exhaust the pool; put challenge issuance on a **separate FPM pool** (own `pm.max_children`)
  or a separate small service so a flood of challenge requests cannot starve the rest of the site, and
  keep the sum of `pm.max_children` within the cores you have (this is CPU-bound, not I/O-bound).
- **Pre-warming is NOT built in.** There is no pool of pre-drawn puzzles and no background generator:
  a puzzle is drawn when it is asked for. You can build one yourself (draw in a queue worker, keep
  ready challenges in your own store), but Kelid does not do it for you, and a challenge is bound to
  action and device when it is issued.
- No worker pool or queue (Node has `generator.workers` and `maxPending`): a PHP request runs
  synchronously in its own process, so there is no event loop to protect; limiting how many drawings
  run at once is the web server's job (`pm.max_children`, rate limits).
- Make the store fast: a shared Redis or a nearby PostgreSQL. Every challenge and every verification
  costs a few store round trips; use short timeouts so a slow store cannot pile up workers.
- Browsers fetch the puzzle only when the widget is shown (or `manual`), so a page that merely loads
  does not cost a drawing unless it renders the element.

## Parity with the Node library

The PHP port is checked against the real Node library, not just ported by eye:

- **Golden vectors.** `tools/vectors-*.mjs` run the Node library and write `tests/Fixtures/*.json`
  (gate decisions, risk scores, trace checks, challenges and their answer MACs, puzzle pixels); the
  PHPUnit suite replays them against the PHP implementation. `tools/check-fixtures-fresh.mjs`
  regenerates the vectors with Node and fails when the committed ones are stale.
- **Both directions.** A challenge issued by Node verifies in PHP (`NodeInteropTest`) and one issued
  by PHP verifies in Node (`PhpIssuedNodeTest`); the real web client's own code (`WebClientTest`)
  solves PHP challenges. Key layout, TTLs and JSON formatting (including JavaScript's number format)
  equal Node's, so a PHP and a Node deployment can share a store.
- **Drawing is byte-identical where Node is deterministic**: the same seeded random source gives the
  same raster pixels for every puzzle type and style (compared by decoding, see below).

What differs, on purpose or by nature:

- **PNG bytes.** The pixels match, the compressed zlib stream does not need to: different zlib builds
  produce different (equally valid) bytes. Fixtures compare decoded image data.
- **`libm` last bits.** Trigonometry and powers follow V8's fdlibm (`Puzzle/Fdlibm.php`); Node built
  for Windows may differ in the last bit in rare cases. A one-bit difference can move one pixel at an
  antialiased edge; it cannot affect a verdict, because the answer is generated once and stored.
- **No worker pool** and no `maxPending`/busy queue (see [Performance](#performance-and-deployment)).
- **`MemoryStore` is per process.** Under PHP-FPM use Redis or PDO.
- **Customisation** is synchronous closures (`PuzzleGenerator` `painters` and `renderers`), not
  promises; registering prompt locales is `PromptRegistry::registerLocale()`.
- **Speed**: drawing in PHP is slower than in Node.

## Development and testing

```sh
cd packages/kelid-php
composer install
composer test       # PHPUnit 11 (tests/): unit tests, golden vectors, store contract tests
composer analyse    # PHPStan, level max
composer cs         # php-cs-fixer check (PER-CS 2.0 plus risky rules); composer cs:fix to apply
composer check      # all three
```

The store tests for PostgreSQL, MySQL and Redis run when the matching environment variables are set
and are skipped otherwise: `KELID_TEST_PGSQL_DSN` (+ `_USER`, `_PASSWORD`), `KELID_TEST_MYSQL_DSN`
(+ `_USER`, `_PASSWORD`), `KELID_TEST_REDIS_URL` (`redis://host:port/db`); SQLite needs nothing. The
tests that call Node (`NodeInteropTest`, `PhpIssuedNodeTest`, `WebClientTest`) need Node and the
built packages (`npm ci && npm run build -w @tejaratshayan/kelid -w @tejaratshayan/kelid-web` at
the repository root) and skip themselves otherwise.

**Fixture freshness.** After a change to the Node library's puzzles, gate, risk or trace code, run

```sh
npm run build -w @tejaratshayan/kelid
node packages/kelid-php/tools/check-fixtures-fresh.mjs
```

It exits non-zero listing the stale fixture and the generator that rewrites it. CI runs it.

The end-to-end suite (`npx playwright test --project=php` at the repository root) drives the real
web element in Chromium against `examples/php`; see [examples/php](../../examples/php/README.md).

## Publishing to Packagist

Nothing here publishes automatically, and no workflow publishes this package: the CI job only tests it.
Publishing is a **manual** decision.

- The Composer name is `tejaratshayan/kelid` (`composer.json`).
- Packagist reads a package from the root of a repository, and this package lives in the monorepo's
  `packages/kelid-php` directory, so publish a **read-only split** of that directory (for example
  with `git subtree split` or a split tool) to its own repository such as
  `TejaratShayan/kelid-php` and submit that repository.
- To submit: sign in at <https://packagist.org>, choose **Submit**, paste the repository URL; add
  the Packagist webhook (or the GitHub integration) so new tags are picked up. Versions come from
  git tags (`v0.1.0`); do not put a `version` key in `composer.json`.
- Before the first tag: `composer validate --strict`, `composer check`, and update the changelog.

## License

MIT. Copyright (c) 2026 Sajjad Servatjoo. See [LICENSE](LICENSE) (a copy of the repository's license).
The prompt glyph outlines are derived from Vazirmatn Bold, licensed under the SIL Open Font License
1.1 (see `licenses/OFL-Vazirmatn.txt` in the repository root).

---

<div dir="rtl">

## کلید برای PHP

**کلید** یک کپچای پازلی و خودمیزبان است. این بسته بک‌اندِ PHP برای وب‌کامپوننتِ بدون تغییرِ
`<kelid-captcha>` است: پازل‌ها روی سرور خودتان ساخته و بررسی می‌شوند و هیچ داده‌ای به سرویس خارجی
نمی‌رود. قالب پیام‌ها با کتابخانه‌ی Node یکی است، پس همان وب‌کامپوننت با Node یا PHP کار می‌کند.

- PHP نسخه‌ی ۸٫۲ یا بالاتر، بدون وابستگیِ زمان اجرا (`ext-json`، `ext-zlib`، `ext-hash` و برای کلیدهای ریسک `ext-mbstring`).
- یازده نوع پازل (`slider`، `rotate`، `icons`، `swap`، `pair`، `shadow`، `ring`، `gobang`، `odd`، `scale`، `keypath`)، اثبات کار، بررسی حرکت، محدودسازی نرخ و امتیازدهی ریسک.
- هر چالش فقط یک بار و به‌صورت اتمیک مصرف می‌شود، حتی با درخواست‌های هم‌زمان.
- ذخیره‌سازی: Redis/Valkey (phpredis یا Predis)، PostgreSQL، MySQL/MariaDB و SQLite از راه PDO، و حافظه.
- کمک‌های HTTP بدون فریم‌ورک، به‌علاوه‌ی PSR-7 / PSR-15 برای Slim و Mezzio و راهنمای کامل Laravel.

### نصب و نیازمندی‌ها

```sh
composer require tejaratshayan/kelid
```

PHP 8.2 یا بالاتر. برای `RedisStore` افزونه‌ی `ext-redis` یا بسته‌ی `predis/predis`، برای `PdoStore`
یکی از `ext-pdo_pgsql`، `ext-pdo_mysql` یا `ext-pdo_sqlite`، و برای PSR-15 بسته‌های `psr/http-*` به‌همراه
یک PSR-17 (مثلاً `nyholm/psr7`) لازم است. `ext-intl` اختیاری است و نام حساب‌ها را کامل نرمال‌سازی می‌کند.

### شروع سریع

```php
$kelid = new Kelid(new KelidOptions(secret: getenv('KELID_SECRET'), store: $store));

// POST /kelid/challenge
PlainHttp::serveChallenge(new ChallengeEndpoint($kelid, new HttpOptions(actions: ['contact'])));

// POST /contact: همان action و همان bindTo که چالش با آن صادر شد
$verdict = $kelid->verify($body['kelid'] ?? null, new VerifyContext('contact', bindTo: 'dev:' . $deviceId));
if (!$verdict->ok) { /* 403: $verdict->reason برابر expired یا invalid است */ }
```

نکته‌ی مهم: `MemoryStore` زیر PHP-FPM بین درخواست‌ها چیزی نگه نمی‌دارد و هیچ چالشی هرگز تأیید نمی‌شود؛
برای چند سرور از `RedisStore` و در غیر این صورت از `PdoStore` روی همان پایگاه‌داده‌ای که دارید
استفاده کنید. برای جدول `PdoStore::migrate($pdo)` را اجرا کنید و `purgeExpired()` را زمان‌بندی کنید.

### اتصال همه‌ی لایه‌ها

`Kelid` (پازل، اثبات کار، بررسی حرکت)، `Risk` (امتیاز ریسک)، `Clearance` (به‌خاطر سپردنِ پازلِ حل‌شده)
و `Gate` (چسباندن همه‌ی لایه‌ها و محدودسازی صدور چالش) را بسازید و هر مسیر حفاظت‌شده را با `GateGuard`
بپوشانید. پس از پایان کار، نتیجه را با `$gate->recordOutcome($outcome->request, RiskOutcome::Success)` یا
`RiskOutcome::Failure` گزارش کنید تا شمارنده‌های ریسک به‌روز شوند. برای عملیات پرهزینه (پیامک،
ایمیل) از `minLevel: Level::Captcha` و `cost: 1` استفاده کنید تا هر پازل حل‌شده فقط چند بار (پیش‌فرض ۳)
اعتبار داشته باشد. نمونه‌ی کامل: [`examples/php`](../../examples/php).

### PSR-7 و PSR-15 و Laravel

`ChallengeHandler` و `GateMiddleware` را روی مسیرهای Slim یا Mezzio نصب کنید. در Laravel پیشنهاد ما
میان‌افزارِ خالصِ Laravel است که `GateGuard` را با `$request->ip()` صدا می‌زند؛ آدرسِ پراکسی را
`TrustProxies` خودِ Laravel حل می‌کند و برای Kelid `trustProxy: false` می‌ماند. برای `PdoStore` یک اتصال
جداگانه (`kelid`) به همان پایگاه‌داده تعریف کنید تا با تراکنش‌های درخواست قاطی نشود، مایگریشن را با
`PdoStore::migrate()` اجرا کنید و `purgeExpired()` را در `Schedule` هر دقیقه بزنید. کد کامل سرویس‌پرووایدر،
میان‌افزار و مسیرها در بخش انگلیسی بالاست.

### وب‌کامپوننت

فایل `kelid.min.js` را از سرور خودتان سرو کنید (CDN لازم نیست) و عنصر `<kelid-captcha endpoint="/kelid/challenge" action="contact">`
را در صفحه بگذارید. رویداد `kelid-solved` جواب را می‌دهد؛ آن را همراه با `captcha.signals` به سرور بفرستید و
پس از پذیرش سرور `captcha.confirm()` را صدا بزنید.

### مدل امنیتی و محدودیت‌ها

صادقانه: **کلید ربات‌ها را کند و گران می‌کند، اما جلوی مهاجمِ مصمم را نمی‌گیرد.** آن را یکی از لایه‌های
دفاع بدانید نه همه‌ی آن. پاسخ هیچ‌وقت از سرور بیرون نمی‌رود، هر چالش یک‌بارمصرف است و پاسخ غلط چالش را
می‌سوزاند. این سامانه در برابر مزارع کپچای انسانی، مدل‌های بینایی که رد حرکتِ شبیه انسان تولید کنند، و دستگاه‌های
آلوده‌ی کاربران محافظت نمی‌کند، و فایروال برنامه (WAF) نیست. اثبات کار یک هزینه‌ی کوچک و محدود است، نه مرز امنیتی.
`trustProxy: true` را فقط پشت پراکسی‌ای که `X-Forwarded-For` را بازنویسی می‌کند روشن کنید، `secret` را در مخزن
نگذارید و برای اتصال Redis یا پایگاه‌داده زمان‌بُر (timeout) بگذارید.

### کارایی و استقرار

ساختن پازل در PHP کارِ پردازنده است و بسیار کندتر از Node: در یک ماشین توسعه‌ی شلوغ (ویندوز و Docker) حدود
۰٫۵ تا ۰٫۹ ثانیه برای هر پازل اندازه‌گیری شد؛ روی سرور لینوکس امروزی کمتر است، پس روی سخت‌افزار خودتان با
`tools/bench-puzzles.php` اندازه بگیرید. opcache را حتماً روشن کنید (درخواستِ اولِ یک کارگر سرد چند ثانیه طول می‌کشد)،
صدور چالش را روی یک استخر FPM جدا (با `pm.max_children` جدا) بگذارید و به محدودسازی نرخ تکیه کنید. **پیش‌گرم‌کردن
(ساخت پازل از قبل) در بسته نیست.** استخر کارگر و صف مثل Node ندارد؛ کنترل هم‌زمانی با وب‌سرور است.

### هم‌ارزی با Node

درستی کار با بردارهای طلایی (golden vectors) که از خودِ کتابخانه‌ی Node ساخته می‌شوند سنجیده می‌شود
(`tools/check-fixtures-fresh.mjs` کهنه‌بودن آن‌ها را بررسی می‌کند). چالشِ صادرشده با Node در PHP تأیید می‌شود
و برعکس. پیکسل‌های تصویر یکسان است؛ بایت‌های فشرده‌ی PNG ممکن است فرق کند، در موارد نادر آخرین بیتِ
توابع ریاضی روی ویندوز–Node فرق می‌کند، استخر کارگر نداریم و `MemoryStore` به ازای هر فرایند جداست.

### توسعه، آزمون و انتشار

```sh
composer install && composer check   # آزمون‌ها (PHPUnit)، تحلیل ایستا (PHPStan) و سبک کد (php-cs-fixer)
```

انتشار روی Packagist **دستی** است و خودکار انجام نمی‌شود (نام بسته `tejaratshayan/kelid`؛ بخش «Publishing to
Packagist» بالا). مجوز: MIT؛ فایل [LICENSE](LICENSE).

</div>
