<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid;

use Closure;
use JsonException;
use TejaratShayan\Kelid\Challenge\ChallengeRequest;
use TejaratShayan\Kelid\Challenge\FailureReason;
use TejaratShayan\Kelid\Challenge\IssuedChallenge;
use TejaratShayan\Kelid\Challenge\JsonCodec;
use TejaratShayan\Kelid\Challenge\KelidEvent;
use TejaratShayan\Kelid\Challenge\KelidProof;
use TejaratShayan\Kelid\Challenge\Level;
use TejaratShayan\Kelid\Challenge\PuzzleType;
use TejaratShayan\Kelid\Challenge\Solution;
use TejaratShayan\Kelid\Challenge\SolutionParser;
use TejaratShayan\Kelid\Challenge\Verdict;
use TejaratShayan\Kelid\Challenge\VerifyContext;
use TejaratShayan\Kelid\Config\KelidOptions;
use TejaratShayan\Kelid\Exception\ConfigException;
use TejaratShayan\Kelid\Exception\KelidException;
use TejaratShayan\Kelid\Motion\TraceCheck;
use TejaratShayan\Kelid\Motion\TraceInput;
use TejaratShayan\Kelid\Motion\TraceLimits;
use TejaratShayan\Kelid\Motion\TraceSample;
use TejaratShayan\Kelid\Pow\ProofOfWork;
use TejaratShayan\Kelid\Puzzle\Accessible;
use TejaratShayan\Kelid\Puzzle\AccessibleChallenge;
use TejaratShayan\Kelid\Puzzle\AnswerCheck;
use TejaratShayan\Kelid\Puzzle\GeneratedPuzzle;
use TejaratShayan\Kelid\Puzzle\Num;
use TejaratShayan\Kelid\Puzzle\Png;
use TejaratShayan\Kelid\Puzzle\PuzzleAnswer;
use TejaratShayan\Kelid\Puzzle\PuzzleGenerator;
use TejaratShayan\Kelid\Puzzle\Style;
use TejaratShayan\Kelid\Puzzle\StyleProfile;
use TejaratShayan\Kelid\Random\RandomInterface;
use TejaratShayan\Kelid\Random\SecureRandom;
use TejaratShayan\Kelid\Store\StoreInterface;
use Throwable;

/**
 * The captcha server: issues challenges (puzzle, proof of work, checkbox) and judges solutions.
 *
 * Single use is atomic: {@see verify()} consumes the challenge with the store's `getDel`, whatever
 * the outcome, so a wrong answer burns it and parallel submissions of one solution yield at most
 * one success. A wrong answer never throws; only an unavailable store does.
 *
 * @phpstan-import-type Answer from PuzzleAnswer
 * @phpstan-type PowRecord array{salt: string, challenge: string, maxNumber: int, signature: string}
 * @phpstan-type StoredChallenge array{action: string, bind: string, level: Level, pow: PowRecord|null, issuedAtMs: int, puzzle: Answer|null, puzzleMac: string|null, soft: list<string|null>|null}
 */
final class Kelid
{
    private const LAST_FAILED_TTL_SECONDS = 600;
    private const TRACE_REPLAY_TTL_SECONDS = 600;
    /** A checkbox view time may exceed the server's own measurement by this much (rounding, clocks). */
    private const CHECKBOX_CLAIM_SLACK_MS = 1000;

    public readonly int $ttlSeconds;
    public readonly ?int $powDifficulty;
    public readonly bool $checkboxEnabled;
    public readonly bool $accessibleEnabled;

    private readonly string $secret;
    private readonly StoreInterface $store;
    /** @var Closure(): int */
    private readonly Closure $clock;
    private readonly RandomInterface $random;
    /** @var list<PuzzleType> */
    private readonly array $types;
    private readonly int $minSolveMs;
    private readonly int $minCheckboxMs;
    private readonly ?TraceLimits $traceLimits;
    private readonly bool $detectTraceReplay;
    private readonly PuzzleGenerator $generator;
    /** @var Closure(PuzzleType): GeneratedPuzzle */
    private readonly Closure $source;
    /** @var (Closure(KelidEvent): void)|null */
    private readonly ?Closure $onEvent;

    public function __construct(KelidOptions $options)
    {
        if (strlen($options->secret) < 16) {
            throw new ConfigException('secret must be at least 16 characters');
        }
        $ttl = $options->ttlSeconds;
        if ($ttl < 10 || $ttl > 3600) {
            throw new ConfigException('ttlSeconds must be between 10 and 3600');
        }
        $types = $options->types ?? PuzzleType::defaults();
        if ($types === []) {
            throw new ConfigException('types must be a non-empty subset of the puzzle types');
        }
        $minCheckboxMs = $options->checkboxMinElapsedMs;
        if ($minCheckboxMs < 0 || $minCheckboxMs > $ttl * 1000) {
            throw new ConfigException('checkbox.minElapsedMs must be between 0 and the challenge lifetime');
        }
        $powMax = $options->powDifficulty === false ? null : $options->powDifficulty;
        if ($powMax !== null && ($powMax < 1 || $powMax > ProofOfWork::HARD_MAX)) {
            throw new ConfigException('pow.difficulty must be an integer between 1 and 50 000 000');
        }
        if ($options->checkbox && $powMax === null) {
            throw new ConfigException('The checkbox level needs proof of work to be enabled');
        }
        if ($options->minSolveMs < 0) {
            throw new ConfigException('minSolveMs must not be negative');
        }

        $this->secret = $options->secret;
        $this->store = $options->store;
        $this->ttlSeconds = $ttl;
        $this->types = $types;
        $this->powDifficulty = $powMax;
        $this->checkboxEnabled = $options->checkbox;
        $this->accessibleEnabled = $options->accessible;
        $this->minSolveMs = $options->minSolveMs;
        $this->minCheckboxMs = $minCheckboxMs;
        $this->clock = $options->clock ?? static fn(): int => (int) floor(microtime(true) * 1000);
        $this->random = $options->random ?? new SecureRandom();
        $this->traceLimits = $options->trace ? ($options->traceLimits ?? new TraceLimits()) : null;
        $this->detectTraceReplay = $options->trace && $options->detectTraceReplay;
        $this->generator = $options->generator ?? new PuzzleGenerator(
            style: Style::derive($options->styleSecret ?? Style::defaultStyleSecret($options->secret)),
            locale: $options->locale,
        );
        $this->source = $options->puzzleSource ?? fn(PuzzleType $type): GeneratedPuzzle => $this->generator->generate($type);
        $this->onEvent = $options->onEvent;
    }

    /** Convenience factory. */
    public static function create(KelidOptions $options): self
    {
        return new self($options);
    }

    /** Is proof of work switched on (the `pow` level exists only then)? */
    public function powEnabled(): bool
    {
        return $this->powDifficulty !== null;
    }

    /** The look of this installation. */
    public function style(): StyleProfile
    {
        return $this->generator->style();
    }

    /**
     * Draws a puzzle and returns the part of it that is safe to send to the browser.
     *
     * @throws KelidException on a configuration or store problem (never for user input)
     */
    public function challenge(ChallengeRequest $request): IssuedChallenge
    {
        if ($request->action === '' || \TejaratShayan\Kelid\Support\Utf16::length($request->action) > 128) {
            throw new ConfigException('action must be a non-empty string of at most 128 characters');
        }
        $level = $request->level ?? Level::Captcha;
        $powMax = $this->powDifficulty;
        if ($level === Level::Pow && $powMax === null) {
            throw new ConfigException('The pow level needs proof of work to be enabled');
        }
        if ($level === Level::Checkbox && !$this->checkboxEnabled) {
            throw new ConfigException('The checkbox level is not enabled');
        }
        if ($request->accessible && !$this->accessibleEnabled) {
            throw new ConfigException('Accessible challenges are disabled');
        }
        $bind = $this->bindKey($request->bindTo);
        $id = bin2hex($this->random->bytes(16));
        $issuedAtMs = ($this->clock)();
        $expiresAtSeconds = intdiv($issuedAtMs, 1000) + $this->ttlSeconds;

        $effectivePowMax = $powMax === null
            ? null
            : ($request->powDifficulty !== null && $request->powDifficulty >= 1
                ? min(ProofOfWork::HARD_MAX, $request->powDifficulty)
                : $powMax);
        $pow = null;
        if ($effectivePowMax !== null) {
            $salt = $id . '.' . $expiresAtSeconds . '.' . bin2hex($this->random->bytes(8));
            $digest = ProofOfWork::digest($salt, $this->random->int(0, $effectivePowMax));
            $pow = [
                'salt' => $salt,
                'challenge' => $digest,
                'maxNumber' => $effectivePowMax,
                'signature' => ProofOfWork::signature($this->secret, $salt, $digest, $effectivePowMax),
            ];
        }
        $puzzle = null;
        $accessibleChallenge = null;
        if ($level === Level::Captcha) {
            if ($request->accessible) {
                // English only, whatever the locale is (it is read aloud).
                $accessibleChallenge = Accessible::generate($this->random);
            } else {
                $puzzle = ($this->source)($this->pickType($request, $bind));
            }
        }
        $storedAnswer = $accessibleChallenge instanceof AccessibleChallenge
            ? ['kind' => 'accessible', 'expected' => $accessibleChallenge->expected]
            : $puzzle?->answer;
        $soft = null;
        if ($level === Level::Checkbox && $request->softContext !== null) {
            $soft = array_map(
                fn(string $part): ?string => $part === '' ? null : $this->softKey($part),
                array_slice($request->softContext, 0, 8),
            );
        }
        $stored = [
            'action' => $request->action,
            'bind' => $bind,
            'level' => $level->value,
            'pow' => $pow,
            'issuedAtMs' => $issuedAtMs,
            'puzzle' => $storedAnswer,
            'puzzleMac' => $storedAnswer === null ? null : $this->puzzleMac($id, $storedAnswer),
            'soft' => $soft,
        ];
        // NX: a (practically impossible) id collision must never overwrite a pending challenge.
        if (!$this->store->set('challenge:' . $id, JsonCodec::encode($stored), $this->ttlSeconds, true)) {
            throw new KelidException('Could not store the challenge', 'store');
        }
        $this->emit(new KelidEvent('challenge', $accessibleChallenge !== null ? 'accessible' : ($puzzle !== null ? $puzzle->type->value : 'none')));

        return new IssuedChallenge(
            id: $id,
            level: $level,
            issuedAt: self::isoDate($issuedAtMs),
            expiresAt: self::isoDate($expiresAtSeconds * 1000),
            type: $puzzle?->type,
            accessible: $accessibleChallenge !== null,
            prompt: $accessibleChallenge?->prompt,
            image: $puzzle !== null ? Png::toDataUrl($puzzle->image) : null,
            piece: $puzzle?->piece !== null ? Png::toDataUrl($puzzle->piece) : null,
            width: $puzzle?->width,
            height: $puzzle?->height,
            pieceWidth: $puzzle?->pieceWidth,
            pieceHeight: $puzzle?->pieceHeight,
            count: $puzzle?->count,
            columns: $puzzle?->columns,
            rows: $puzzle?->rows,
            pow: $pow === null ? null : ['algorithm' => ProofOfWork::ALGORITHM] + $pow,
        );
    }

    /**
     * Judges a solution (the decoded JSON body). Consumes the challenge whatever the outcome.
     *
     * @throws KelidException only when the store fails
     */
    public function verify(mixed $raw, VerifyContext $context): Verdict
    {
        $solution = SolutionParser::parse($raw);
        if ($solution === null) {
            $this->emit(new KelidEvent('verify', 'none', 'malformed'));

            return Verdict::refused(FailureReason::Invalid);
        }
        // Atomic read-and-delete: the single-use guarantee under concurrent submissions.
        $found = $this->store->getDel('challenge:' . $solution->id);
        if ($found === null) {
            $this->emit(new KelidEvent('verify', 'none', 'unknown'));

            return Verdict::refused(FailureReason::Expired);
        }
        $stored = self::decodeStored($found);
        if ($stored === null) {
            $this->emit(new KelidEvent('verify', 'none', 'tampered'));

            return Verdict::refused(FailureReason::Invalid);
        }
        $puzzle = $stored['puzzle'];
        $kind = $puzzle === null ? 'none' : $puzzle['kind'];
        // Issued for another action or binding: never judged, a fresh puzzle is the remedy.
        if ($stored['action'] !== $context->action || !hash_equals($stored['bind'], $this->bindKey($context->bindTo))) {
            $this->emit(new KelidEvent('verify', $kind, 'mismatch'));

            return Verdict::refused(FailureReason::Expired);
        }
        [$outcome, $finding] = $this->judge($stored, $solution->id, $solution, $context);
        $isCheckbox = $stored['level'] === Level::Checkbox;
        // Anti-trace-replay: reject exact reuse of a previously accepted pointer drag trace.
        $trace = $solution->trace;
        if ($trace !== null && $this->detectTraceReplay && self::isReplayCandidate($outcome, $stored, $kind, $solution, $context, count($trace))) {
            $fresh = $this->store->set('trace:' . self::traceFingerprint($trace), '1', self::TRACE_REPLAY_TTL_SECONDS, true);
            if (!$fresh) {
                [$outcome, $finding] = ['trace', 'replayed-trace'];
            }
        }
        $this->emit(new KelidEvent('verify', $kind, $outcome, $finding));
        if ($outcome === 'escalate') {
            return Verdict::refused(FailureReason::Escalate);
        }
        if ($outcome !== 'ok') {
            if ($stored['bind'] !== '-' && $kind !== 'none' && $kind !== 'accessible') {
                try {
                    $this->store->set('last:' . $stored['bind'], $kind, self::LAST_FAILED_TTL_SECONDS);
                } catch (Throwable) {
                    // Best effort: only used to vary the next puzzle.
                }
            }

            return Verdict::refused(FailureReason::Invalid);
        }

        return Verdict::accepted(new KelidProof(
            action: $stored['action'],
            level: $stored['level'],
            type: $kind === 'accessible' || $kind === 'none' ? null : PuzzleType::tryFrom($kind),
            bindTo: $context->bindTo,
            verifiedAt: ($this->clock)(),
            accessible: $kind === 'accessible',
            input: $isCheckbox ? $solution->input : null,
        ));
    }

    /**
     * @param StoredChallenge $stored
     *
     * @return array{string, string|null} outcome and, for the motion check, the finding
     */
    private function judge(array $stored, string $id, Solution $solution, VerifyContext $context): array
    {
        // A higher level satisfies a lower requirement; a lower one never satisfies a higher one.
        $required = $context->required;
        if (!$stored['level']->satisfies($required)) {
            return ['level', null];
        }
        $answer = $stored['puzzle'];
        if ($stored['level'] === Level::Captcha
            && ($answer === null || $stored['puzzleMac'] === null || !hash_equals($stored['puzzleMac'], $this->puzzleMac($id, $answer)))) {
            return ['tampered', null];
        }
        $pow = $stored['pow'];
        if ($pow !== null) {
            if (!hash_equals($pow['signature'], ProofOfWork::signature($this->secret, $pow['salt'], $pow['challenge'], $pow['maxNumber']))) {
                return ['tampered', null];
            }
            if (!ProofOfWork::check($pow['salt'], $pow['challenge'], $pow['maxNumber'], $solution->powNumber)) {
                return ['pow', null];
            }
        }
        if ($stored['level'] === Level::Checkbox && $required === Level::Checkbox) {
            return $this->judgeCheckbox($stored, $solution, $context);
        }
        if ($stored['level'] !== Level::Captcha) {
            return ['ok', null];
        }
        $tooFast = ($this->clock)() - $stored['issuedAtMs'] < $this->minSolveMs;
        if ($answer['kind'] === 'accessible') {
            if (!AnswerCheck::isCorrect($answer, $solution)) {
                return ['wrong', null];
            }

            return $tooFast ? ['too-fast', null] : ['ok', null];
        }
        if ($solution->type !== $answer['kind'] || !AnswerCheck::isCorrect($answer, $solution)) {
            return ['wrong', null];
        }
        if ($tooFast) {
            return ['too-fast', null];
        }
        if ($this->traceLimits !== null) {
            $piece = null;
            if ($answer['kind'] === 'slider') {
                $piece = ['size' => $answer['size'], 'startX' => $answer['start']['x'], 'startY' => $answer['start']['y']];
            }
            $finding = TraceCheck::check(
                new TraceInput(
                    type: $answer['kind'],
                    input: $solution->input === 'keyboard' ? 'keyboard' : 'pointer',
                    trace: $solution->trace,
                    x: $solution->x,
                    y: $solution->y,
                    piece: $piece,
                    taps: $solution->taps,
                    // Rotate, ring and scale key traces must end on the state the answer claims.
                    angle: $solution->angle,
                    scale: $solution->scale,
                ),
                $this->traceLimits,
            );
            if ($finding !== null) {
                return ['trace', $finding];
            }
        }

        return ['ok', null];
    }

    /**
     * The checkbox. Impossible claims are refused (`wrong`, `malformed`); anything merely doubtful
     * (too quick, a pointer approach that does not look like a hand, another network) is `escalate`:
     * the caller then asks for a puzzle instead of failing a possibly real person.
     *
     * @param StoredChallenge $stored
     *
     * @return array{string, string|null}
     */
    private function judgeCheckbox(array $stored, Solution $solution, VerifyContext $context): array
    {
        $click = $solution->click;
        $box = $solution->box;
        $elapsedMs = $solution->elapsedMs;
        $input = $solution->input;
        if (
            ($solution->type !== null && $solution->type !== 'checkbox')
            || $click === null || $box === null || $elapsedMs === null || $input === null
        ) {
            return ['malformed', null];
        }
        // The click is on the box, and the box was not on screen for longer than the challenge lives
        // nor longer than the server itself measured since issue.
        if ($click['x'] < 0 || $click['y'] < 0 || $click['x'] > $box['width'] || $click['y'] > $box['height']) {
            return ['wrong', null];
        }
        $sinceIssue = ($this->clock)() - $stored['issuedAtMs'];
        if ($elapsedMs > $this->ttlSeconds * 1000 || $elapsedMs > $sinceIssue + self::CHECKBOX_CLAIM_SLACK_MS) {
            return ['wrong', null];
        }
        if ($elapsedMs < $this->minCheckboxMs || $sinceIssue < $this->minCheckboxMs) {
            return ['escalate', 'too-fast'];
        }
        if ($this->traceLimits !== null) {
            $finding = TraceCheck::check(
                new TraceInput(type: 'checkbox', input: $input, trace: $solution->trace, click: $click, elapsedMs: $elapsedMs),
                $this->traceLimits,
            );
            if ($finding !== null) {
                return ['escalate', $finding];
            }
        }
        foreach ($stored['soft'] ?? [] as $index => $expected) {
            $now = $context->softContext[$index] ?? null;
            if ($expected !== null && ($now === null || !hash_equals($expected, $this->softKey($now)))) {
                return ['escalate', 'context'];
            }
        }

        return ['ok', null];
    }

    private function pickType(ChallengeRequest $request, string $bind): PuzzleType
    {
        if ($request->type !== null) {
            return $request->type;
        }
        // Never the type just left ("another puzzle") nor the one just failed.
        $last = $bind === '-' ? null : $this->store->get('last:' . $bind);
        $options = array_values(array_filter(
            $this->types,
            static fn(PuzzleType $type): bool => $type !== $request->avoid && $type->value !== $last,
        ));
        $pool = $options !== [] ? $options : $this->types;

        return $pool[$this->random->int(0, count($pool) - 1)];
    }

    /**
     * Is this a trace whose reuse must be refused: a pointer drag that was accepted, or (checkbox) the
     * approach of a pointer even when it was only doubtful.
     *
     * @param StoredChallenge $stored
     */
    private static function isReplayCandidate(string $outcome, array $stored, string $kind, Solution $solution, VerifyContext $context, int $samples): bool
    {
        if ($outcome === 'ok' && $stored['puzzle'] !== null && $kind !== 'accessible') {
            return $samples >= ($solution->input === 'keyboard' ? 3 : 8);
        }

        return ($outcome === 'ok' || $outcome === 'escalate')
            && $stored['level'] === Level::Checkbox
            && $context->required === Level::Checkbox
            && $solution->input === 'pointer'
            && $samples >= 8;
    }

    /**
     * Hashes the relative `(dt, dx, dy)` deltas of a trace to detect replays: deltas make a copy
     * shifted to another start time or place match. Any per-sample noise yields a new fingerprint,
     * so a jittered replay is not caught here; attempt caps, proof of work and rate limits bound it.
     *
     * @param list<TraceSample> $trace
     */
    private static function traceFingerprint(array $trace): string
    {
        $deltas = [];
        for ($i = 1, $count = count($trace); $i < $count; ++$i) {
            $a = $trace[$i - 1];
            $b = $trace[$i];
            $deltas[] = ($b->t - $a->t) . ',' . Num::round($b->x - $a->x) . ',' . Num::round($b->y - $a->y);
        }

        return substr(hash('sha256', implode(';', $deltas)), 0, 32);
    }

    /** @return StoredChallenge|null */
    private static function decodeStored(string $json): ?array
    {
        try {
            $data = json_decode($json, true, 32, JSON_THROW_ON_ERROR);
        } catch (JsonException) {
            return null;
        }
        if (!is_array($data) || !is_string($data['action'] ?? null) || !is_string($data['bind'] ?? null)) {
            return null;
        }
        $level = is_string($data['level'] ?? null) ? Level::tryFrom($data['level']) : null;
        $issuedAt = $data['issuedAtMs'] ?? null;
        if ($level === null || !(is_int($issuedAt) || is_float($issuedAt))) {
            return null;
        }
        $pow = $data['pow'] ?? null;
        if ($pow !== null) {
            if (
                !is_array($pow) || !is_string($pow['salt'] ?? null) || !is_string($pow['challenge'] ?? null)
                || !is_string($pow['signature'] ?? null) || !is_int($pow['maxNumber'] ?? null)
            ) {
                return null;
            }
            $pow = ['salt' => $pow['salt'], 'challenge' => $pow['challenge'], 'maxNumber' => $pow['maxNumber'], 'signature' => $pow['signature']];
        }
        $puzzle = $data['puzzle'] ?? null;
        if ($puzzle !== null && (!is_array($puzzle) || !is_string($puzzle['kind'] ?? null))) {
            return null;
        }
        /** @var Answer|null $puzzle validated above (shape and signature are checked before it is trusted) */
        $mac = $data['puzzleMac'] ?? null;
        if ($mac !== null && !is_string($mac)) {
            return null;
        }
        $soft = $data['soft'] ?? null;
        if ($soft !== null) {
            if (!is_array($soft) || !array_is_list($soft)) {
                return null;
            }
            foreach ($soft as $part) {
                if ($part !== null && !is_string($part)) {
                    return null;
                }
            }
        }

        return [
            'action' => $data['action'],
            'bind' => $data['bind'],
            'level' => $level,
            'pow' => $pow,
            'issuedAtMs' => (int) $issuedAt,
            'puzzle' => $puzzle,
            'puzzleMac' => $mac,
            'soft' => $soft,
        ];
    }

    /** @param array<string, mixed> $answer */
    private function puzzleMac(string $id, array $answer): string
    {
        return hash_hmac('sha256', 'puzzle.' . $id . '.' . JsonCodec::encode($answer), $this->secret);
    }

    private function bindKey(?string $bindTo): string
    {
        return $bindTo === null ? '-' : substr(hash('sha256', $bindTo), 0, 32);
    }

    private function softKey(string $value): string
    {
        return substr(hash('sha256', 'soft.' . $value), 0, 32);
    }

    private function emit(KelidEvent $event): void
    {
        if ($this->onEvent === null) {
            return;
        }
        try {
            ($this->onEvent)($event);
        } catch (Throwable) {
            // An observer must never break verification.
        }
    }

    /** `Date.prototype.toISOString` for epoch milliseconds. */
    private static function isoDate(int $ms): string
    {
        return gmdate('Y-m-d\TH:i:s', intdiv($ms, 1000)) . sprintf('.%03dZ', $ms % 1000);
    }
}
