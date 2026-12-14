<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Puzzle;

use Closure;
use TejaratShayan\Kelid\Puzzle\Families\GraphicScenes;
use TejaratShayan\Kelid\Puzzle\Families\NatureScenes;

/**
 * The registry of the 18 procedural background picture families. A painter has the signature
 * `function (Raster $raster, Rng $rng, list<Rgb> $palette): void` and paints one picture style
 * over the whole raster.
 *
 * @phpstan-type Rgb array{int|float, int|float, int|float}
 */
final class Families
{
    private function __construct() {}

    /**
     * @return Closure(Raster, Rng, list<Rgb>): void
     */
    public static function painter(SceneFamily $family): Closure
    {
        return match ($family) {
            SceneFamily::Blobs => GraphicScenes::blobs(...),
            SceneFamily::Mosaic => GraphicScenes::mosaic(...),
            SceneFamily::Waves => GraphicScenes::waves(...),
            SceneFamily::Landscape => NatureScenes::landscape(...),
            SceneFamily::Skyline => NatureScenes::skyline(...),
            SceneFamily::Geometric => GraphicScenes::geometric(...),
            SceneFamily::Bokeh => GraphicScenes::bokeh(...),
            SceneFamily::Water => NatureScenes::water(...),
            SceneFamily::Starfield => NatureScenes::starfield(...),
            SceneFamily::Organic => GraphicScenes::organic(...),
            SceneFamily::Textile => GraphicScenes::textile(...),
            SceneFamily::Mountains => NatureScenes::mountains(...),
            SceneFamily::StainedGlass => GraphicScenes::stainedGlass(...),
            SceneFamily::Aurora => NatureScenes::aurora(...),
            SceneFamily::Archipelago => NatureScenes::archipelago(...),
            SceneFamily::Canyon => NatureScenes::canyon(...),
            SceneFamily::PersianTile => GraphicScenes::persianTile(...),
            SceneFamily::Lanterns => GraphicScenes::lanterns(...),
        };
    }

    /**
     * Every family, in the reference declaration order.
     *
     * @return list<SceneFamily>
     */
    public static function all(): array
    {
        return SceneFamily::cases();
    }

    /**
     * Families whose content continues across a tile edge (horizons, buildings, waterlines): used
     * by the swap puzzle, where a person must see that a tile does not belong.
     *
     * @return list<SceneFamily>
     */
    public static function structured(): array
    {
        return [
            SceneFamily::Landscape,
            SceneFamily::Skyline,
            SceneFamily::Water,
            SceneFamily::Mountains,
            SceneFamily::Aurora,
            SceneFamily::Archipelago,
            SceneFamily::Canyon,
        ];
    }
}
