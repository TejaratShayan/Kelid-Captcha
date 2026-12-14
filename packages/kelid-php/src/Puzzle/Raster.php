<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Puzzle;

use Closure;

/**
 * An RGBA raster (straight alpha). All drawing helpers clip to the bounds. Every pixel channel is
 * written with the semantics of a `Uint8ClampedArray` (see {@see Num::byte()}), so results are
 * identical to the reference implementation.
 *
 * @phpstan-type Rgb array{int|float, int|float, int|float}
 */
final class Raster
{
    /** @var array<int, int> RGBA bytes, row-major, four per pixel */
    public array $data;

    public function __construct(
        public readonly int $width,
        public readonly int $height,
    ) {
        $this->data = $width * $height > 0 ? array_fill(0, $width * $height * 4, 0) : [];
    }

    /**
     * @param Rgb $color
     */
    public function fill(array $color, int|float $alpha = 255): self
    {
        $pixel = [Num::byte($color[0]), Num::byte($color[1]), Num::byte($color[2]), Num::byte($alpha)];
        $data = [];
        for ($index = 0, $total = $this->width * $this->height; $index < $total; ++$index) {
            array_push($data, ...$pixel);
        }
        $this->data = $data;

        return $this;
    }

    /**
     * Opaque linear gradient; `angle` in radians (0 = left to right).
     *
     * @param Rgb $from
     * @param Rgb $to
     */
    public function linearGradient(array $from, array $to, float|int $angle): self
    {
        $dx = Fdlibm::cos($angle);
        $dy = Fdlibm::sin($angle);
        $length = abs($this->width * $dx) + abs($this->height * $dy);
        if ($length === 0.0) {
            $length = 1.0;
        }
        for ($y = 0; $y < $this->height; ++$y) {
            for ($x = 0; $x < $this->width; ++$x) {
                $t = (($x - $this->width / 2) * $dx + ($y - $this->height / 2) * $dy) / $length + 0.5;
                $index = ($y * $this->width + $x) * 4;
                $this->data[$index] = Num::byte($from[0] + ($to[0] - $from[0]) * $t);
                $this->data[$index + 1] = Num::byte($from[1] + ($to[1] - $from[1]) * $t);
                $this->data[$index + 2] = Num::byte($from[2] + ($to[2] - $from[2]) * $t);
                $this->data[$index + 3] = 255;
            }
        }

        return $this;
    }

    /** Adds smooth luminance clouds of the given amplitude (levels) and feature size (px). */
    public function addClouds(Rng $rng, float|int $amplitude, float|int $cell): self
    {
        $field = Geometry::smoothNoise($rng, $this->width, $this->height, $cell);
        foreach ($field as $index => $value) {
            $delta = ($value - 0.5) * 2 * $amplitude;
            $at = $index * 4;
            $this->data[$at] = Num::byte($this->data[$at] + $delta);
            $this->data[$at + 1] = Num::byte($this->data[$at + 1] + $delta);
            $this->data[$at + 2] = Num::byte($this->data[$at + 2] + $delta);
        }

        return $this;
    }

    /**
     * Per-pixel grain (levels of amplitude), drawn from `$noise` (see {@see Rng::pixelNoise()}).
     *
     * @param Closure(): float $noise
     */
    public function addGrain(Closure $noise, float|int $amplitude): self
    {
        $total = count($this->data);
        for ($index = 0; $index < $total; $index += 4) {
            $delta = ($noise() - 0.5) * 2 * $amplitude;
            $this->data[$index] = Num::byte($this->data[$index] + $delta);
            $this->data[$index + 1] = Num::byte($this->data[$index + 1] + $delta);
            $this->data[$index + 2] = Num::byte($this->data[$index + 2] + $delta);
        }

        return $this;
    }

    /**
     * Blends `$color` through `$mask` placed at its own frame origin.
     *
     * @param Rgb|Closure(int, int): Rgb $color
     */
    public function paint(Mask $mask, array|Closure $color, float|int $opacity = 1): self
    {
        $isFn = $color instanceof Closure;
        $fixed = $isFn ? [0, 0, 0] : $color;
        $width = $this->width;
        for ($ly = 0; $ly < $mask->height; ++$ly) {
            $y = $mask->y0 + $ly;
            if ($y < 0 || $y >= $this->height) {
                continue;
            }
            $rowBase = $ly * $mask->width;
            for ($lx = 0; $lx < $mask->width; ++$lx) {
                $x = $mask->x0 + $lx;
                if ($x < 0 || $x >= $width) {
                    continue;
                }
                $alpha = $mask->data[$rowBase + $lx] * $opacity;
                if ($alpha <= 0.003) {
                    continue;
                }
                $rgb = $isFn ? $color($x, $y) : $fixed;
                $index = ($y * $width + $x) * 4;
                // Straight-alpha "over": exact for opaque targets, also right for a transparent layer.
                $below = $this->data[$index + 3] / 255;
                $out = $alpha + $below * (1 - $alpha);
                $keep = ($below * (1 - $alpha)) / $out;
                $take = $alpha / $out;
                $this->data[$index] = Num::byte($rgb[0] * $take + $this->data[$index] * $keep);
                $this->data[$index + 1] = Num::byte($rgb[1] * $take + $this->data[$index + 1] * $keep);
                $this->data[$index + 2] = Num::byte($rgb[2] * $take + $this->data[$index + 2] * $keep);
                $this->data[$index + 3] = Num::byte($out * 255);
            }
        }

        return $this;
    }

    /** Multiplies the colour under `$mask` by `$factor` (shadows, gaps). */
    public function shade(Mask $mask, float|int $factor): self
    {
        $width = $this->width;
        for ($ly = 0; $ly < $mask->height; ++$ly) {
            $y = $mask->y0 + $ly;
            if ($y < 0 || $y >= $this->height) {
                continue;
            }
            for ($lx = 0; $lx < $mask->width; ++$lx) {
                $x = $mask->x0 + $lx;
                if ($x < 0 || $x >= $width) {
                    continue;
                }
                $alpha = $mask->data[$ly * $mask->width + $lx];
                if ($alpha <= 0.003) {
                    continue;
                }
                $scale = 1 + ($factor - 1) * $alpha;
                $index = ($y * $width + $x) * 4;
                $this->data[$index] = Num::byte($this->data[$index] * $scale);
                $this->data[$index + 1] = Num::byte($this->data[$index + 1] * $scale);
                $this->data[$index + 2] = Num::byte($this->data[$index + 2] * $scale);
            }
        }

        return $this;
    }

    /**
     * Colour at integer coordinates (clamped to the bounds).
     *
     * @return array{int, int, int}
     */
    public function pixel(int $x, int $y): array
    {
        $cx = min($this->width - 1, max(0, $x));
        $cy = min($this->height - 1, max(0, $y));
        $index = ($cy * $this->width + $cx) * 4;

        return [$this->data[$index], $this->data[$index + 1], $this->data[$index + 2]];
    }

    /**
     * Bilinear sample at fractional coordinates.
     *
     * @return array{float, float, float}
     */
    public function sample(float|int $x, float|int $y): array
    {
        $x0 = (int) floor($x);
        $y0 = (int) floor($y);
        $tx = $x - $x0;
        $ty = $y - $y0;
        $a = $this->pixel($x0, $y0);
        $b = $this->pixel($x0 + 1, $y0);
        $c = $this->pixel($x0, $y0 + 1);
        $d = $this->pixel($x0 + 1, $y0 + 1);
        $out = [];
        for ($k = 0; $k < 3; ++$k) {
            $out[] = (float) ($a[$k] * (1 - $tx) * (1 - $ty)
                + $b[$k] * $tx * (1 - $ty)
                + $c[$k] * (1 - $tx) * $ty
                + $d[$k] * $tx * $ty);
        }

        return [$out[0], $out[1], $out[2]];
    }

    /** The pixels of a rectangle as a new raster (alpha kept as is). */
    public function crop(int $x, int $y, int $width, int $height): self
    {
        $out = new self($width, $height);
        for ($row = 0; $row < $height; ++$row) {
            $sy = $y + $row;
            if ($sy < 0 || $sy >= $this->height) {
                continue;
            }
            for ($col = 0; $col < $width; ++$col) {
                $sx = $x + $col;
                if ($sx < 0 || $sx >= $this->width) {
                    continue;
                }
                $from = ($sy * $this->width + $sx) * 4;
                $to = ($row * $width + $col) * 4;
                $out->data[$to] = $this->data[$from];
                $out->data[$to + 1] = $this->data[$from + 1];
                $out->data[$to + 2] = $this->data[$from + 2];
                $out->data[$to + 3] = $this->data[$from + 3];
            }
        }

        return $out;
    }
}
