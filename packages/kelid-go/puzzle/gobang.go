package puzzle

import (
	"math"

	"github.com/TejaratShayan/Kelid-Captcha/packages/kelid-go/wire"
)

// Gobang puzzle geometry.
const (
	gobangSize = 240
	gobangCols = 4
	gobangRows = 4
)

// gobangLines are all 3-in-a-row lines (horizontal, vertical, diagonal) on the board.
var gobangLines = linesOfThree()

// linesOfThree lists the lines in the reference order.
func linesOfThree() [][3]Cell {
	var lines [][3]Cell
	for r := 0; r < gobangRows; r++ {
		for c := 0; c <= gobangCols-3; c++ {
			lines = append(lines, [3]Cell{{c, r}, {c + 1, r}, {c + 2, r}})
		}
	}
	for c := 0; c < gobangCols; c++ {
		for r := 0; r <= gobangRows-3; r++ {
			lines = append(lines, [3]Cell{{c, r}, {c, r + 1}, {c, r + 2}})
		}
	}
	for r := 0; r <= gobangRows-3; r++ {
		for c := 0; c <= gobangCols-3; c++ {
			lines = append(lines, [3]Cell{{c, r}, {c + 1, r + 1}, {c + 2, r + 2}})
			lines = append(lines, [3]Cell{{c + 2, r}, {c + 1, r + 1}, {c, r + 2}})
		}
	}
	return lines
}

// generateGobang draws a clean 4x4 board where two matching pieces already sit
// on a line with one empty slot (to), and the third matching piece sits
// elsewhere (from). The user moves from onto to to complete the line.
func generateGobang(rng *Rng, _ string) (*Generated, error) {
	size := float64(gobangSize)
	tileW := size / gobangCols
	tileH := size / gobangRows

	// The target winning line and which cell of it is empty.
	targetLine := pick(rng, gobangLines)
	emptyIdx := rng.Int(0, 2)
	to := targetLine[emptyIdx]
	var placedTarget []Cell
	for i, c := range targetLine {
		if i != emptyIdx {
			placedTarget = append(placedTarget, c)
		}
	}

	// The from cell, off the winning line.
	var offCells []Cell
	for row := 0; row < gobangRows; row++ {
		for col := 0; col < gobangCols; col++ {
			c := Cell{col, row}
			if c != targetLine[0] && c != targetLine[1] && c != targetLine[2] {
				offCells = append(offCells, c)
			}
		}
	}
	offLine := shuffle(rng, offCells)
	from := offLine[0]

	// Distinct glyphs and vibrant colours.
	glyphs := shuffle(rng, allowedGlyphs(rng.style, allIconKinds, 8))
	targetKind := glyphs[0]
	baseHue := rng.Between(0, 360)

	board := NewRaster(gobangSize, gobangSize)
	boardHue := math.Mod(baseHue+180, 360)
	bgA := hsl(boardHue, 0.22, 0.88)
	bgB := hsl(boardHue, 0.2, 0.81)
	board.linearGradient(bgA, bgB, math.Pi/4)

	// Crisp tiles with subtle alternating shading and rounded sockets.
	borderCol := darker(bgB, 0.25)
	for row := 0; row < gobangRows; row++ {
		for col := 0; col < gobangCols; col++ {
			x := float64(col) * tileW
			y := float64(row) * tileH
			cellCol := darker(bgA, 0.05)
			if (row+col)%2 == 0 {
				cellCol = lighter(bgA, 0.15)
			}
			rect(board, x+2, y+2, tileW-4, tileH-4, cellCol, 1)
			disc(board, x+tileW/2, y+tileH/2, 18, darker(cellCol, 0.12), 0.35)
		}
	}
	for i := 1; i < gobangCols; i++ {
		x := float64(i) * tileW
		drawLine(board, Point{X: x, Y: 0}, Point{X: x, Y: size}, 1.5, borderCol, 0.65)
	}
	for i := 1; i < gobangRows; i++ {
		y := float64(i) * tileH
		drawLine(board, Point{X: 0, Y: y}, Point{X: size, Y: y}, 1.5, borderCol, 0.65)
	}

	// Every piece gets its own colour, a slight turn and size.
	placePiece := func(cell Cell, kind IconKind, hue float64) {
		cx := float64(cell.Col)*tileW + tileW/2
		cy := float64(cell.Row)*tileH + tileH/2
		color := iconColor(rng, hue)
		radius := rng.Between(15.5, 18)
		angle := rng.Between(-0.3, 0.3)
		drawIcon(board, icon{kind, color}, cx, cy, radius, angle, false, rng.style)
	}

	// The 2 anchored target pieces plus the movable one.
	for _, cell := range append(placedTarget, from) {
		placePiece(cell, targetKind, rng.Between(0, 360))
	}

	// 5 to 7 single-occurrence distractor pieces.
	end := min(rng.Int(6, 8), len(offLine))
	for idx, cell := range offLine[1:end] {
		placePiece(cell, glyphs[1+idx], math.Mod(baseHue+60+float64(idx)*52, 360))
	}

	board.addGrain(rng.pixelNoise(), rng.Between(3, 6))
	snapToPalette(board, true, rng.style.DitherPhase)

	return &Generated{
		Type: wire.Gobang, Image: encodeIndexedPng(board), Width: gobangSize, Height: gobangSize,
		Count: 2, Columns: gobangCols, Rows: gobangRows,
		Answer: Answer{
			Kind: Kind(wire.Gobang), Columns: gobangCols, Rows: gobangRows,
			TileWidth: tileW, TileHeight: tileH, FromCell: from, ToCell: to,
		},
	}, nil
}
