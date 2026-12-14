<?php

declare(strict_types=1);

namespace TejaratShayan\Kelid\Puzzle;

/**
 * Shapes a user can tell apart at a glance (also without colour). The declaration order is the order of the reference ICON_KINDS list and is part of the seeded behaviour.
 */
enum IconKind: string
{
    case Star = 'star';
    case Heart = 'heart';
    case Triangle = 'triangle';
    case Diamond = 'diamond';
    case Ring = 'ring';
    case Cross = 'cross';
    case Moon = 'moon';
    case Hexagon = 'hexagon';
    case Arrow = 'arrow';
    case Drop = 'drop';
    case Bolt = 'bolt';
    case House = 'house';
    case Tree = 'tree';
    case Fish = 'fish';
    case Leaf = 'leaf';
    case Flag = 'flag';
    case Boat = 'boat';
    case Cloud = 'cloud';
    case Bell = 'bell';
    case Key = 'key';
    case Mug = 'mug';
    case Umbrella = 'umbrella';
    case Sun = 'sun';
    case Flower = 'flower';
    case Hourglass = 'hourglass';
    case Pentagon = 'pentagon';
    case Octagon = 'octagon';
    case Chevron = 'chevron';
    case Crown = 'crown';
    case Rocket = 'rocket';
    case Plane = 'plane';
    case Anchor = 'anchor';
    case Camera = 'camera';
    case Shield = 'shield';
    case Trophy = 'trophy';
    case MusicNote = 'musicNote';
    case Wrench = 'wrench';
    case Butterfly = 'butterfly';
    case Lamp = 'lamp';
    case Magnet = 'magnet';
}
