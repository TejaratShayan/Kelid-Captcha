<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Puzzle;

/**
 * Procedural background picture families (declaration order is the reference SCENE_FAMILIES order).
 */
enum SceneFamily: string
{
    case Blobs = 'blobs';
    case Mosaic = 'mosaic';
    case Waves = 'waves';
    case Landscape = 'landscape';
    case Skyline = 'skyline';
    case Geometric = 'geometric';
    case Bokeh = 'bokeh';
    case Water = 'water';
    case Starfield = 'starfield';
    case Organic = 'organic';
    case Textile = 'textile';
    case Mountains = 'mountains';
    case StainedGlass = 'stainedGlass';
    case Aurora = 'aurora';
    case Archipelago = 'archipelago';
    case Canyon = 'canyon';
    case PersianTile = 'persianTile';
    case Lanterns = 'lanterns';
}
