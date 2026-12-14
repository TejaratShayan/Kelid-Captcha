<?php

declare(strict_types=1);

/**
 * Router of the Kelid PHP example (php -S ... public/index.php). Routes:
 *
 *   GET  /                  the page
 *   GET  /kelid.min.js      the <kelid-captcha> element, from the monorepo build (no CDN)
 *   POST /kelid/challenge   issues challenges (rate limited per address, network and device)
 *   POST /login             risk based: repeated failures raise the level (proof of work, box, puzzle)
 *   POST /contact           a plain puzzle check with Kelid::verify, no risk engine
 *   POST /comment           at least the "I'm not a robot" box
 *   POST /send-sms          costly: always a puzzle, one solved puzzle covers 3 sends
 *   POST /login/otp         out-of-band pass for people who cannot solve a puzzle (WCAG 2.2 SC 3.3.8)
 */

use TejaratShayan\Kelid\Challenge\Level;
use TejaratShayan\Kelid\Challenge\VerifyContext;
use TejaratShayan\Kelid\Exception\KelidException;
use TejaratShayan\Kelid\Gate\GateException;
use TejaratShayan\Kelid\Gate\OutOfBandRequest;
use TejaratShayan\Kelid\Http\BodyDecoder;
use TejaratShayan\Kelid\Http\BodyException;
use TejaratShayan\Kelid\Http\ChallengeEndpoint;
use TejaratShayan\Kelid\Http\ClientIp;
use TejaratShayan\Kelid\Http\ErrorMapper;
use TejaratShayan\Kelid\Http\GateGuard;
use TejaratShayan\Kelid\Http\HttpResult;
use TejaratShayan\Kelid\Http\PlainHttp;
use TejaratShayan\Kelid\Http\PlainRequest;
use TejaratShayan\Kelid\Http\SignalsParser;
use TejaratShayan\Kelid\Risk\RiskKeys;
use TejaratShayan\Kelid\Risk\RiskOutcome;

$app = require __DIR__ . '/../app/bootstrap.php';
/** @var \TejaratShayan\Kelid\Kelid $kelid */
$kelid = $app['kelid'];
/** @var \TejaratShayan\Kelid\Gate\Gate $gate */
$gate = $app['gate'];
/** @var \TejaratShayan\Kelid\Http\HttpOptions $http */
$http = $app['http'];

/** The JSON object of the body, or an empty array (a guard has already refused what it must). */
function jsonBody(PlainRequest $request, int $max): array
{
    try {
        $body = BodyDecoder::decode($request->body, $max);
    } catch (BodyException) {
        return [];
    }

    return is_array($body) ? $body : [];
}

function sendJson(int $status, array $body): void
{
    PlainHttp::emit(HttpResult::noStore($status, $body));
}

function serveFile(string $path, string $type): void
{
    if (!is_file($path)) {
        sendJson(404, ['error' => 'not_found', 'message' => 'Missing ' . basename($path) . ' (run npm run build at the repository root).']);

        return;
    }
    header('Content-Type: ' . $type);
    header('X-Content-Type-Options: nosniff');
    readfile($path);
}

$path = parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH);
$path = is_string($path) ? $path : '/';
$method = strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET');

try {
    if ($method === 'GET' && $path === '/') {
        serveFile(__DIR__ . '/index.html', 'text/html; charset=utf-8');

        return;
    }
    if ($method === 'GET' && $path === '/kelid.min.js') {
        // The element straight from the monorepo build; with composer you would copy it into public/.
        serveFile(__DIR__ . '/../../../packages/web/dist/kelid.min.js', 'text/javascript; charset=utf-8');

        return;
    }

    // Test seam of the end-to-end suite only (KELID_E2E=1, private or loopback clients, which covers
    // a docker bridge too): the stored answer of a challenge, because a test cannot read a picture
    // like a person. Never enable in production.
    if ($app['e2e'] && $method === 'GET' && $path === '/__e2e/answer') {
        $remote = $_SERVER['REMOTE_ADDR'] ?? '';
        $local = filter_var($remote, FILTER_VALIDATE_IP) !== false
            && filter_var($remote, FILTER_VALIDATE_IP, FILTER_FLAG_NO_PRIV_RANGE | FILTER_FLAG_NO_RES_RANGE) === false;
        $id = is_string($_GET['id'] ?? null) ? $_GET['id'] : '';
        $raw = $local && preg_match('/^[0-9a-f]{32}$/D', $id) === 1
            ? $app['store']->get('challenge:' . $id)
            : null;
        $stored = $raw === null ? null : json_decode($raw, true);
        sendJson(200, ['answer' => is_array($stored) ? ($stored['puzzle'] ?? null) : null]);

        return;
    }

    $request = PlainHttp::fromGlobals($http->maxBodyBytes);
    $ip = ClientIp::resolve($request->header('x-forwarded-for'), $request->remoteAddr, $http->trustProxy);

    /** Runs a guard; on refusal sends the answer and returns null, else the outcome. */
    $guarded = static function (GateGuard $guard) use ($request, $http): ?\TejaratShayan\Kelid\Http\GuardOutcome {
        $outcome = $guard->checkRequest($request, $http);
        if (!$outcome->isAllowed()) {
            PlainHttp::emit($outcome->response ?? HttpResult::noStore(500, ['error' => 'internal']));

            return null;
        }

        return $outcome;
    };

    switch ($method . ' ' . $path) {
        case 'POST /kelid/challenge':
            PlainHttp::serveChallenge(new ChallengeEndpoint($gate, $http));

            return;

        case 'POST /login':
            $guard = new GateGuard(
                $gate,
                'login',
                keys: static fn (array $body): array => [
                    'account' => is_string($body['user'] ?? null) ? $body['user'] : null,
                    'subject' => is_string($body['user'] ?? null) ? $body['user'] : null,
                ],
            );
            if (($outcome = $guarded($guard)) === null) {
                return;
            }
            $body = jsonBody($request, $http->maxBodyBytes);
            $users = ['alice' => 'correct horse']; // DEMO ONLY: use password_hash / password_verify
            $user = is_string($body['user'] ?? null) ? $body['user'] : '';
            $password = is_string($body['password'] ?? null) ? $body['password'] : '';
            $ok = isset($users[$user]) && hash_equals($users[$user], $password);
            // Report the outcome: failures raise the next score, a success trusts the device.
            $gate->recordOutcome($outcome->request, $ok ? RiskOutcome::Success : RiskOutcome::Failure);
            sendJson($ok ? 200 : 401, ['ok' => $ok]);

            return;

        case 'POST /contact':
            // The plain check: Kelid::verify alone, no risk engine. Use the SAME action and binding
            // the challenge was issued with: the device id the browser sent, else the address.
            $body = jsonBody($request, $http->maxBodyBytes);
            $deviceId = SignalsParser::parse($body['kelidSignals'] ?? null)?->deviceId;
            $verdict = $kelid->verify(
                $body['kelid'] ?? null,
                new VerifyContext('contact', $deviceId !== null ? 'dev:' . $deviceId : 'ip:' . $ip),
            );
            if ($verdict->ok) {
                sendJson(200, ['ok' => true]);
            } else {
                // 'expired' (never judged: fetch a fresh puzzle) or 'invalid' (judged and wrong).
                sendJson(403, ['ok' => false, 'error' => 'challenge_required', 'reason' => $verdict->reason?->value]);
            }

            return;

        case 'POST /comment':
            // A low-stakes action: everybody gets at least the box (a puzzle when it looks doubtful).
            // A checkbox is cheap to fake, so never use it alone for something costly.
            if (($outcome = $guarded(new GateGuard($gate, 'comment', minLevel: Level::Checkbox))) === null) {
                return;
            }
            sendJson(200, ['posted' => true, 'level' => $outcome->result?->level->value]);

            return;

        case 'POST /send-sms':
            // A costly action: always a puzzle, and one solved puzzle covers only 3 sends.
            if (($outcome = $guarded(new GateGuard($gate, 'send-sms', minLevel: Level::Captcha, cost: 1))) === null) {
                return;
            }
            sendJson(200, ['sent' => true, 'cleared' => $outcome->result?->cleared === true]);

            return;

        case 'POST /login/otp':
            $body = jsonBody($request, $http->maxBodyBytes);
            $user = is_string($body['user'] ?? null) ? $body['user'] : '';
            $code = is_string($body['code'] ?? null) ? $body['code'] : '';
            // DEMO ONLY: a real app generated and sent a random code and compares it in constant
            // time with its own attempt limit. The fixed code only keeps the example runnable.
            if ($user !== 'alice' || !hash_equals('000000', $code)) {
                sendJson(401, ['ok' => false]);

                return;
            }
            // Call passOutOfBand ONLY after your own verification succeeded, never on a client's
            // say-so. It leaves one single-use pass for this action, device and account.
            try {
                $gate->passOutOfBand(new OutOfBandRequest('login', $ip, $user, SignalsParser::parse($body['kelidSignals'] ?? null)));
            } catch (GateException $error) {
                PlainHttp::emit(ErrorMapper::toResult($error));

                return;
            }
            sendJson(200, ['ok' => true, 'next' => 'repeat the login without a solution']);

            return;

        default:
            sendJson(404, ['error' => 'not_found']);
    }
} catch (KelidException $error) {
    PlainHttp::emit(ErrorMapper::toResult($error));
} catch (Throwable $error) {
    // Never show details to the client.
    error_log('example: ' . $error::class . ': ' . $error->getMessage());
    sendJson(500, ['error' => 'internal']);
}
