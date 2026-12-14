<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Puzzle\Types;

use RuntimeException;
use TejaratShayan\Kelid\Challenge\PuzzleType;
use TejaratShayan\Kelid\Motion\JsHypot;
use TejaratShayan\Kelid\Puzzle\Draw;
use TejaratShayan\Kelid\Puzzle\GeneratedPuzzle;
use TejaratShayan\Kelid\Puzzle\Glyph;
use TejaratShayan\Kelid\Puzzle\Icon;
use TejaratShayan\Kelid\Puzzle\IconKind;
use TejaratShayan\Kelid\Puzzle\Layout;
use TejaratShayan\Kelid\Puzzle\Num;
use TejaratShayan\Kelid\Puzzle\Png;
use TejaratShayan\Kelid\Puzzle\Point;
use TejaratShayan\Kelid\Puzzle\Raster;
use TejaratShayan\Kelid\Puzzle\Rng;
use TejaratShayan\Kelid\Puzzle\Scene;
use TejaratShayan\Kelid\Puzzle\Shapes;
use TejaratShayan\Kelid\Puzzle\Style;

/**
 * Pair: nine shapes, two of which are identical (same glyph, same way up, same handedness; the
 * colours are random and never match). Two look-alikes share the twins' glyph but are turned by
 * at least 120 degrees or mirrored (clearly different to a person, still a trap for a matcher that
 * ignores pose), so the user has to compare shape and direction, never colour.
 * The remaining shapes are different glyphs in random poses. The answer is the two twin centres,
 * in either order.
 *
 * @phpstan-type Item array{kind: IconKind, angle: float|int, mirror: bool, radius: float|int}
 */
final class Pair
{
    public const WIDTH = 360;
    public const HEIGHT = 240;
    /** Accepted distance between a tap and a twin's centre (the glyphs have a radius of 15-19). */
    public const TOLERANCE = 18;
    /** Shapes in the picture: blind odds are 1 in C(9, 2) = 36. */
    public const OBJECTS = 9;

    private function __construct() {}

    public static function generate(Rng $rng): GeneratedPuzzle
    {
        // The smallest turn (radians) between the look-alikes' and the twins' orientation.
        $minTurn = (120 * M_PI) / 180;
        $image = new Raster(self::WIDTH, self::HEIGHT);
        Scene::paintBackground($image, $rng);

        $kind = $rng->pick(Style::allowedGlyphs($rng->style, Shapes::orientedKinds()));
        $handed = in_array($kind, Shapes::handedKinds(), true);
        $angle = $rng->between(-0.5, 0.5) + $rng->pick([0, M_PI / 2, M_PI, -M_PI / 2]);
        $mirror = $handed && $rng->chance(0.5);
        $base = $rng->between(15.5, 18);
        /** @var list<Item> $items */
        $items = [
            ['kind' => $kind, 'angle' => $angle, 'mirror' => $mirror, 'radius' => $base + $rng->between(-1.2, 1.2)],
            ['kind' => $kind, 'angle' => $angle, 'mirror' => $mirror, 'radius' => $base + $rng->between(-1.2, 1.2)],
        ];
        // Look-alikes: the same glyph turned away from the twins' pose (and mirrored when it is handed).
        $turns = $rng->shuffle([1, -1]);
        foreach ($turns as $sign) {
            $extra = $rng->between($minTurn, M_PI);
            $items[] = [
                'kind' => $kind,
                'angle' => $angle + $sign * $extra,
                'mirror' => $handed && $rng->chance(0.5) ? !$mirror : $mirror,
                'radius' => $base + $rng->between(-1.5, 1.5),
            ];
        }
        $others = array_slice(
            $rng->shuffle(array_values(array_filter(
                Style::allowedGlyphs($rng->style, IconKind::cases()),
                static fn(IconKind $candidate): bool => $candidate !== $kind,
            ))),
            0,
            max(0, self::OBJECTS - count($items)),
        );
        foreach ($others as $other) {
            $items[] = [
                'kind' => $other,
                'angle' => $rng->between(-M_PI, M_PI),
                'mirror' => in_array($other, Shapes::handedKinds(), true) && $rng->chance(0.5),
                'radius' => $base + $rng->between(-1.5, 1.5),
            ];
        }

        // Twins must be far apart and every spot spaced; shuffle the items over the spots.
        $spots = [];
        $twins = null;
        for ($layout = 0; $layout < 20 && $twins === null; ++$layout) {
            $spots = Layout::scatter(
                $rng,
                self::OBJECTS,
                ['left' => 26, 'top' => 26, 'right' => self::WIDTH - 26, 'bottom' => self::HEIGHT - 26],
                54,
            );
            // Any two spots far enough apart may hold the twins (picked at random, then moved to the
            // first two places): checking only spots 0 and 1 failed whole layouts for no reason.
            $far = [];
            $total = count($spots);
            for ($a = 0; $a < $total; ++$a) {
                for ($b = $a + 1; $b < $total; ++$b) {
                    $p = $spots[$a];
                    $q = $spots[$b];
                    // Measured on the rounded points the answer stores, so the stored twins are > 90 apart.
                    $dx = Num::round($p->x) - Num::round($q->x);
                    $dy = Num::round($p->y) - Num::round($q->y);
                    if (JsHypot::of($dx, $dy) > 90) {
                        $far[] = [$a, $b];
                    }
                }
            }
            if ($far === []) {
                continue;
            }
            [$a, $b] = $far[$rng->int(0, count($far) - 1)];
            $rest = [];
            foreach ($spots as $index => $spot) {
                if ($index !== $a && $index !== $b) {
                    $rest[] = $spot;
                }
            }
            $spots = [$spots[$a], $spots[$b], ...$rest];
            $twins = [$spots[0], $spots[1]];
        }
        if ($twins === null) {
            throw new RuntimeException('pair twins could not be placed');
        }

        $hue = $rng->between(0, 360);
        for ($index = 0; $index < 4; ++$index) {
            Draw::line(
                $image,
                new Point($rng->between(0, self::WIDTH), $rng->between(0, self::HEIGHT)),
                new Point($rng->between(0, self::WIDTH), $rng->between(0, self::HEIGHT)),
                $rng->between(1.5, 3),
                Glyph::iconColor($rng, $hue + 140),
                0.45,
            );
        }
        // Draw the decoys first, the twins last (a twin is never hidden under another shape).
        foreach (array_reverse(array_keys($items)) as $index) {
            $item = $items[$index];
            $spot = $spots[$index];
            Glyph::drawIcon(
                $image,
                new Icon($item['kind'], Glyph::iconColor($rng, $rng->between(0, 360))),
                $spot->x,
                $spot->y,
                $item['radius'],
                $item['angle'],
                $item['mirror'],
                $rng->style,
            );
        }
        Png::snapToPalette($image, true, $rng->style->ditherPhase);
        [$first, $second] = $twins;

        return new GeneratedPuzzle(
            type: PuzzleType::Pair,
            image: Png::encodeIndexed($image),
            width: self::WIDTH,
            height: self::HEIGHT,
            answer: [
                'kind' => 'pair',
                'targets' => [
                    ['x' => Num::round($first->x), 'y' => Num::round($first->y)],
                    ['x' => Num::round($second->x), 'y' => Num::round($second->y)],
                ],
                'tolerance' => self::TOLERANCE,
            ],
            count: 2,
        );
    }
}
