<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Puzzle;

/**
 * Outlines of the icon glyphs and of the slider pieces, rasterised into anti-aliased masks.
 *
 * Every contour is drawn in unit coordinates (about -1..1, y down) and placed by the caller's
 * centre, radius and angle. The order of the random draws of {@see pieceMask()} and the exact
 * arithmetic of the contours are part of the seeded behaviour (parity with the Node server).
 *
 * @phpstan-type Frame array{x0: int, y0: int, width: int, height: int}
 */
final class Shapes
{
    /**
     * Glyphs that look different when turned by 70 degrees or more (no near-symmetric shapes).
     * The order is the one of the reference list and is part of the seeded behaviour.
     */
    private const ORIENTED = [
        IconKind::Arrow, IconKind::Moon, IconKind::Heart, IconKind::Drop, IconKind::Bolt,
        IconKind::House, IconKind::Tree, IconKind::Fish, IconKind::Leaf, IconKind::Flag,
        IconKind::Boat, IconKind::Bell, IconKind::Key, IconKind::Mug, IconKind::Umbrella,
        IconKind::Chevron, IconKind::Cloud, IconKind::Crown, IconKind::Rocket, IconKind::Plane,
        IconKind::Anchor, IconKind::Camera, IconKind::Shield, IconKind::Trophy, IconKind::MusicNote,
        IconKind::Wrench, IconKind::Butterfly, IconKind::Lamp, IconKind::Magnet,
    ];

    /** Oriented glyphs whose mirror image differs from them (not left-right symmetric). */
    private const HANDED = [
        IconKind::Moon, IconKind::Fish, IconKind::Leaf, IconKind::Flag, IconKind::Boat,
        IconKind::Key, IconKind::Mug, IconKind::Chevron, IconKind::Bolt, IconKind::Umbrella,
        IconKind::MusicNote, IconKind::Wrench,
    ];

    private function __construct() {}

    /** @return list<IconKind> */
    public static function orientedKinds(): array
    {
        return self::ORIENTED;
    }

    /** @return list<IconKind> */
    public static function handedKinds(): array
    {
        return self::HANDED;
    }

    /**
     * Anti-aliased mask of one icon of "radius" `$radius` centred at (cx, cy), rotated by `$angle`.
     *
     * @param Frame $frame
     */
    public static function iconMask(
        IconKind $kind,
        float|int $cx,
        float|int $cy,
        float|int $radius,
        float|int $angle,
        array $frame,
        bool $mirror = false,
    ): Mask {
        if ($kind === IconKind::Ring) {
            $outer = Geometry::fillPolygons([Geometry::circlePoints($cx, $cy, $radius)], $frame);
            $hole = Geometry::fillPolygons([Geometry::circlePoints($cx, $cy, $radius * 0.5)], $frame);

            return $outer->subtract($hole);
        }
        if ($kind === IconKind::Moon) {
            $outer = Geometry::fillPolygons([Geometry::circlePoints($cx, $cy, $radius)], $frame);
            $dx = ($mirror ? -1 : 1) * Fdlibm::cos($angle) * $radius * 0.55;
            $dy = Fdlibm::sin($angle) * $radius * 0.55;
            $bite = Geometry::fillPolygons([Geometry::circlePoints($cx + $dx, $cy + $dy, $radius * 0.82)], $frame);

            return $outer->subtract($bite);
        }
        $placed = [];
        foreach (self::contours($kind) as $contour) {
            if ($mirror) {
                // Mirroring flips x before turning: the glyph's own left-right axis, whatever the angle.
                $contour = array_map(static fn(Point $p): Point => new Point(-$p->x, $p->y), $contour);
            }
            $placed[] = Geometry::place($contour, $cx, $cy, $angle, $radius);
        }

        return Geometry::fillPolygons($placed, $frame);
    }

    /**
     * Mask of a slider piece / gap with its centre at (cx, cy) and a body of about `$size` pixels.
     * `jigsaw` has random tabs and notches on its sides; the others are regular polygons, stars and
     * smooth blobs. Used for the true gap, the decoy gaps and the piece itself.
     *
     * @param Frame $frame
     */
    public static function pieceMask(
        PieceKind $kind,
        float|int $cx,
        float|int $cy,
        float|int $size,
        array $frame,
        Rng $rng,
    ): Mask {
        $half = $size / 2;
        if ($kind === PieceKind::Jigsaw) {
            $corner = $size * 0.18;
            // Rounded square: corners are quarter circles.
            $rounded = [];
            $centres = [
                [$cx + $half - $corner, $cy - $half + $corner, -M_PI / 2],
                [$cx + $half - $corner, $cy + $half - $corner, 0],
                [$cx - $half + $corner, $cy + $half - $corner, M_PI / 2],
                [$cx - $half + $corner, $cy - $half + $corner, M_PI],
            ];
            foreach ($centres as [$ox, $oy, $start]) {
                for ($step = 0; $step <= 5; ++$step) {
                    $a = $start + ($step / 5) * (M_PI / 2);
                    $rounded[] = new Point($ox + Fdlibm::cos($a) * $corner, $oy + Fdlibm::sin($a) * $corner);
                }
            }
            $mask = Geometry::fillPolygons([$rounded], $frame);
            $tab = $size * $rng->between(0.17, 0.22);
            $sides = [[1, 0], [0, -1], [-1, 0], [0, 1]];
            $outward = 0;
            foreach (array_slice($rng->shuffle($sides), 0, $rng->int(2, 3)) as [$dx, $dy]) {
                $bump = Geometry::fillPolygons(
                    [Geometry::circlePoints($cx + $dx * ($half + $tab * 0.2), $cy + $dy * ($half + $tab * 0.2), $tab)],
                    $frame,
                );
                if ($outward === 0 || $rng->chance(0.6)) {
                    $mask = $mask->union($bump);
                    ++$outward;
                } else {
                    $notch = Geometry::fillPolygons(
                        [Geometry::circlePoints($cx + $dx * ($half - $tab * 0.2), $cy + $dy * ($half - $tab * 0.2), $tab)],
                        $frame,
                    );
                    $mask = $mask->subtract($notch);
                }
            }

            return $mask;
        }
        if ($kind === PieceKind::Polygon) {
            $sides = $rng->int(5, 8);

            return Geometry::fillPolygons(
                [Geometry::place(self::regular($sides), $cx, $cy, $rng->between(0, M_PI), $half * 1.08)],
                $frame,
            );
        }
        if ($kind === PieceKind::Star) {
            return Geometry::fillPolygons(
                [
                    Geometry::place(
                        self::star($rng->int(5, 7), $rng->between(0.5, 0.62)),
                        $cx,
                        $cy,
                        $rng->between(-0.3, 0.3),
                        $half * 1.15,
                    ),
                ],
                $frame,
            );
        }
        $phase1 = $rng->between(0, M_PI * 2);
        $phase2 = $rng->between(0, M_PI * 2);
        $wobble1 = $rng->between(0.1, 0.18);
        $wobble2 = $rng->between(0.05, 0.1);
        $blob = [];
        for ($index = 0; $index < 48; ++$index) {
            $t = ($index / 48) * M_PI * 2;
            $r = $half * (1 + $wobble1 * Fdlibm::sin(3 * $t + $phase1) + $wobble2 * Fdlibm::sin(5 * $t + $phase2));
            $blob[] = new Point($cx + Fdlibm::cos($t) * $r, $cy + Fdlibm::sin($t) * $r);
        }

        return Geometry::fillPolygons([$blob], $frame);
    }

    /**
     * The contours of a glyph (not `ring` / `moon`, which are built from circles), each with
     * positive (clockwise on screen) area so overlapping parts never cancel out.
     *
     * @return list<list<Point>>
     */
    private static function contours(IconKind $kind): array
    {
        return array_map(self::clockwise(...), self::rawContours($kind));
    }

    /**
     * @return list<list<Point>>
     */
    private static function rawContours(IconKind $kind): array
    {
        $u = self::unit(...);
        $rect = self::rect(...);

        return match ($kind) {
            IconKind::Star => [self::star(5, 0.45)],
            IconKind::Heart => [self::heart()],
            IconKind::Triangle => [self::regular(3)],
            IconKind::Diamond => [$u([[0, -1], [0.72, 0], [0, 1], [-0.72, 0]])],
            IconKind::Cross => [$u([
                [-0.3, -1], [0.3, -1], [0.3, -0.3], [1, -0.3], [1, 0.3], [0.3, 0.3],
                [0.3, 1], [-0.3, 1], [-0.3, 0.3], [-1, 0.3], [-1, -0.3], [-0.3, -0.3],
            ])],
            IconKind::Hexagon => [self::regular(6, 0)],
            IconKind::Arrow => [$u([[0, -1], [0.9, 0], [0.4, 0], [0.4, 1], [-0.4, 1], [-0.4, 0], [-0.9, 0]])],
            IconKind::Drop => [self::drop()],
            IconKind::Bolt => [$u([[0.2, -1], [-0.55, 0.1], [-0.05, 0.1], [-0.25, 1], [0.6, -0.15], [0.05, -0.15]])],
            IconKind::House => [$u([
                [-0.9, -0.05], [0, -0.95], [0.9, -0.05], [0.65, -0.05], [0.65, 0.9], [-0.65, 0.9], [-0.65, -0.05],
            ])],
            IconKind::Tree => [
                $u([[0, -1], [0.55, -0.35], [-0.55, -0.35]]),
                $u([[0, -0.65], [0.7, 0.15], [-0.7, 0.15]]),
                $u([[0, -0.25], [0.85, 0.65], [-0.85, 0.65]]),
                $rect(-0.12, 0.6, 0.12, 1),
            ],
            IconKind::Fish => [
                self::ellipse(-0.15, 0, 0.8, 0.5),
                $u([[0.5, 0], [1, -0.55], [1, 0.55]]),
            ],
            IconKind::Leaf => [self::leafOutline(), $rect(-0.06, 0.8, 0.06, 1.2)],
            IconKind::Flag => [
                $rect(-0.75, -1, -0.58, 1),
                $u([[-0.58, -1], [0.85, -0.5], [-0.58, 0]]),
            ],
            IconKind::Boat => [
                $u([[-0.95, 0.2], [0.95, 0.2], [0.6, 0.85], [-0.6, 0.85]]),
                $u([[0.05, -1], [0.8, 0.12], [0.05, 0.12]]),
                $u([[-0.05, -0.65], [-0.05, 0.12], [-0.75, 0.12]]),
            ],
            IconKind::Cloud => [
                Geometry::circlePoints(-0.45, 0.15, 0.4, 20),
                Geometry::circlePoints(0.05, -0.2, 0.55, 24),
                Geometry::circlePoints(0.55, 0.15, 0.4, 20),
                $rect(-0.45, 0.15, 0.55, 0.55),
            ],
            IconKind::Bell => [
                $u([
                    [0, -1], [0.35, -0.8], [0.5, -0.3], [0.55, 0.3], [0.95, 0.65],
                    [-0.95, 0.65], [-0.55, 0.3], [-0.5, -0.3], [-0.35, -0.8],
                ]),
                Geometry::circlePoints(0, 0.8, 0.2, 14),
            ],
            IconKind::Key => [
                Geometry::circlePoints(0, -0.6, 0.4, 24),
                $rect(-0.1, -0.3, 0.1, 1),
                $rect(0.1, 0.5, 0.42, 0.66),
                $rect(0.1, 0.78, 0.34, 0.94),
            ],
            IconKind::Mug => [
                $rect(-0.75, -0.65, 0.45, 0.85),
                $u([[0.45, -0.35], [0.95, -0.35], [0.95, 0.45], [0.45, 0.45], [0.45, 0.2], [0.72, 0.2], [0.72, -0.1], [0.45, -0.1]]),
            ],
            IconKind::Umbrella => [
                self::umbrellaCanopy(),
                $rect(-0.05, 0.1, 0.05, 0.9),
                $rect(-0.32, 0.8, 0.05, 0.92),
            ],
            IconKind::Sun => [Geometry::circlePoints(0, 0, 0.5, 28), ...self::rays()],
            IconKind::Flower => self::flower(),
            IconKind::Hourglass => [$u([[-0.7, -1], [0.7, -1], [0.05, 0], [0.7, 1], [-0.7, 1], [-0.05, 0]])],
            IconKind::Pentagon => [self::regular(5)],
            IconKind::Octagon => [self::regular(8, M_PI / 8)],
            IconKind::Chevron => [$u([[-0.9, -0.7], [-0.4, -0.7], [0.9, 0], [-0.4, 0.7], [-0.9, 0.7], [0.4, 0]])],
            IconKind::Crown => [
                $u([[-0.9, 0.65], [-0.95, -0.45], [-0.42, 0.05], [0, -0.75], [0.42, 0.05], [0.95, -0.45], [0.9, 0.65]]),
                $rect(-0.9, 0.65, 0.9, 0.88),
            ],
            IconKind::Rocket => [$u([
                [0, -1], [0.42, -0.35], [0.42, 0.52], [0.82, 0.85], [0.35, 0.75], [0.18, 1],
                [-0.18, 1], [-0.35, 0.75], [-0.82, 0.85], [-0.42, 0.52], [-0.42, -0.35],
            ])],
            IconKind::Plane => [$u([
                [0, -1], [0.18, -0.65], [0.18, -0.15], [1, 0.2], [1, 0.42], [0.18, 0.25],
                [0.16, 0.7], [0.48, 0.88], [0.48, 1], [0, 0.88], [-0.48, 1], [-0.48, 0.88],
                [-0.16, 0.7], [-0.18, 0.25], [-1, 0.42], [-1, 0.2], [-0.18, -0.15], [-0.18, -0.65],
            ])],
            IconKind::Anchor => [
                Geometry::circlePoints(0, -0.76, 0.22, 16),
                $rect(-0.1, -0.6, 0.1, 0.88),
                $rect(-0.52, -0.36, 0.52, -0.18),
                $u([
                    [-0.82, 0.22], [-0.58, 0.22], [-0.45, 0.58], [0, 0.72], [0.45, 0.58],
                    [0.58, 0.22], [0.82, 0.22], [0.64, 0.78], [0, 0.98], [-0.64, 0.78],
                ]),
            ],
            IconKind::Camera => [
                $rect(-0.92, -0.42, 0.92, 0.74),
                $u([[-0.44, -0.42], [-0.28, -0.78], [0.28, -0.78], [0.44, -0.42]]),
            ],
            IconKind::Shield => [$u([
                [0, -0.96], [0.84, -0.62], [0.78, 0.12], [0.44, 0.66],
                [0, 0.98], [-0.44, 0.66], [-0.78, 0.12], [-0.84, -0.62],
            ])],
            IconKind::Trophy => [
                $u([[-0.64, -0.9], [0.64, -0.9], [0.52, -0.05], [0.18, 0.28], [-0.18, 0.28], [-0.52, -0.05]]),
                $rect(-0.14, 0.22, 0.14, 0.72),
                $rect(-0.52, 0.68, 0.52, 0.94),
                $u([[-0.94, -0.72], [-0.56, -0.72], [-0.52, -0.18], [-0.86, -0.24]]),
                $u([[0.56, -0.72], [0.94, -0.72], [0.86, -0.24], [0.52, -0.18]]),
            ],
            IconKind::MusicNote => [
                Geometry::circlePoints(-0.34, 0.62, 0.32, 18),
                $rect(-0.12, -0.88, 0.12, 0.64),
                $u([[0.08, -0.88], [0.76, -0.58], [0.76, -0.22], [0.08, -0.52]]),
            ],
            IconKind::Wrench => [
                $u([[-0.18, -0.2], [0.18, -0.2], [0.22, 0.94], [-0.22, 0.94]]),
                $u([
                    [-0.58, -0.92], [-0.24, -0.92], [-0.24, -0.48], [0.24, -0.48], [0.24, -0.92],
                    [0.58, -0.92], [0.66, -0.34], [0.28, -0.06], [-0.28, -0.06], [-0.66, -0.34],
                ]),
            ],
            IconKind::Butterfly => [
                $rect(-0.1, -0.68, 0.1, 0.74),
                $u([[-0.08, -0.14], [-0.94, -0.82], [-0.96, -0.06], [-0.24, 0.14]]),
                $u([[0.08, -0.14], [0.94, -0.82], [0.96, -0.06], [0.24, 0.14]]),
                $u([[-0.08, 0.08], [-0.78, 0.2], [-0.62, 0.86], [-0.08, 0.5]]),
                $u([[0.08, 0.08], [0.78, 0.2], [0.62, 0.86], [0.08, 0.5]]),
            ],
            IconKind::Lamp => [
                $u([[-0.56, -0.88], [0.56, -0.88], [0.86, 0.02], [-0.86, 0.02]]),
                $rect(-0.12, -0.02, 0.12, 0.72),
                $rect(-0.5, 0.68, 0.5, 0.94),
            ],
            IconKind::Magnet => [$u([
                [-0.78, -0.88], [-0.34, -0.88], [-0.34, 0.24], [0, 0.48], [0.34, 0.24], [0.34, -0.88],
                [0.78, -0.88], [0.78, 0.34], [0.44, 0.84], [0, 0.96], [-0.44, 0.84], [-0.78, 0.34],
            ])],
            // Drawn from circles by iconMask(), never through contours().
            IconKind::Ring, IconKind::Moon => [],
        };
    }

    /**
     * @param list<array{float|int, float|int}> $points
     *
     * @return list<Point>
     */
    private static function unit(array $points): array
    {
        return array_map(static fn(array $p): Point => new Point($p[0], $p[1]), $points);
    }

    /** @return list<Point> */
    private static function rect(float|int $x0, float|int $y0, float|int $x1, float|int $y1): array
    {
        return self::unit([[$x0, $y0], [$x1, $y0], [$x1, $y1], [$x0, $y1]]);
    }

    /** @return list<Point> */
    private static function regular(int $sides, float $rotation = -M_PI / 2): array
    {
        $points = [];
        for ($index = 0; $index < $sides; ++$index) {
            $angle = $rotation + ($index / $sides) * M_PI * 2;
            $points[] = new Point(Fdlibm::cos($angle), Fdlibm::sin($angle));
        }

        return $points;
    }

    /** @return list<Point> */
    private static function star(int $points, float|int $inner): array
    {
        $out = [];
        for ($index = 0, $total = $points * 2; $index < $total; ++$index) {
            $angle = -M_PI / 2 + ($index / ($points * 2)) * M_PI * 2;
            $radius = $index % 2 === 0 ? 1 : $inner;
            $out[] = new Point(Fdlibm::cos($angle) * $radius, Fdlibm::sin($angle) * $radius);
        }

        return $out;
    }

    /** @return list<Point> */
    private static function heart(): array
    {
        $points = [];
        for ($index = 0; $index < 48; ++$index) {
            $t = ($index / 48) * M_PI * 2;
            $points[] = new Point(
                (16 * Fdlibm::sin($t) ** 3) / 16,
                -(13 * Fdlibm::cos($t) - 5 * Fdlibm::cos(2 * $t) - 2 * Fdlibm::cos(3 * $t) - Fdlibm::cos(4 * $t)) / 16 + 0.1,
            );
        }

        return $points;
    }

    /** @return list<Point> */
    private static function drop(): array
    {
        $body = Geometry::circlePoints(0, 0.3, 0.7, 28);

        // The tip joins the circle tangentially: start the loop at the circle point after the tip.
        return [
            new Point(0, -1),
            ...array_values(array_filter($body, static fn(Point $p): bool => $p->y > -0.1 || abs($p->x) > 0.55)),
        ];
    }

    /** @return list<Point> */
    private static function ellipse(float|int $cx, float|int $cy, float|int $rx, float|int $ry): array
    {
        $points = [];
        for ($index = 0; $index < 32; ++$index) {
            $t = ($index / 32) * M_PI * 2;
            $points[] = new Point($cx + Fdlibm::cos($t) * $rx, $cy + Fdlibm::sin($t) * $ry);
        }

        return $points;
    }

    /** @return list<list<Point>> */
    private static function rays(): array
    {
        $rays = [];
        for ($index = 0; $index < 8; ++$index) {
            $a = ($index / 8) * M_PI * 2;
            $at = static fn(float|int $radius, float|int $offset): Point => new Point(
                Fdlibm::cos($a) * $radius - Fdlibm::sin($a) * $offset,
                Fdlibm::sin($a) * $radius + Fdlibm::cos($a) * $offset,
            );
            $rays[] = [$at(0.6, -0.14), $at(1, 0), $at(0.6, 0.14)];
        }

        return $rays;
    }

    /** @return list<list<Point>> */
    private static function flower(): array
    {
        $petals = [];
        for ($index = 0; $index < 5; ++$index) {
            $a = -M_PI / 2 + ($index / 5) * M_PI * 2;
            $petals[] = Geometry::circlePoints(Fdlibm::cos($a) * 0.58, Fdlibm::sin($a) * 0.58, 0.42, 16);
        }
        $petals[] = Geometry::circlePoints(0, 0, 0.3, 16);

        return $petals;
    }

    /** @return list<Point> */
    private static function leafOutline(): array
    {
        $points = [];
        for ($index = 0; $index < 24; ++$index) {
            $t = ($index / 24) * M_PI * 2;
            $side = Fdlibm::sin($t) >= 0 ? 0.62 : 0.3;
            $points[] = new Point(Fdlibm::sin($t) * $side, -Fdlibm::cos($t) * 0.9);
        }

        return $points;
    }

    /** @return list<Point> */
    private static function umbrellaCanopy(): array
    {
        $points = [];
        for ($index = 0; $index < 21; ++$index) {
            $t = M_PI + ($index / 20) * M_PI;
            $points[] = new Point(Fdlibm::cos($t) * 0.95, Fdlibm::sin($t) * 0.95 + 0.1);
        }

        return $points;
    }

    /**
     * Contour with positive (clockwise on screen) area.
     *
     * @param list<Point> $contour
     *
     * @return list<Point>
     */
    private static function clockwise(array $contour): array
    {
        $area = 0;
        $count = count($contour);
        foreach ($contour as $index => $p) {
            $q = $contour[($index + 1) % $count];
            $area += $p->x * $q->y - $q->x * $p->y;
        }

        return $area < 0 ? array_reverse($contour) : $contour;
    }
}
