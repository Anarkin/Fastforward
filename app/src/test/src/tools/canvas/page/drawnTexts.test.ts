import * as assert from 'node:assert';
import { afterEach, suite, test, vi } from 'vitest';
import { CellFrame } from '../../../../../components/cells/page/cellFrame';
import {
  paletteOf,
  type TextDrawing,
} from '../../../../../components/cells/page/textCells';
import { strings } from '../../../../../lib/shared/strings';
import { screenOf } from '../../../../../tools/canvas/page/boardScreen';
import { drawTexts } from '../../../../../tools/canvas/page/drawnTexts';
import { rowsOf } from '../../../../../tools/canvas/page/nodeText';
import {
  emptyScreen,
  Painter,
  type Screen,
} from '../../../../../tools/canvas/page/screen';
import { screenRows } from '../../../../../tools/canvas/page/seenScreen';
import type { BoardNode } from '../../../../../tools/canvas/shared/board';
import { edge, narrow, text, unit } from '../../../../helpers/canvasScreens';
import {
  fakePainter,
  look,
  metrics,
  rectsIn,
  rowOf,
  shownAt,
  tilesWith,
  widths,
} from '../../../components/cells/page/cellFixtures';

const dot = { size: 2, left: 2, top: 7, hairline: 1, gap: 2 };

function paintScreenTexts(
  screen: Screen,
  blanks = false,
  customWidths = widths,
) {
  const painter = fakePainter();
  const tiles = tilesWith(painter);
  const frame = new CellFrame();
  const drawing: TextDrawing = {
    tiles,
    frame,
    palette: paletteOf(look),
    widths: customWidths,
    blanks,
    first: 0,
    left: 0,
    limit: screen.columns,
    dot,
  };
  drawTexts(screen, drawing, drawing, metrics.rowHeight, 0);
  return {
    frame,
    painter,
    shown: shownAt(frame, painter),
    rects: rectsIn(frame),
  };
}

suite('Canvas viewport clipping', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  test('clips drawTexts horizontally and vertically to the visible viewport instead of emitting off-screen glyphs', () => {
    const line = `${'x'.repeat(25_000)}MIDDLE_TEXT_VISIBLE!${'y'.repeat(24_980)}`;
    const screen = emptyScreen({
      column: 25_000,
      row: 5000,
      columns: 20,
      rows: 3,
    });
    screen.owners.fill(1);
    const rows = Array.from({ length: 10_000 }, (_, index) =>
      index === 5001 ? rowOf(line, index) : rowOf(`r${index}`, index),
    );
    screen.texts.push({
      owner: 1,
      column: 0,
      row: 0,
      rows,
      wrapAt: undefined,
      room: 100_000,
    });

    const { frame, shown } = paintScreenTexts(screen);
    assert.ok(
      frame.tileCount <= 35,
      `expected clipped tile count, got ${frame.tileCount}`,
    );
    const row1 = shown
      .filter(({ y }) => y === metrics.rowHeight)
      .map(({ shown: ch }) => ch)
      .join('');
    assert.strictEqual(row1, 'MIDDLE_TEXT_VISIBLE!');

    const offRight = emptyScreen({
      column: 0,
      row: 0,
      columns: 10,
      rows: 2,
    });
    offRight.owners.fill(1);
    offRight.texts.push({
      owner: 1,
      column: 20,
      row: 0,
      rows: [rowOf('off-right', 0)],
      wrapAt: undefined,
      room: 50_000,
    });
    assert.strictEqual(paintScreenTexts(offRight).frame.tileCount, 0);

    const offLeft = emptyScreen({
      column: 50,
      row: 0,
      columns: 10,
      rows: 2,
    });
    offLeft.owners.fill(1);
    offLeft.texts.push({
      owner: 1,
      column: 0,
      row: 0,
      rows: [rowOf('off-left', 0)],
      wrapAt: undefined,
      room: 20,
    });
    assert.strictEqual(paintScreenTexts(offLeft).frame.tileCount, 0);
  });

  test('preserves wide CJK glyphs and tabs straddling viewport edges without invading in-viewport occlusion boundaries', () => {
    const screen = emptyScreen({
      column: 3,
      row: 0,
      columns: 4,
      rows: 1,
    });
    screen.owners.fill(1);
    screen.texts.push({
      owner: 1,
      column: 0,
      row: 0,
      rows: [rowOf('ab日本語xy', 0)],
      wrapAt: undefined,
      room: 20,
    });

    const { shown } = paintScreenTexts(screen);
    assert.deepStrictEqual(
      shown.map(({ shown: glyph, column }) => [glyph, column]),
      [
        ['日', -1],
        ['本', 1],
        ['語', 3],
      ],
    );

    const straddledLeftOcclusion = emptyScreen({
      column: 0,
      row: 0,
      columns: 10,
      rows: 1,
    });
    straddledLeftOcclusion.owners.fill(1);
    straddledLeftOcclusion.owners[2] = 2;
    straddledLeftOcclusion.texts.push({
      owner: 1,
      column: 0,
      row: 0,
      rows: [rowOf('ab日本語xy', 0)],
      wrapAt: undefined,
      room: 20,
    });
    assert.deepStrictEqual(
      paintScreenTexts(straddledLeftOcclusion).shown.map(
        ({ shown: glyph, column }) => [glyph, column],
      ),
      [
        ['a', 0],
        ['b', 1],
        ['本', 4],
        ['語', 6],
        ['x', 8],
        ['y', 9],
      ],
    );

    const straddledRightOcclusion = emptyScreen({
      column: 0,
      row: 0,
      columns: 10,
      rows: 1,
    });
    straddledRightOcclusion.owners.fill(1);
    straddledRightOcclusion.owners[3] = 2;
    straddledRightOcclusion.texts.push({
      owner: 1,
      column: 0,
      row: 0,
      rows: [rowOf('ab日本語xy', 0)],
      wrapAt: undefined,
      room: 20,
    });
    assert.deepStrictEqual(
      paintScreenTexts(straddledRightOcclusion).shown.map(
        ({ shown: glyph, column }) => [glyph, column],
      ),
      [
        ['a', 0],
        ['b', 1],
        ['日', 2],
        ['本', 4],
        ['語', 6],
        ['x', 8],
        ['y', 9],
      ],
    );

    const tabbedWidths = { ...widths, tabSize: 4 };
    const rightTabEdge = emptyScreen({
      column: 0,
      row: 0,
      columns: 1,
      rows: 1,
    });
    rightTabEdge.owners.fill(1);
    rightTabEdge.texts.push({
      owner: 1,
      column: 0,
      row: 0,
      rows: [rowOf('\tx', 0)],
      wrapAt: undefined,
      room: 20,
    });
    assert.deepStrictEqual(
      paintScreenTexts(rightTabEdge, true, tabbedWidths).shown.map(
        ({ shown: glyph, column }) => [glyph, column],
      ),
      [[strings.symbols.tab, 0]],
    );
  });

  test('draws visible hanging blanks, wrap breaks, line endings, and break selection at viewport edges without leaking on indent-only or occluded slices', () => {
    const breakScreen = emptyScreen({
      column: 10,
      row: 0,
      columns: 4,
      rows: 1,
    });
    breakScreen.owners.fill(1);
    breakScreen.texts.push({
      owner: 1,
      column: 0,
      row: 0,
      rows: [rowOf('abc', 0, { breakAt: 10, hanging: [] })],
      wrapAt: 10,
      room: 20,
    });
    const breakPainted = paintScreenTexts(breakScreen);
    assert.deepStrictEqual(
      breakPainted.shown.map(({ shown: glyph, column }) => [glyph, column]),
      [[strings.symbols.breaks, 0]],
    );

    const hangingOnly = emptyScreen({
      column: 8,
      row: 0,
      columns: 2,
      rows: 1,
    });
    hangingOnly.owners.fill(1);
    hangingOnly.texts.push({
      owner: 1,
      column: 0,
      row: 0,
      rows: [
        rowOf('abc', 0, {
          breakAt: 12,
          hanging: [{ column: 9, tab: false }],
        }),
      ],
      wrapAt: 12,
      room: 20,
    });
    assert.strictEqual(paintScreenTexts(hangingOnly, false).rects.length, 1);
    assert.strictEqual(paintScreenTexts(hangingOnly, true).rects.length, 0);

    const indentOnly = emptyScreen({
      column: 0,
      row: 0,
      columns: 4,
      rows: 1,
    });
    indentOnly.owners.fill(1);
    indentOnly.texts.push({
      owner: 1,
      column: 0,
      row: 0,
      rows: [
        rowOf('0123456789abcdefghij', 0, {
          from: 10,
          to: 20,
          indent: 4,
          breakAt: 16,
          hanging: [{ column: 14, tab: false }],
        }),
      ],
      wrapAt: 16,
      room: 30,
    });
    const indentPainted = paintScreenTexts(indentOnly);
    assert.strictEqual(indentPainted.frame.tileCount, 0);
    assert.strictEqual(indentPainted.rects.length, 0);

    const occludedBreak = emptyScreen({
      column: 8,
      row: 0,
      columns: 6,
      rows: 1,
    });
    occludedBreak.owners.fill(2);
    occludedBreak.texts.push({
      owner: 1,
      column: 0,
      row: 0,
      rows: [
        rowOf('abc', 0, {
          breakAt: 10,
          hanging: [{ column: 9, tab: false }],
        }),
      ],
      wrapAt: 10,
      room: 20,
    });
    assert.strictEqual(paintScreenTexts(occludedBreak).frame.tileCount, 0);

    const crlfEnding = `${strings.symbols.carriageReturn}${strings.symbols.lineFeed}`;
    const endingAtEdge = emptyScreen({
      column: 4,
      row: 0,
      columns: 4,
      rows: 1,
    });
    endingAtEdge.owners.fill(1);
    endingAtEdge.texts.push({
      owner: 1,
      column: 0,
      row: 0,
      rows: [
        {
          start: 0,
          end: 5,
          row: { start: 0, end: 5, text: 'abc', ending: crlfEnding },
          index: 0,
          from: 0,
          to: 3,
          indent: 0,
          breakAt: undefined,
          hanging: [],
        },
      ],
      wrapAt: undefined,
      room: 20,
    });
    assert.deepStrictEqual(
      paintScreenTexts(endingAtEdge, true).shown.map(
        ({ shown: glyph, column }) => [glyph, column],
      ),
      [
        [strings.symbols.carriageReturn, -1],
        [strings.symbols.lineFeed, 0],
      ],
    );

    const occludedCrlf = emptyScreen({
      column: 0,
      row: 0,
      columns: 8,
      rows: 1,
    });
    occludedCrlf.owners.fill(1);
    occludedCrlf.owners.fill(2, 0, 4);
    occludedCrlf.texts.push({
      owner: 1,
      column: 0,
      row: 0,
      rows: [
        {
          start: 0,
          end: 5,
          row: { start: 0, end: 5, text: 'abc', ending: crlfEnding },
          index: 0,
          from: 0,
          to: 3,
          indent: 0,
          breakAt: undefined,
          hanging: [],
        },
      ],
      wrapAt: undefined,
      room: 20,
    });
    assert.strictEqual(paintScreenTexts(occludedCrlf, true).frame.tileCount, 0);

    const breakSelectedEdge = emptyScreen({
      column: 3,
      row: 0,
      columns: 4,
      rows: 1,
    });
    breakSelectedEdge.owners.fill(1);
    breakSelectedEdge.texts.push({
      owner: 1,
      column: 0,
      row: 0,
      rows: [
        {
          start: 0,
          end: 4,
          row: {
            start: 0,
            end: 4,
            text: 'abc',
            ending: strings.symbols.lineFeed,
          },
          index: 0,
          from: 0,
          to: 3,
          indent: 0,
          breakAt: undefined,
          hanging: [],
        },
      ],
      wrapAt: undefined,
      room: 20,
      selection: {
        anchor: { start: 0, char: 0 },
        focus: { start: 4, char: 1 },
      },
    });
    const breakSelectedPainted = paintScreenTexts(breakSelectedEdge, false);
    assert.ok(
      breakSelectedPainted.rects.some(
        (rect) => rect.x === 0 && rect.width === metrics.advance,
      ),
      'expected newline selection rect at viewport column 0',
    );

    const scrolled = emptyScreen({
      column: 5,
      row: 0,
      columns: 4,
      rows: 1,
    });
    scrolled.owners.fill(1);
    scrolled.texts.push({
      owner: 1,
      column: 2,
      row: 0,
      rows: [rowOf('0123456789abcdef', 0)],
      wrapAt: undefined,
      room: 10,
      first: 4,
    });
    assert.deepStrictEqual(
      paintScreenTexts(scrolled).shown.map(({ shown: glyph, column }) => [
        glyph,
        column,
      ]),
      [
        ['7', 0],
        ['8', 1],
        ['9', 2],
        ['a', 3],
      ],
    );
  });

  test('clips file/link dividers, scrollbar thumbs, group labels, edge labels, and seeTexts to viewport bounds', () => {
    const lineSpy = vi.spyOn(Painter.prototype, 'line');
    const thickenSpy = vi.spyOn(Painter.prototype, 'thicken');
    const clearSpy = vi.spyOn(Painter.prototype, 'clear');
    const claimSpy = vi.spyOn(Painter.prototype, 'claim');
    const edgeSpy = vi.spyOn(Painter.prototype, 'edge');
    const chooseSpy = vi.spyOn(Painter.prototype, 'choose');

    const wideFile: BoardNode = {
      id: 'f',
      type: 'file',
      file: 'a.ts',
      x: 0,
      y: 0,
      width: 1_000_000,
      height: 6 * unit.height,
    };
    const dividerScreen = screenOf({
      board: { nodes: [wideFile], edges: [] },
      unit,
      view: { column: 5000, row: 0, columns: 10, rows: 6 },
      widths: { char: 1, of: narrow },
      files: { 'a.ts': { path: '/vault/a.ts', text: 'const x = 1;' } },
    });
    assert.ok(
      lineSpy.mock.calls.length <= 60,
      `expected clipped divider lines, got ${lineSpy.mock.calls.length}`,
    );
    assert.strictEqual(screenRows(dividerScreen)[2], '──────────');

    lineSpy.mockClear();
    const offDividerScreen = screenOf({
      board: { nodes: [wideFile], edges: [] },
      unit,
      view: { column: 5000, row: 4, columns: 10, rows: 2 },
      widths: { char: 1, of: narrow },
      files: { 'a.ts': { path: '/vault/a.ts', text: 'const x = 1;' } },
    });
    assert.strictEqual(
      lineSpy.mock.calls.some(([, row]) => row === 2),
      false,
    );
    assert.strictEqual(screenRows(offDividerScreen)[1], '──────────');

    const tallText = Array.from({ length: 4000 }, (_, i) => `row-${i}`).join(
      '\n',
    );
    const tallNode = text('tall', 0, 0, 20, 2000, tallText);
    thickenSpy.mockClear();
    screenOf({
      board: { nodes: [tallNode], edges: [] },
      unit,
      view: { column: 0, row: 0, columns: 10, rows: 6 },
      widths: { char: 1, of: narrow },
    });
    assert.strictEqual(thickenSpy.mock.calls.length, 0);

    thickenSpy.mockClear();
    const thumbScreen = screenOf({
      board: { nodes: [tallNode], edges: [] },
      unit,
      view: { column: 12, row: 1, columns: 10, rows: 6 },
      widths: { char: 1, of: narrow },
    });
    assert.ok(
      thickenSpy.mock.calls.length > 0 && thickenSpy.mock.calls.length <= 6,
      `expected <= 6 clipped thumb calls, got ${thickenSpy.mock.calls.length}`,
    );
    assert.strictEqual(thumbScreen.heavy[7], 1);

    const longLabel = 'L'.repeat(5_000);
    const wideGroup: BoardNode = {
      id: 'g',
      type: 'group',
      x: 0,
      y: 0,
      width: 1_000_000,
      height: 5 * unit.height,
      label: longLabel,
    };
    const leftNode = text('a', 0, 10, 6, 3, 'A');
    const rightNode = text('b', 40, 10, 6, 3, 'B');
    const longEdge = edge({
      id: 'e1',
      fromNode: 'a',
      fromSide: 'right',
      toNode: 'b',
      toSide: 'left',
      label: longLabel,
    });

    clearSpy.mockClear();
    claimSpy.mockClear();
    edgeSpy.mockClear();
    chooseSpy.mockClear();

    const labelScreen = screenOf({
      board: { nodes: [wideGroup, leftNode, rightNode], edges: [longEdge] },
      unit,
      view: { column: 15, row: 0, columns: 12, rows: 14 },
      widths: { char: 1, of: narrow },
      selected: new Set(['e1']),
    });
    assert.ok(
      clearSpy.mock.calls.length <= 200,
      `expected clipped clear calls, got ${clearSpy.mock.calls.length}`,
    );
    assert.ok(
      claimSpy.mock.calls.length <= 200,
      `expected clipped claim calls, got ${claimSpy.mock.calls.length}`,
    );
    assert.ok(
      edgeSpy.mock.calls.length <= 200,
      `expected clipped edge calls, got ${edgeSpy.mock.calls.length}`,
    );
    assert.ok(
      chooseSpy.mock.calls.length <= 200,
      `expected clipped choose calls, got ${chooseSpy.mock.calls.length}`,
    );
    assert.strictEqual(screenRows(labelScreen)[0], 'LLLLLLLLLLLL');
    assert.strictEqual(screenRows(labelScreen)[11], 'LLLLLLLLLLLL');

    const tallCjkText = Array.from({ length: 4000 }, (_, i) => `日-${i}`).join(
      '\n',
    );
    const tallCjkNode = text('tallCjk', 0, 0, 20, 2000, tallCjkText);
    let widthCalls = 0;
    const countedWidths = {
      char: 1,
      of: (cluster: string) => {
        widthCalls += 1;
        return narrow(cluster);
      },
    };
    const manyRowsScreen = screenOf({
      board: { nodes: [tallCjkNode], edges: [] },
      unit,
      view: { column: 0, row: 0, columns: 12, rows: 5 },
      widths: countedWidths,
    });
    widthCalls = 0;
    const seen = screenRows(manyRowsScreen);
    assert.strictEqual(seen[1], '│ 日-0');
    assert.ok(
      widthCalls > 0 && widthCalls < 200,
      `expected seeTexts to skip off-screen rows, got ${widthCalls} width calls`,
    );
    assert.ok(rowsOf(tallText, 16, { char: 1, of: narrow }).length === 4000);
  });
});
