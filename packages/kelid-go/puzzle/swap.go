package puzzle

import (
	"errors"
	"math"

	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/wire"
)

// Swap puzzle geometry.
const (
	swapWidth   = 360
	swapHeight  = 216
	swapColumns = 5
	swapRows    = 3
	// swapTiles: two taps in the two wrong tiles; blind odds are 1 in C(15, 2) = 105.
	swapTiles      = swapColumns * swapRows
	swapTileWidth  = swapWidth / swapColumns
	swapTileHeight = swapHeight / swapRows
	// minSeam: the mean colour jump across the borders of the swapped tiles must reach this (sum of channels).
	minSeam = 95
)

// pixelDistance is the colour distance (sum over channels) between two pixels
// at data offsets.
func pixelDistance(r *Raster, at, other int) float64 {
	d := func(i int) int {
		v := int(r.Data[at+i]) - int(r.Data[other+i])
		if v < 0 {
			return -v
		}
		return v
	}
	return float64(d(0) + d(1) + d(2))
}

// seamScore is how visible the break is: the mean colour jump across the
// borders between a tile and its neighbours (the two swapped tiles' shared
// border, if any, is not counted). Measured after the swap; a picture that
// continues smoothly across the border scores low.
func seamScore(r *Raster, tiles [2]Cell) float64 {
	var total float64
	count := 0
	w := r.Width
	isTile := func(c, row int) bool {
		for _, t := range tiles {
			if t.Col == c && t.Row == row {
				return true
			}
		}
		return false
	}
	for _, t := range tiles {
		col, row := t.Col, t.Row
		x0, y0 := col*swapTileWidth, row*swapTileHeight
		if col > 0 && !isTile(col-1, row) {
			for y := y0; y < y0+swapTileHeight; y += 2 {
				total += pixelDistance(r, (y*w+x0)*4, (y*w+x0-1)*4)
				count++
			}
		}
		if col < swapColumns-1 && !isTile(col+1, row) {
			for y := y0; y < y0+swapTileHeight; y += 2 {
				total += pixelDistance(r, (y*w+x0+swapTileWidth-1)*4, (y*w+x0+swapTileWidth)*4)
				count++
			}
		}
		if row > 0 && !isTile(col, row-1) {
			for x := x0; x < x0+swapTileWidth; x += 2 {
				total += pixelDistance(r, (y0*w+x)*4, ((y0-1)*w+x)*4)
				count++
			}
		}
		if row < swapRows-1 && !isTile(col, row+1) {
			for x := x0; x < x0+swapTileWidth; x += 2 {
				total += pixelDistance(r, ((y0+swapTileHeight-1)*w+x)*4, ((y0+swapTileHeight)*w+x)*4)
				count++
			}
		}
	}
	if count == 0 {
		return 0
	}
	return total / float64(count)
}

// swapTiles exchanges the pixels of two tiles in place.
func swapTilePixels(r *Raster, a, b Cell) {
	for y := 0; y < swapTileHeight; y++ {
		for x := 0; x < swapTileWidth; x++ {
			from := ((a.Row*swapTileHeight+y)*r.Width + a.Col*swapTileWidth + x) * 4
			to := ((b.Row*swapTileHeight+y)*r.Width + b.Col*swapTileWidth + x) * 4
			for k := 0; k < 3; k++ {
				r.Data[from+k], r.Data[to+k] = r.Data[to+k], r.Data[from+k]
			}
		}
	}
}

// generateSwap draws a structured picture (landscape, skyline, sea, fabric,
// ...) cut into 5 x 3 tiles by a thin grid, with two tiles traded; the user
// taps (or drags from one to the other) the two tiles that do not belong.
// Pairs whose swap leaves no visible break at the tile borders are never
// chosen. The grid is the same around every tile, and a second layer of grain
// is added after the swap so the tile edges carry no copy artefacts.
func generateSwap(rng *Rng, _ string) (*Generated, error) {
	scene := NewRaster(swapWidth, swapHeight)
	paintBackground(scene, rng, structuredFamilies)

	var best [2]Cell
	bestSeam := math.Inf(-1)
	found := false
	for attempt := 0; attempt < 100; attempt++ {
		first := rng.Int(0, swapTiles-1)
		second := rng.Int(0, swapTiles-1)
		if first == second {
			continue
		}
		a := Cell{Col: first % swapColumns, Row: first / swapColumns}
		b := Cell{Col: second % swapColumns, Row: second / swapColumns}
		swapTilePixels(scene, a, b)
		seam := seamScore(scene, [2]Cell{a, b})
		swapTilePixels(scene, a, b)
		if !found || seam > bestSeam {
			best, bestSeam, found = [2]Cell{a, b}, seam, true
		}
		if seam >= minSeam {
			break
		}
	}
	if !found {
		return nil, errors.New("puzzle: swap tiles could not be chosen")
	}
	swapTilePixels(scene, best[0], best[1])

	// The grid: a light line with a dark one beside it, the same around every tile.
	blend := func(x, y int, level, amount float64) {
		at := (y*swapWidth + x) * 4
		for k := 0; k < 3; k++ {
			scene.Data[at+k] = byteOf(float64(scene.Data[at+k])*(1-amount) + level*amount)
		}
	}
	gridLine := [2][3]float64{{-1, 0, 0.45}, {0, 255, 0.6}}
	for col := 1; col < swapColumns; col++ {
		for y := 0; y < swapHeight; y++ {
			for _, g := range gridLine {
				blend(col*swapTileWidth+int(g[0]), y, g[1], g[2])
			}
		}
	}
	for row := 1; row < swapRows; row++ {
		for x := 0; x < swapWidth; x++ {
			for _, g := range gridLine {
				blend(x, row*swapTileHeight+int(g[0]), g[1], g[2])
			}
		}
	}
	scene.addGrain(rng.pixelNoise(), rng.Range(rng.style.Grain)/2)
	snapToPalette(scene, true, rng.style.DitherPhase)
	return &Generated{
		Type: wire.Swap, Image: encodeIndexedPng(scene), Width: swapWidth, Height: swapHeight,
		Count: 2, Columns: swapColumns, Rows: swapRows,
		Answer: Answer{
			Kind: Kind(wire.Swap), Columns: swapColumns, Rows: swapRows,
			TileWidth: swapTileWidth, TileHeight: swapTileHeight, A: best[0], B: best[1],
		},
	}, nil
}
