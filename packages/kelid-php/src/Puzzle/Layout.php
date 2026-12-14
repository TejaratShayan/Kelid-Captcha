<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Puzzle;

use RuntimeException;
use TejaratShayan\Kelid\Motion\JsHypot;

/**
 * Random layout of shapes inside a picture.
 */
final class Layout
{
    private function __construct() {}

    /**
     * Random centres inside `$area` at least `$gap` apart. The gap shrinks slightly after many
     * failed attempts so a crowded picture still lays out; throws only when there really is no room.
     *
     * @param array{left: float|int, top: float|int, right: float|int, bottom: float|int} $area
     *
     * @return list<Point>
     */
    public static function scatter(Rng $rng, int $count, array $area, float|int $gap): array
    {
        for ($relax = 0; $relax < 4; ++$relax) {
            $minimum = $gap * (1 - $relax * 0.06);
            /** @var list<Point> $spots */
            $spots = [];
            for ($attempt = 0; $attempt < 400 && count($spots) < $count; ++$attempt) {
                $candidate = new Point(
                    $rng->between($area['left'], $area['right']),
                    $rng->between($area['top'], $area['bottom']),
                );
                $free = true;
                foreach ($spots as $other) {
                    if (!(JsHypot::of($other->x - $candidate->x, $other->y - $candidate->y) >= $minimum)) {
                        $free = false;
                        break;
                    }
                }
                if ($free) {
                    $spots[] = $candidate;
                }
            }
            if (count($spots) === $count) {
                return $spots;
            }
        }

        throw new RuntimeException('no room for the shapes');
    }

}
