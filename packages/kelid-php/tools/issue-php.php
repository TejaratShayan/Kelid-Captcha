<?php

declare(strict_types=1);

/**
 * Issues challenges with the PHP library and writes them, with the verdicts PHP gave to valid and
 * invalid solutions, to a JSON file that tools/check-php-issued.mjs verifies with the real Node
 * library (same secret): a PHP-issued challenge must verify in Node.
 *
 *   php tools/issue-php.php [outFile] [--quick]
 *
 * Default output: tests/Fixtures/php-issued.json. `--quick` draws only a few real puzzles.
 * Needs the dev dependencies (the test support classes are used for the known puzzles).
 */

use TejaratShayan\Kelid\Challenge\ChallengeRequest;
use TejaratShayan\Kelid\Challenge\IssuedChallenge;
use TejaratShayan\Kelid\Challenge\KelidEvent;
use TejaratShayan\Kelid\Challenge\Level;
use TejaratShayan\Kelid\Challenge\PuzzleType;
use TejaratShayan\Kelid\Challenge\VerifyContext;
use TejaratShayan\Kelid\Tests\Support\AnswerSolutions;
use TejaratShayan\Kelid\Tests\Support\KelidWorld;
use TejaratShayan\Kelid\Tests\Support\KnownPuzzles;
use TejaratShayan\Kelid\Tests\Support\TraceFixtures;

require \dirname(__DIR__) . '/vendor/autoload.php';

$args = array_slice($argv, 1);
$quick = in_array('--quick', $args, true);
$args = array_values(array_filter($args, static fn(string $a): bool => $a !== '--quick'));
$out = $args[0] ?? \dirname(__DIR__) . '/tests/Fixtures/php-issued.json';

/** @var list<array<string, mixed>> $cases */
$cases = [];

/**
 * @param array<string, mixed> $options  KelidOptions overrides (named arguments)
 * @param array<string, mixed> $describe what a verifier must be configured with
 * @param Closure(object): void $body
 */
$scenario = static function (string $name, array $options, array $describe, Closure $body) use (&$cases): void {
    $w = new KelidWorld($options, null, $name);
    $record = ['name' => $name, 'options' => $describe + [
        'ttlSeconds' => 120, 'minSolveMs' => 800, 'checkbox' => false, 'checkboxMinElapsedMs' => 400,
        'trace' => true, 'minDragDurationMs' => null, 'detectTraceReplay' => true, 'accessible' => false, 'powDifficulty' => 300,
    ], 'issued' => [], 'steps' => []];
    $ctx = new class ($w, $record) {
        /** @var array<string, mixed> */
        public array $record;

        /** @param array<string, mixed> $record */
        public function __construct(public KelidWorld $w, array $record)
        {
            $this->record = $record;
        }

        public function issue(ChallengeRequest $request): IssuedChallenge
        {
            $challenge = $this->w->kelid->challenge($request);
            $key = 'challenge:' . $challenge->id;
            $this->record['issued'][] = ['atMs' => $this->w->now, 'key' => $key, 'value' => $this->w->store->get($key), 'ttlSeconds' => $this->w->kelid->ttlSeconds, 'challenge' => $challenge->toArray()];

            return $challenge;
        }

        /** @param array<string, mixed> $context */
        public function verify(mixed $solution, array $context, string $note = ''): void
        {
            $before = count($this->w->events);
            $verdict = $this->w->kelid->verify($solution, new VerifyContext(
                $context['action'],
                $context['bindTo'] ?? null,
                Level::from($context['required'] ?? 'captcha'),
                $context['softContext'] ?? null,
            ));
            $events = array_map(static fn(KelidEvent $e): array => array_filter(
                ['event' => $e->event, 'type' => $e->type, 'outcome' => $e->outcome, 'finding' => $e->finding],
                static fn(mixed $v): bool => $v !== null,
            ), array_slice($this->w->events, $before));
            $p = $verdict->proof;
            $this->record['steps'][] = [
                'atMs' => $this->w->now, 'note' => $note, 'solution' => $solution, 'context' => $context,
                'expect' => [
                    'ok' => $verdict->ok,
                    'reason' => $verdict->reason?->value,
                    'proof' => $p === null ? null : [
                        'action' => $p->action, 'level' => $p->level->value, 'type' => $p->type?->value, 'bindTo' => $p->bindTo,
                        'verifiedAt' => $p->verifiedAt, 'accessible' => $p->accessible, 'input' => $p->input,
                    ],
                    'events' => $events,
                ],
            ];
        }
    };
    $body($ctx);
    $cases[] = $ctx->record;
};

$login = ['action' => 'login'];
$known = static fn(KelidWorld $w, IssuedChallenge $c, array $over = []): array => $w->solver->solve($c, $over);

foreach (PuzzleType::cases() as $type) {
    $scenario('fake ' . $type->value, [], [], static function (object $x) use ($type, $login, $known): void {
        $w = $x->w;
        $good = $x->issue(new ChallengeRequest('login', type: $type));
        $w->advance(5000);
        $x->verify($known($w, $good), $login, 'human');
        $bad = $x->issue(new ChallengeRequest('login', type: $type));
        $w->advance(5000);
        $solved = $known($w, $bad);
        $x->verify(['x' => 5, 'y' => 5, 'angle' => 0, 'scale' => 0.4, 'taps' => [['x' => 1, 'y' => 1]]] + $solved, $login, 'wrong');
        $x->verify($solved, $login, 'burned');
    });
}

$scenario('fake: binding, action, expiry, level, speed and proof of work', [], [], static function (object $x) use ($login, $known): void {
    $w = $x->w;
    $bound = $x->issue(new ChallengeRequest('login', bindTo: 'device-1', type: PuzzleType::Rotate));
    $w->advance(5000);
    $x->verify($known($w, $bound), ['action' => 'login', 'bindTo' => 'device-2'], 'other binding');
    $ok = $x->issue(new ChallengeRequest('login', bindTo: 'device-1', type: PuzzleType::Rotate));
    $w->advance(5000);
    $x->verify($known($w, $ok), ['action' => 'login', 'bindTo' => 'device-1'], 'right binding');
    $other = $x->issue(new ChallengeRequest('login', type: PuzzleType::Rotate));
    $w->advance(5000);
    $x->verify($known($w, $other), ['action' => 'signup'], 'other action');
    $late = $x->issue(new ChallengeRequest('login', type: PuzzleType::Icons));
    $w->advance(121_000);
    $x->verify($known($w, $late), $login, 'lapsed');
    $x->verify(['id' => str_repeat('a', 32), 'powNumber' => 0], $login, 'unknown');
    foreach ([100, 799, 800] as $wait) {
        $c = $x->issue(new ChallengeRequest('login', type: PuzzleType::Rotate));
        $w->advance($wait);
        $x->verify($known($w, $c), $login, 'after ' . $wait . ' ms');
    }
    $p = $x->issue(new ChallengeRequest('login', type: PuzzleType::Rotate));
    $w->advance(5000);
    $s = $known($w, $p);
    $x->verify(['powNumber' => $s['powNumber'] + 1] + $s, $login, 'wrong pow');
    $d = $x->issue(new ChallengeRequest('login', type: PuzzleType::Rotate, powDifficulty: 4000));
    $w->advance(5000);
    $x->verify($known($w, $d), $login, 'per-challenge difficulty');
    $light = $x->issue(new ChallengeRequest('a', level: Level::Pow));
    $w->advance(5000);
    $x->verify($known($w, $light), ['action' => 'a'], 'pow challenge, captcha required');
    $light2 = $x->issue(new ChallengeRequest('a', level: Level::Pow));
    $x->verify($known($w, $light2), ['action' => 'a', 'required' => 'pow'], 'pow challenge, pow required');
    $replay = $x->issue(new ChallengeRequest('login', type: PuzzleType::Rotate));
    $w->advance(5000);
    $rs = $known($w, $replay);
    $x->verify($rs, $login, 'first');
    $x->verify($rs, $login, 'same solution again');
});

$scenario('fake: trace replay and findings', [], [], static function (object $x) use ($login, $known): void {
    $w = $x->w;
    $first = $x->issue(new ChallengeRequest('login', type: PuzzleType::Slider));
    $w->advance(2000);
    $s1 = $known($w, $first);
    $x->verify($s1, $login, 'first drag');
    $second = $x->issue(new ChallengeRequest('login', type: PuzzleType::Slider));
    $w->advance(2000);
    $x->verify($known($w, $second, ['trace' => $s1['trace']]), $login, 'same drag again');
    $third = $x->issue(new ChallengeRequest('login', type: PuzzleType::Slider));
    $w->advance(2000);
    $shifted = array_map(static fn(array $s): array => ['t' => $s['t'] + 37, 'x' => $s['x'] + 11, 'y' => $s['y'] - 6], $s1['trace']);
    $x->verify($known($w, $third, ['trace' => $shifted]), $login, 'shifted drag');
    $k1 = $x->issue(new ChallengeRequest('login', type: PuzzleType::Scale));
    $ks = $known($w, $k1);
    $w->advance(2000);
    $x->verify($ks, $login, 'keyboard first');
    $k2 = $x->issue(new ChallengeRequest('login', type: PuzzleType::Scale));
    $w->advance(2000);
    $x->verify($known($w, $k2, ['trace' => $ks['trace']]), $login, 'keyboard again');
    $e = $x->issue(new ChallengeRequest('login', type: PuzzleType::Slider));
    $w->advance(2000);
    $x->verify($known($w, $e, ['trace' => []]), $login, 'empty trace');
    $f = $x->issue(new ChallengeRequest('login', type: PuzzleType::Slider));
    $w->advance(2000);
    $x->verify($known($w, $f, ['trace' => KnownPuzzles::traceBody(TraceFixtures::linearScript(20, 205))]), $login, 'scripted line');
});

$scenario('fake: tampered store records', [], [], static function (object $x) use ($login, $known): void {
    $w = $x->w;
    foreach (['answer', 'mac', 'pow'] as $what) {
        $c = $x->issue(new ChallengeRequest('login', type: PuzzleType::Rotate));
        $key = 'challenge:' . $c->id;
        $record = json_decode((string) $w->store->get($key), true, 32, JSON_THROW_ON_ERROR);
        match ($what) {
            'answer' => $record['puzzle']['shownAngle'] = 0,
            'mac' => $record['puzzleMac'] = str_repeat('0', 64),
            'pow' => $record['pow']['maxNumber'] = 1_000_000,
        };
        $tampered = json_encode($record, JSON_THROW_ON_ERROR);
        $w->store->set($key, $tampered, 120);
        // The fixture must carry the record as it is in the store now.
        $x->record['issued'][array_key_last($x->record['issued'])]['value'] = $tampered;
        $w->advance(5000);
        $x->verify($known($w, $c), $login, $what . ' changed');
    }
});

$pointerSeed = 200;
$pointer = static function (array $over = []) use (&$pointerSeed): array {
    ++$pointerSeed;
    $trace = TraceFixtures::humanDrag(8, 140, seed: $pointerSeed, durationMs: 700, fromY: 28, toY: 28);
    $last = $trace[count($trace) - 1];
    $answer = ['type' => 'checkbox', 'input' => 'pointer', 'click' => ['x' => $last->x, 'y' => $last->y], 'box' => ['width' => 300, 'height' => 56], 'elapsedMs' => 2500, 'trace' => KnownPuzzles::traceBody($trace)];
    foreach ($over as $k => $v) {
        if ($v === null) {
            unset($answer[$k]);
        } else {
            $answer[$k] = $v;
        }
    }

    return $answer;
};
$keyboard = static fn(): array => ['type' => 'checkbox', 'input' => 'keyboard', 'click' => ['x' => 150, 'y' => 28], 'box' => ['width' => 300, 'height' => 56], 'elapsedMs' => 2500];
$box = static fn(IssuedChallenge $c, array $answer): array => ['id' => $c->id, 'powNumber' => KnownPuzzles::powNumber($c)] + $answer;
$boxContext = ['action' => 'login', 'required' => 'checkbox'];

$scenario('checkbox', ['checkbox' => true], ['checkbox' => true], static function (object $x) use ($pointer, $keyboard, $box, $boxContext): void {
    $w = $x->w;
    $issue = static fn(?array $soft = null, ?string $bind = null): IssuedChallenge => $x->issue(new ChallengeRequest('login', bindTo: $bind, level: Level::Checkbox, softContext: $soft));
    $a = $issue();
    $w->advance(3000);
    $x->verify($box($a, $pointer()), $boxContext, 'pointer');
    foreach (['keyboard', 'touch'] as $input) {
        $c = $issue();
        $w->advance(3000);
        $x->verify($box($c, ['input' => $input] + $keyboard()), $boxContext, $input);
    }
    $fast = $issue();
    $w->advance(300);
    $x->verify($box($fast, $pointer(['elapsedMs' => 250])), $boxContext, 'too fast');
    $line = $issue();
    $w->advance(3000);
    $x->verify($box($line, $pointer(['trace' => array_map(static fn(int $i): array => ['t' => $i * 25, 'x' => 8.0 + 6.6 * $i, 'y' => 28.0], range(0, 20)), 'click' => ['x' => 140.0, 'y' => 28.0]])), $boxContext, 'straight line');
    $replayAnswer = $pointer();
    $r1 = $issue();
    $w->advance(3000);
    $x->verify($box($r1, $replayAnswer), $boxContext, 'first use');
    $r2 = $issue();
    $w->advance(3000);
    $x->verify($box($r2, $replayAnswer), $boxContext, 'replayed');
    $bad = $issue();
    $w->advance(3000);
    $good = $box($bad, $pointer());
    $x->verify(['powNumber' => $good['powNumber'] + 1] + $good, $boxContext, 'wrong pow');
    $out = $issue();
    $w->advance(3000);
    $x->verify($box($out, $pointer(['click' => ['x' => 400, 'y' => 20]])), $boxContext, 'click outside');
    $soft = $issue(['net-a', 'agent-a']);
    $w->advance(3000);
    $x->verify($box($soft, $pointer()), $boxContext + ['softContext' => ['net-b', 'agent-a']], 'network changed');
    $soft2 = $issue(['net-a', 'agent-a']);
    $w->advance(3000);
    $x->verify($box($soft2, $pointer()), $boxContext + ['softContext' => ['net-a', 'agent-a']], 'same context');
    $bound = $issue(null, 'dev:a');
    $w->advance(3000);
    $x->verify($box($bound, $pointer()), $boxContext + ['bindTo' => 'dev:b'], 'other binding');
    $level = $issue();
    $w->advance(3000);
    $x->verify($box($level, $pointer()), ['action' => 'login', 'required' => 'captcha'], 'captcha required');
});

$scenario('accessible', ['accessible' => true], ['accessible' => true], static function (object $x) use ($login): void {
    $w = $x->w;
    $expected = static function (IssuedChallenge $c) use ($w): string {
        $record = json_decode((string) $w->store->get('challenge:' . $c->id), true, 32, JSON_THROW_ON_ERROR);

        return $record['puzzle']['expected'];
    };
    $a = $x->issue(new ChallengeRequest('login', accessible: true));
    $x->verify(['id' => $a->id, 'powNumber' => KnownPuzzles::powNumber($a), 'text' => $expected($a), 'input' => 'keyboard'], $login, 'too fast');
    $b = $x->issue(new ChallengeRequest('login', accessible: true));
    $w->advance(2000);
    $x->verify(['id' => $b->id, 'powNumber' => KnownPuzzles::powNumber($b), 'text' => '  ' . strtoupper($expected($b)) . '  ', 'input' => 'keyboard'], $login, 'upper case and spaces');
    $c = $x->issue(new ChallengeRequest('login', accessible: true));
    $w->advance(2000);
    $x->verify(['id' => $c->id, 'powNumber' => KnownPuzzles::powNumber($c), 'text' => 'wrong', 'input' => 'keyboard'], $login, 'wrong text');
});

// The real drawing: every type once (a handful with --quick), answered from the store record.
$real = $quick ? [PuzzleType::Slider, PuzzleType::Rotate, PuzzleType::Icons] : PuzzleType::cases();
foreach ($real as $type) {
    $scenario('real ' . $type->value, ['puzzleSource' => null, 'trace' => false, 'minSolveMs' => 0], ['trace' => false, 'minSolveMs' => 0], static function (object $x) use ($type, $login): void {
        $w = $x->w;
        foreach ([false, true] as $wrong) {
            $c = $x->issue(new ChallengeRequest('login', type: $type));
            $record = json_decode((string) $w->store->get('challenge:' . $c->id), true, 32, JSON_THROW_ON_ERROR);
            $solution = AnswerSolutions::fromAnswer($record['puzzle']);
            if ($wrong) {
                foreach (['x' => 100, 'y' => 70, 'angle' => 90] as $k => $shift) {
                    if (isset($solution[$k])) {
                        $solution[$k] += $shift;
                    }
                }
                if (isset($solution['scale'])) {
                    $solution['scale'] = 0.3;
                }
                if (isset($solution['taps'])) {
                    $solution['taps'] = array_map(static fn(): array => ['x' => 1, 'y' => 1], $solution['taps']);
                }
            }
            $x->verify(['id' => $c->id, 'powNumber' => KnownPuzzles::powNumber($c)] + $solution, $login, $wrong ? 'wrong answer' : 'right answer');
        }
    });
}

file_put_contents($out, json_encode(['secret' => KelidWorld::SECRET, 'cases' => $cases], JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR) . "\n");
$steps = array_sum(array_map(static fn(array $c): int => count($c['steps']), $cases));
fwrite(STDERR, sprintf("wrote %s: %d cases, %d verifications\n", $out, count($cases), $steps));
