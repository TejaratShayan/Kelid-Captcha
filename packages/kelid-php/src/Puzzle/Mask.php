<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Puzzle;

use Closure;

/**
 * A coverage mask (0..1 per pixel) over a rectangular frame whose origin is `x0, y0`. Every value is
 * stored with single precision, exactly like the `Float32Array` of the reference implementation.
 */
final class Mask
{
    /** @var array<int, float> */
    public array $data;

    /**
     * @param array<int, float>|null $data row-major coverage, `width * height` floats (zeros when omitted)
     */
    public function __construct(
        public readonly int $x0,
        public readonly int $y0,
        public readonly int $width,
        public readonly int $height,
        ?array $data = null,
    ) {
        $this->data = $data ?? ($width * $height > 0 ? array_fill(0, $width * $height, 0.0) : []);
    }

    /** Coverage at an absolute coordinate (0 outside the frame). */
    public function at(int $x, int $y): float
    {
        $lx = $x - $this->x0;
        $ly = $y - $this->y0;

        return $lx < 0 || $ly < 0 || $lx >= $this->width || $ly >= $this->height
            ? 0.0
            : $this->data[$ly * $this->width + $lx];
    }

    /**
     * Per-pixel combination of two masks of the SAME frame.
     *
     * @param Closure(float, float): float $fn
     */
    public function combine(self $other, Closure $fn): self
    {
        $values = [];
        $count = count($this->data);
        for ($index = 0; $index < $count; ++$index) {
            $values[] = $fn($this->data[$index], $other->data[$index] ?? 0.0);
        }

        return new self($this->x0, $this->y0, $this->width, $this->height, Num::f32All($values));
    }

    public function union(self $other): self
    {
        $values = [];
        $count = count($this->data);
        for ($index = 0; $index < $count; ++$index) {
            $a = $this->data[$index];
            $b = $other->data[$index] ?? 0.0;
            $values[] = $a > $b ? $a : $b;
        }

        return new self($this->x0, $this->y0, $this->width, $this->height, $values);
    }

    public function subtract(self $other): self
    {
        $values = [];
        $count = count($this->data);
        for ($index = 0; $index < $count; ++$index) {
            $values[] = $this->data[$index] * (1 - ($other->data[$index] ?? 0.0));
        }

        return new self($this->x0, $this->y0, $this->width, $this->height, Num::f32All($values));
    }

    /** The mask moved by whole pixels inside the same frame. */
    public function shifted(int $dx, int $dy): self
    {
        $out = new self($this->x0, $this->y0, $this->width, $this->height);
        for ($y = 0; $y < $this->height; ++$y) {
            $sy = $y - $dy;
            if ($sy < 0 || $sy >= $this->height) {
                continue;
            }
            for ($x = 0; $x < $this->width; ++$x) {
                $sx = $x - $dx;
                if ($sx >= 0 && $sx < $this->width) {
                    $out->data[$y * $this->width + $x] = $this->data[$sy * $this->width + $sx];
                }
            }
        }

        return $out;
    }

    /**
     * The mask rotated by `angle` (radians), scaled by `scale` and optionally mirrored, around the
     * centre of its own frame (same frame size). Bilinear resampling followed by {@see crisp()}, so
     * the edge softness of a transformed mask matches an untouched one.
     */
    public function transformed(float|int $angle, float|int $scale, bool $mirror = false): self
    {
        $width = $this->width;
        $height = $this->height;
        $cx = $width / 2;
        $cy = $height / 2;
        $cos = Fdlibm::cos(-$angle);
        $sin = Fdlibm::sin(-$angle);
        $data = $this->data;
        $values = [];
        for ($y = 0; $y < $height; ++$y) {
            for ($x = 0; $x < $width; ++$x) {
                $vx = ($x + 0.5 - $cx) / $scale;
                $vy = ($y + 0.5 - $cy) / $scale;
                $sx = $vx * $cos - $vy * $sin;
                $sy = $vx * $sin + $vy * $cos;
                if ($mirror) {
                    $sx = -$sx;
                }
                $px = $sx + $cx - 0.5;
                $py = $sy + $cy - 0.5;
                $x0 = (int) floor($px);
                $y0 = (int) floor($py);
                $fx = $px - $x0;
                $fy = $py - $y0;
                $x1 = $x0 + 1;
                $y1 = $y0 + 1;
                $a = $x0 < 0 || $y0 < 0 || $x0 >= $width || $y0 >= $height ? 0.0 : $data[$y0 * $width + $x0];
                $b = $x1 < 0 || $y0 < 0 || $x1 >= $width || $y0 >= $height ? 0.0 : $data[$y0 * $width + $x1];
                $c = $x0 < 0 || $y1 < 0 || $x0 >= $width || $y1 >= $height ? 0.0 : $data[$y1 * $width + $x0];
                $d = $x1 < 0 || $y1 < 0 || $x1 >= $width || $y1 >= $height ? 0.0 : $data[$y1 * $width + $x1];
                $values[] = $a * (1 - $fx) * (1 - $fy)
                    + $b * $fx * (1 - $fy)
                    + $c * (1 - $fx) * $fy
                    + $d * $fx * $fy;
            }
        }
        $out = new self($this->x0, $this->y0, $width, $height, Num::f32All($values));

        return $out->crisp();
    }

    /** Sharpens the anti-aliased edge (about 1 pixel wide) so every shape has the same edge. */
    public function crisp(): self
    {
        $values = [];
        foreach ($this->data as $stored) {
            $value = ($stored - 0.5) * 1.5 + 0.5;
            $values[] = $value < 0 ? 0.0 : ($value > 1 ? 1.0 : $value);
        }

        return new self($this->x0, $this->y0, $this->width, $this->height, Num::f32All($values));
    }

    /** Intersection over union with another mask of the same frame size (1 = identical). */
    public function overlap(self $other): float
    {
        $both = 0.0;
        $either = 0.0;
        $count = count($this->data);
        for ($index = 0; $index < $count; ++$index) {
            $a = $this->data[$index];
            $b = $other->data[$index] ?? 0.0;
            $both += $a < $b ? $a : $b;
            $either += $a > $b ? $a : $b;
        }

        return $either === 0.0 ? 0.0 : $both / $either;
    }

    /** Separable box blur (radius in pixels); used for soft edges and shadows. */
    public function blurred(int $radius): self
    {
        if ($radius < 1) {
            return $this;
        }
        $width = $this->width;
        $height = $this->height;
        $span = $radius * 2 + 1;
        $data = $this->data;
        $tmp = [];
        for ($y = 0; $y < $height; ++$y) {
            $base = $y * $width;
            $row = [];
            for ($x = 0; $x < $width; ++$x) {
                $sum = 0.0;
                $from = max(0, $x - $radius);
                $to = min($width - 1, $x + $radius);
                for ($sx = $from; $sx <= $to; ++$sx) {
                    $sum += $data[$base + $sx];
                }
                $row[] = $sum / $span;
            }
            array_push($tmp, ...Num::f32All($row));
        }
        $out = [];
        for ($y = 0; $y < $height; ++$y) {
            $from = max(0, $y - $radius);
            $to = min($height - 1, $y + $radius);
            $row = [];
            for ($x = 0; $x < $width; ++$x) {
                $sum = 0.0;
                for ($sy = $from; $sy <= $to; ++$sy) {
                    $sum += $tmp[$sy * $width + $x];
                }
                $row[] = $sum / $span;
            }
            array_push($out, ...Num::f32All($row));
        }

        return new self($this->x0, $this->y0, $width, $height, $out);
    }

    /**
     * Smallest box containing every pixel above `threshold`, or null when empty.
     *
     * @return array{x: int, y: int, width: int, height: int}|null
     */
    public function bounds(float $threshold = 0.02): ?array
    {
        $minX = $this->width;
        $minY = $this->height;
        $maxX = -1;
        $maxY = -1;
        for ($y = 0; $y < $this->height; ++$y) {
            for ($x = 0; $x < $this->width; ++$x) {
                if ($this->data[$y * $this->width + $x] > $threshold) {
                    $minX = min($minX, $x);
                    $maxX = max($maxX, $x);
                    $minY = min($minY, $y);
                    $maxY = max($maxY, $y);
                }
            }
        }

        return $maxX < 0
            ? null
            : [
                'x' => $this->x0 + $minX,
                'y' => $this->y0 + $minY,
                'width' => $maxX - $minX + 1,
                'height' => $maxY - $minY + 1,
            ];
    }
}
