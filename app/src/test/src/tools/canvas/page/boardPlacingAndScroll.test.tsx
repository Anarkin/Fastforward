import * as assert from 'node:assert';
import { act } from 'react';
import { afterEach, suite, test, vi } from 'vitest';
import {
  boundsOf,
  screenOf,
} from '../../../../../tools/canvas/page/boardScreen';
import { originOf, type Origin } from '../../../../../tools/canvas/page/pan';
import { BoardSurface } from '../../../../../tools/canvas/page/surface';
import { CanvasTool } from '../../../../../tools/canvas/page/tool';
import type { Board } from '../../../../../tools/canvas/shared/board';
import { inTool } from '../../../../helpers/toolFixtures';

vi.mock('../../../../../components/syntax/page/colorer', () => ({
  colorCode: () => Promise.resolve(undefined),
}));

const unit = { width: 8, height: 18 };
const widths = { char: 1, of: () => 1 };

function installSurfaceMock(captured: {
  origin: Origin | undefined;
  typingId: string | undefined;
  scrolls: ReadonlyMap<string, number>;
}) {
  vi.spyOn(BoardSurface.prototype, 'draw').mockImplementation(
    (board, _table, panned, shown) => {
      const origin = panned ?? originOf(boundsOf(board, unit));
      captured.origin = origin;
      captured.typingId = shown?.typing?.id;
      captured.scrolls = shown?.scrolls ?? new Map();
      const screen = screenOf({
        board,
        unit,
        view: {
          column: Math.floor(origin.column) - 10,
          row: Math.floor(origin.row) - 10,
          columns: 120,
          rows: 60,
        },
        widths,
        selected: shown?.selected ?? new Set(),
        ...(shown?.typing !== undefined && { typing: shown.typing }),
        ...(shown?.marks !== undefined && { marks: shown.marks }),
      });
      const atOf = (
        list: readonly (string | undefined)[],
        cell: { readonly column: number; readonly row: number },
      ) => {
        const inColumns = cell.column - screen.column;
        const inRows = cell.row - screen.row;
        return inColumns < 0 ||
          inRows < 0 ||
          inColumns >= screen.columns ||
          inRows >= screen.rows
          ? undefined
          : list[inRows * screen.columns + inColumns];
      };
      return {
        origin,
        cell: unit,
        view: { width: 640, height: 360 },
        unit,
        left: 0,
        top: 0,
        widths,
        edgeAt: (cell) => atOf(screen.edges, cell),
        edgeLabelAt: (cell) => atOf(screen.edgeLabels, cell),
      };
    },
  );
}

function pointFor(
  origin: Origin,
  cell: { readonly column: number; readonly row: number },
) {
  return {
    clientX: (cell.column - origin.column + 0.5) * unit.width,
    clientY: (cell.row - origin.row + 0.5) * unit.height,
  };
}

suite('Canvas placement transitions and horizontal wheel panning', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  test('stops active typing when Mod+1 or Mod+2 starts placing so one Escape cancels placing, and ignores them inside Find input', async () => {
    const captured = {
      origin: undefined as Origin | undefined,
      typingId: undefined as string | undefined,
      scrolls: new Map<string, number>() as ReadonlyMap<string, number>,
    };
    installSurfaceMock(captured);
    const board: Board = {
      nodes: [
        {
          id: 'n1',
          type: 'text',
          text: 'hello',
          x: 0,
          y: 0,
          width: 20 * unit.width,
          height: 5 * unit.height,
        },
      ],
      edges: [],
    };
    await inTool('canvas', CanvasTool, async (tool) => {
      await tool.send({ type: 'show', tab: 'C1', file: '/a.canvas' });
      await tool.send({ type: 'board', tab: 'C1', file: '/a.canvas', board });
      const body = tool.document.querySelector('.board-body');
      assert.ok(body instanceof tool.window.HTMLElement);
      Object.defineProperty(body, 'setPointerCapture', {
        configurable: true,
        value: () => undefined,
      });
      assert.ok(captured.origin !== undefined);
      const inside = pointFor(captured.origin, { column: 3, row: 2 });
      await act(async () => {
        body.dispatchEvent(
          new tool.window.MouseEvent('mousedown', {
            bubbles: true,
            cancelable: true,
            detail: 2,
            button: 0,
            ...inside,
          }),
        );
      });
      assert.strictEqual(captured.typingId, 'n1');

      await tool.press('1', { ctrlKey: true });
      assert.strictEqual(captured.typingId, undefined);
      assert.strictEqual(body.classList.contains('placing'), true);

      await tool.press('Escape');
      assert.strictEqual(body.classList.contains('placing'), false);
      assert.deepStrictEqual(
        tool.kept.filter((message) => message.type === 'closeTab'),
        [],
      );

      await tool.press('f', { ctrlKey: true });
      const findInput = tool.document.querySelector('.floating-search input');
      assert.ok(findInput instanceof tool.window.HTMLInputElement);
      await tool.focus(findInput);
      await act(async () => {
        findInput.dispatchEvent(
          new tool.window.KeyboardEvent('keydown', {
            key: '2',
            code: 'Digit2',
            ctrlKey: true,
            bubbles: true,
            cancelable: true,
          }),
        );
      });
      assert.strictEqual(body.classList.contains('placing'), false);
    });
  });

  test('pans the canvas on horizontal and horizontal-dominant wheel events over an overflowing text node while scrolling vertically on vertical wheel events', async () => {
    const captured = {
      origin: undefined as Origin | undefined,
      typingId: undefined as string | undefined,
      scrolls: new Map<string, number>() as ReadonlyMap<string, number>,
    };
    installSurfaceMock(captured);
    const lines = Array.from({ length: 24 }, (_, i) => `line ${i}`).join('\n');
    const board: Board = {
      nodes: [
        {
          id: 'tall',
          type: 'text',
          text: lines,
          x: 0,
          y: 0,
          width: 14 * unit.width,
          height: 6 * unit.height,
        },
      ],
      edges: [],
    };
    await inTool(
      'canvas',
      CanvasTool,
      async (tool) => {
        await tool.send({ type: 'show', tab: 'C1', file: '/a.canvas' });
        await tool.send({ type: 'board', tab: 'C1', file: '/a.canvas', board });
        const body = tool.document.querySelector('.board-body');
        assert.ok(body instanceof tool.window.HTMLElement);
        assert.ok(captured.origin !== undefined);
        const startOrigin = captured.origin;
        const overNode = pointFor(startOrigin, { column: 4, row: 2 });

        await act(async () => {
          body.dispatchEvent(
            new tool.window.WheelEvent('wheel', {
              deltaX: 32,
              deltaY: 0,
              deltaMode: 0,
              ...overNode,
              bubbles: true,
              cancelable: true,
            }),
          );
        });
        assert.ok((captured.origin?.column ?? 0) > startOrigin.column);
        assert.strictEqual(captured.scrolls.get('tall') ?? 0, 0);

        const afterPureH = captured.origin;
        const overNode2 = pointFor(afterPureH, { column: 4, row: 2 });
        await act(async () => {
          body.dispatchEvent(
            new tool.window.WheelEvent('wheel', {
              deltaX: 24,
              deltaY: 3,
              deltaMode: 0,
              ...overNode2,
              bubbles: true,
              cancelable: true,
            }),
          );
        });
        assert.ok((captured.origin?.column ?? 0) > afterPureH.column);
        assert.strictEqual(captured.scrolls.get('tall') ?? 0, 0);

        const beforeV = captured.origin;
        const overNode3 = pointFor(beforeV, { column: 4, row: 2 });
        await act(async () => {
          body.dispatchEvent(
            new tool.window.WheelEvent('wheel', {
              deltaX: 0,
              deltaY: 36,
              deltaMode: 0,
              ...overNode3,
              bubbles: true,
              cancelable: true,
            }),
          );
        });
        assert.strictEqual(captured.origin?.row, beforeV.row);
        assert.ok((captured.scrolls.get('tall') ?? 0) > 0);
      },
      { scrolling: { wheelRows: 3, smooth: false, smoothSnap: false } },
    );
  });
});
