<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Puzzle\Families;

use TejaratShayan\Kelid\Puzzle\Color;
use TejaratShayan\Kelid\Puzzle\Draw;
use TejaratShayan\Kelid\Puzzle\Fdlibm;
use TejaratShayan\Kelid\Puzzle\Num;
use TejaratShayan\Kelid\Puzzle\Point;
use TejaratShayan\Kelid\Puzzle\Raster;
use TejaratShayan\Kelid\Puzzle\Rng;

/**
 * The abstract and pattern based background families (discs, mosaics, tilework, textiles).
 *
 * @phpstan-type Rgb array{int|float, int|float, int|float}
 *
 * @internal
 */
final class GraphicScenes
{
    private function __construct() {}

    /**
     * Large soft discs over a gradient.
     *
     * @param list<Rgb> $palette
     */
    public static function blobs(Raster $raster, Rng $rng, array $palette): void
    {
        $raster->linearGradient($rng->pick($palette), $rng->pick($palette), $rng->between(0, M_PI * 2));
        $count = $rng->int(10, 16);
        for ($index = 0; $index < $count; ++$index) {
            $radius = $rng->between($raster->height * 0.12, $raster->height * 0.5);
            Draw::disc(
                $raster,
                $rng->between(0, $raster->width),
                $rng->between(0, $raster->height),
                $radius,
                $rng->pick($palette),
                $rng->between(0.25, 0.7),
            );
        }
    }

    /**
     * Voronoi mosaic: every pixel takes the colour of its nearest seed, shaded by distance.
     *
     * @param list<Rgb> $palette
     */
    public static function mosaic(Raster $raster, Rng $rng, array $palette): void
    {
        $seedCount = $rng->int(22, 36);
        $seedX = [];
        $seedY = [];
        $seedColor = [];
        for ($index = 0; $index < $seedCount; ++$index) {
            $seedX[] = $rng->between(0, $raster->width);
            $seedY[] = $rng->between(0, $raster->height);
            $seedColor[] = $rng->pick($palette);
        }
        // The nearest seed is searched per 2x2 block (the grain and dithering hide the coarser edges).
        $stride = 2;
        $width = $raster->width;
        $height = $raster->height;
        for ($y = 0; $y < $height; $y += $stride) {
            for ($x = 0; $x < $width; $x += $stride) {
                $best = 0;
                $bestDistance = INF;
                for ($index = 0; $index < $seedCount; ++$index) {
                    $dx = $seedX[$index] - $x;
                    $dy = $seedY[$index] - $y;
                    $distance = $dx * $dx + $dy * $dy;
                    if ($distance < $bestDistance) {
                        $bestDistance = $distance;
                        $best = $index;
                    }
                }
                $color = $seedColor[$best];
                $shade = 1 - min(0.28, sqrt($bestDistance) / 260);
                $r = Num::byte($color[0] * $shade);
                $g = Num::byte($color[1] * $shade);
                $b = Num::byte($color[2] * $shade);
                for ($dy = 0; $dy < $stride && $y + $dy < $height; ++$dy) {
                    for ($dx = 0; $dx < $stride && $x + $dx < $width; ++$dx) {
                        $at = (($y + $dy) * $width + $x + $dx) * 4;
                        $raster->data[$at] = $r;
                        $raster->data[$at + 1] = $g;
                        $raster->data[$at + 2] = $b;
                        $raster->data[$at + 3] = 255;
                    }
                }
            }
        }
    }

    /**
     * Sinusoidal colour bands.
     *
     * @param list<Rgb> $palette
     */
    public static function waves(Raster $raster, Rng $rng, array $palette): void
    {
        $raster->linearGradient($rng->pick($palette), $rng->pick($palette), M_PI / 2);
        $bands = $rng->int(5, 8);
        for ($band = 0; $band < $bands; ++$band) {
            $base = ($band / $bands) * $raster->height + $rng->between(-10, 10);
            $amplitude = $rng->between(6, 22);
            $frequency = $rng->between(0.015, 0.05);
            $phase = $rng->between(0, M_PI * 2);
            $points = [];
            for ($x = 0; $x <= $raster->width; $x += 8) {
                $points[] = new Point($x, $base + $amplitude * Fdlibm::sin($x * $frequency + $phase));
            }
            $points[] = new Point($raster->width, $raster->height);
            $points[] = new Point(0, $raster->height);
            Draw::polygons($raster, [$points], $rng->pick($palette), $rng->between(0.4, 0.8));
        }
    }

    /**
     * Abstract geometric mosaic: a grid of cells with halves, quarter discs, diamonds and dots.
     *
     * @param list<Rgb> $palette
     */
    public static function geometric(Raster $raster, Rng $rng, array $palette): void
    {
        $cell = $rng->pick([30, 36, 40, 45]);
        $background = $rng->pick($palette);
        $raster->fill($background);
        for ($cy = 0; $cy * $cell < $raster->height; ++$cy) {
            for ($cx = 0; $cx * $cell < $raster->width; ++$cx) {
                $x = $cx * $cell;
                $y = $cy * $cell;
                $a = $rng->pick($palette);
                $b = $rng->pick($palette);
                $flip = $rng->int(0, 3);
                $kind = $rng->int(0, 5);
                $corner = [
                    new Point($x, $y),
                    new Point($x + $cell, $y),
                    new Point($x + $cell, $y + $cell),
                    new Point($x, $y + $cell),
                ];
                if ($kind === 0) {
                    Draw::polygons($raster, [[$corner[0], $corner[1], $corner[2]]], $a);
                    Draw::polygons($raster, [[$corner[0], $corner[2], $corner[3]]], $b);
                } elseif ($kind === 1) {
                    $mid = $corner[$flip];
                    $arc = [$mid];
                    for ($step = 0; $step <= 10; ++$step) {
                        $angle = ($flip * M_PI) / 2 + ($step / 10) * (M_PI / 2);
                        $arc[] = new Point($mid->x + Fdlibm::cos($angle) * $cell, $mid->y + Fdlibm::sin($angle) * $cell);
                    }
                    Draw::polygons($raster, [$arc], $a);
                } elseif ($kind === 2) {
                    Draw::polygons($raster, [Shared::poly([
                        [$x + $cell / 2, $y],
                        [$x + $cell, $y + $cell / 2],
                        [$x + $cell / 2, $y + $cell],
                        [$x, $y + $cell / 2],
                    ])], $a);
                } elseif ($kind === 3) {
                    Draw::disc($raster, $x + $cell / 2, $y + $cell / 2, $cell * 0.38, $a);
                    Draw::disc($raster, $x + $cell / 2, $y + $cell / 2, $cell * 0.18, $b);
                } elseif ($kind === 4) {
                    Draw::rect($raster, $x, $y, $cell, $cell / 2, $a);
                }
            }
        }
    }

    /**
     * Out-of-focus lights: translucent discs of many sizes over a dark gradient.
     *
     * @param list<Rgb> $palette
     */
    public static function bokeh(Raster $raster, Rng $rng, array $palette): void
    {
        $width = $raster->width;
        $height = $raster->height;
        $raster->linearGradient(
            Color::darker($rng->pick($palette), 0.62),
            Color::darker($rng->pick($palette), 0.35),
            $rng->between(0, M_PI * 2),
        );
        // The light count is re-drawn on every pass, as in the reference.
        for ($index = 0; $index < $rng->int(28, 42); ++$index) {
            $radius = $rng->between(7, 34);
            $color = Color::lighter($rng->pick($palette), $rng->between(0.1, 0.5));
            $x = $rng->between(0, $width);
            $y = $rng->between(0, $height);
            Draw::disc($raster, $x, $y, $radius, $color, $rng->between(0.14, 0.38));
            // A brighter rim: the same disc again, slightly smaller, then the core left dimmer.
            if ($radius > 14) {
                Draw::disc($raster, $x, $y, $radius * 0.82, Color::darker($color, 0.25), 0.16);
            }
        }
    }

    /**
     * Smooth gradient with layered organic blobs and light contour rings.
     *
     * @param list<Rgb> $palette
     */
    public static function organic(Raster $raster, Rng $rng, array $palette): void
    {
        $width = $raster->width;
        $height = $raster->height;
        $raster->linearGradient($rng->pick($palette), $rng->pick($palette), $rng->between(0, M_PI * 2));
        for ($index = 0; $index < $rng->int(6, 10); ++$index) {
            $cx = $rng->between(0, $width);
            $cy = $rng->between(0, $height);
            $radius = $rng->between($height * 0.2, $height * 0.55);
            $color = $rng->pick($palette);
            $shape = Shared::wobble($rng, $cx, $cy, $radius);
            Draw::polygons($raster, [$shape], $color, $rng->between(0.45, 0.85));
            foreach ([0.78, 0.56] as $scale) {
                Draw::polygons(
                    $raster,
                    [array_map(
                        static fn(Point $p): Point => new Point($cx + ($p->x - $cx) * $scale, $cy + ($p->y - $cy) * $scale),
                        $shape,
                    )],
                    Color::lighter($color, 0.3 * (1 - $scale) * 3),
                    0.28,
                );
            }
        }
    }

    /**
     * Woven or printed fabric: stripes, plaid, polka dots, zigzag or argyle.
     *
     * @param list<Rgb> $palette
     */
    public static function textile(Raster $raster, Rng $rng, array $palette): void
    {
        $width = $raster->width;
        $height = $raster->height;
        $base = $rng->pick($palette);
        $raster->fill($base);
        // Contrasting inks on the cloth, so the pattern reads even when the palette is narrow.
        $a = Color::lighter($rng->pick($palette), 0.45);
        $b = Color::darker($rng->pick($palette), 0.45);
        $c = $rng->chance(0.5) ? Color::WHITE : Color::darker($base, 0.6);
        $variant = $rng->int(0, 4);
        if ($variant === 0) {
            $stripe = $rng->int(10, 18);
            $slant = $rng->between(0.4, 1.4);
            for ($x = -$height * $slant; $x < $width; $x += $stripe * 2) {
                Draw::polygons($raster, [Shared::poly([
                    [$x, 0],
                    [$x + $stripe, 0],
                    [$x + $stripe + $height * $slant, $height],
                    [$x + $height * $slant, $height],
                ])], $a, 0.85);
            }
        } elseif ($variant === 1) {
            $step = $rng->int(26, 40);
            for ($x = $rng->int(0, $step); $x < $width; $x += $step) {
                Draw::rect($raster, $x, 0, $step * 0.35, $height, $a, 0.5);
            }
            for ($y = $rng->int(0, $step); $y < $height; $y += $step) {
                Draw::rect($raster, 0, $y, $width, $step * 0.35, $b, 0.5);
            }
            for ($x = 0; $x < $width; $x += $step) {
                Draw::rect($raster, $x, 0, 2, $height, $c, 0.7);
            }
            for ($y = 0; $y < $height; $y += $step) {
                Draw::rect($raster, 0, $y, $width, 2, $c, 0.7);
            }
        } elseif ($variant === 2) {
            $step = $rng->int(22, 32);
            for ($row = 0; $row * $step * 0.5 < $height + $step; ++$row) {
                for ($x = ($row % 2) * ($step / 2); $x < $width + $step; $x += $step) {
                    Draw::disc($raster, $x, $row * $step * 0.5, $step * 0.27, $row % 4 < 2 ? $a : $b);
                }
            }
        } elseif ($variant === 3) {
            $amp = $rng->int(10, 16);
            $period = $rng->int(22, 34);
            for ($y = 0; $y < $height + $amp; $y += $amp * 2) {
                $line = [];
                for ($x = -$period; $x < $width + $period; $x += $period / 2) {
                    $line[] = new Point($x, $y + (Num::round(($x + $period) / ($period / 2)) % 2 === 0 ? 0 : $amp));
                }
                for ($index = 0; $index + 1 < count($line); ++$index) {
                    Draw::line($raster, $line[$index], $line[$index + 1], $amp * 0.5, $y % ($amp * 4) === 0 ? $a : $b, 0.9);
                }
            }
        } else {
            $step = $rng->int(30, 42);
            for ($row = -1; $row * $step * 0.5 < $height + $step; ++$row) {
                for ($x = ($row % 2) * ($step / 2); $x < $width + $step; $x += $step) {
                    $y = $row * $step * 0.5;
                    Draw::polygons($raster, [Shared::poly([
                        [$x, $y - $step * 0.5],
                        [$x + $step * 0.5, $y],
                        [$x, $y + $step * 0.5],
                        [$x - $step * 0.5, $y],
                    ])], $row % 4 < 2 ? $a : $b, 0.9);
                }
            }
            for ($x = 0; $x < $width; $x += $step) {
                Draw::rect($raster, $x, 0, 1, $height, $c, 0.4);
            }
        }
    }

    /**
     * Vibrant stained-glass mosaic: diagonal and vertical leaded panes in jewel tones.
     *
     * @param list<Rgb> $palette
     */
    public static function stainedGlass(Raster $raster, Rng $rng, array $palette): void
    {
        $width = $raster->width;
        $height = $raster->height;
        $cols = $rng->int(6, 9);
        $rows = $rng->int(4, 6);
        $cw = $width / $cols;
        $ch = $height / $rows;
        $lead = [28, 30, 38];
        $grid = [];
        for ($r = 0; $r <= $rows; ++$r) {
            $line = [];
            for ($c = 0; $c <= $cols; ++$c) {
                $x = $c === 0 ? 0 : ($c === $cols ? $width : $c * $cw + $rng->between(-$cw * 0.18, $cw * 0.18));
                $y = $r === 0 ? 0 : ($r === $rows ? $height : $r * $ch + $rng->between(-$ch * 0.18, $ch * 0.18));
                $line[] = new Point($x, $y);
            }
            $grid[] = $line;
        }
        for ($r = 0; $r < $rows; ++$r) {
            for ($c = 0; $c < $cols; ++$c) {
                $a = $grid[$r][$c];
                $b = $grid[$r][$c + 1];
                $d = $grid[$r + 1][$c + 1];
                $e = $grid[$r + 1][$c];
                if ($rng->chance(0.55)) {
                    Draw::polygons($raster, [[$a, $b, $d]], Color::lighter($rng->pick($palette), $rng->between(0, 0.2)));
                    Draw::polygons($raster, [[$a, $d, $e]], Color::darker($rng->pick($palette), $rng->between(0, 0.25)));
                    Draw::line($raster, $a, $d, 2, $lead, 0.78);
                } else {
                    Draw::polygons($raster, [[$a, $b, $d, $e]], $rng->pick($palette));
                }
                Draw::line($raster, $a, $b, 2, $lead, 0.78);
                Draw::line($raster, $a, $e, 2, $lead, 0.78);
            }
        }
    }

    /**
     * Geometric Persian/girih-inspired 8-point star-and-cross ceramic tilework.
     *
     * @param list<Rgb> $palette
     */
    public static function persianTile(Raster $raster, Rng $rng, array $palette): void
    {
        $width = $raster->width;
        $height = $raster->height;
        $grout = Color::darker($palette[0], 0.55);
        $raster->fill($grout);
        $step = $rng->int(44, 58);
        $starR = $step * 0.44;
        $innerR = $starR * 0.52;
        $starPoints = static function (float|int $cx, float|int $cy) use ($starR, $innerR): array {
            $out = [];
            for ($i = 0; $i < 16; ++$i) {
                $angle = ($i / 16) * M_PI * 2;
                $r = $i % 2 === 0 ? $starR : $innerR;
                $out[] = new Point($cx + Fdlibm::cos($angle) * $r, $cy + Fdlibm::sin($angle) * $r);
            }

            return $out;
        };
        for ($y = -$step / 2; $y <= $height + $step; $y += $step) {
            for ($x = -$step / 2; $x <= $width + $step; $x += $step) {
                // Cross/diamond background tile.
                $bgCol = $rng->pick($palette);
                Draw::polygons($raster, [Shared::poly([
                    [$x, $y - $step * 0.48],
                    [$x + $step * 0.48, $y],
                    [$x, $y + $step * 0.48],
                    [$x - $step * 0.48, $y],
                ])], Color::darker($bgCol, 0.12));
                // 8-point ceramic star medallion.
                $starCol = $rng->pick($palette);
                Draw::polygons($raster, [$starPoints($x, $y)], Color::lighter($starCol, 0.14));
                Draw::disc($raster, $x, $y, $innerR * 0.48, Color::lighter($rng->pick($palette), 0.3), 0.9);
            }
        }
    }

    /**
     * Warm twilight sky filled with glowing floating paper lanterns at varying depths.
     *
     * @param list<Rgb> $palette
     */
    public static function lanterns(Raster $raster, Rng $rng, array $palette): void
    {
        $width = $raster->width;
        $height = $raster->height;
        $top = Color::darker($palette[0], 0.62);
        $bottom = Color::darker($palette[1], 0.32);
        Draw::rows($raster, 0, $height, static fn(float $t): array => Color::mix($top, $bottom, $t));
        $count = $rng->int(12, 18);
        $items = [];
        for ($index = 0; $index < $count; ++$index) {
            $items[] = [
                'x' => $rng->between(14, $width - 14),
                'y' => $rng->between(14, $height - 14),
                'size' => $rng->between(9, 24),
                'color' => Color::lighter($rng->pick($palette), 0.25),
            ];
        }
        // usort is stable, like Array.prototype.sort.
        usort($items, static fn(array $p, array $q): int => $p['size'] <=> $q['size']);
        foreach ($items as $item) {
            // Soft outer glow.
            Draw::disc($raster, $item['x'], $item['y'], $item['size'] * 1.9, [255, 224, 150], 0.16);
            // Lantern body (tapered rounded polygon).
            $w = $item['size'] * 0.65;
            $h = $item['size'] * 0.85;
            Draw::polygons($raster, [Shared::poly([
                [$item['x'] - $w * 0.7, $item['y'] - $h],
                [$item['x'] + $w * 0.7, $item['y'] - $h],
                [$item['x'] + $w, $item['y'] - $h * 0.15],
                [$item['x'] + $w * 0.62, $item['y'] + $h],
                [$item['x'] - $w * 0.62, $item['y'] + $h],
                [$item['x'] - $w, $item['y'] - $h * 0.15],
            ])], $item['color']);
            // Bright flame core at bottom of lantern.
            Draw::disc($raster, $item['x'], $item['y'] + $h * 0.35, $item['size'] * 0.32, [255, 248, 210], 0.9);
        }
    }
}
