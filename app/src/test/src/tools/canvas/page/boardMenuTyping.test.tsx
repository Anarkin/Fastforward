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

function pointFor(
  origin: Origin,
  cell: { readonly column: number; readonly row: number },
) {
  return {
    clientX: (cell.column - origin.column + 0.5) * unit.width,
    clientY: (cell.row - origin.row + 0.5) * unit.height,
  };
}

function firePointer(
  win: { readonly MouseEvent: typeof MouseEvent },
  target: Element,
  type: 'pointerdown' | 'pointerup',
  point: { readonly clientX: number; readonly clientY: number },
) {
  const event = new win.MouseEvent(type, {
    bubbles: true,
    cancelable: true,
    button: 0,
    ...point,
  });
  Object.defineProperty(event, 'pointerId', { value: 1 });
  target.dispatchEvent(event);
}

suite('Canvas right-click typing cancellation', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  test('stops active typing when right-clicking another node changes selection', async () => {
    const captured = {
      origin: undefined as Origin | undefined,
      selected: new Set<string>() as ReadonlySet<string>,
      typingId: undefined as string | undefined,
    };
    vi.spyOn(BoardSurface.prototype, 'draw').mockImplementation(
      (board, _table, panned, shown) => {
        const origin = panned ?? originOf(boundsOf(board, unit));
        captured.origin = origin;
        captured.selected = shown?.selected ?? new Set();
        captured.typingId = shown?.typing?.id;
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
          selected: captured.selected,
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

    await inTool('canvas', CanvasTool, async (tool) => {
      const board: Board = {
        nodes: [
          {
            id: 'a',
            type: 'text',
            text: 'one',
            x: 0,
            y: 0,
            width: 80,
            height: 72,
          },
          {
            id: 'b',
            type: 'text',
            text: 'two',
            x: 160,
            y: 0,
            width: 80,
            height: 72,
          },
        ],
        edges: [],
      };
      await tool.send({ type: 'show', tab: '1', file: '/board.canvas' });
      await tool.send({
        type: 'board',
        tab: '1',
        file: '/board.canvas',
        board,
      });
      const body = tool.document.querySelector('.board-body');
      assert.ok(body !== null && captured.origin !== undefined);
      Object.defineProperty(body, 'setPointerCapture', {
        configurable: true,
        value: () => undefined,
      });

      const onA = pointFor(captured.origin, { column: 3, row: 2 });
      await act(async () => {
        firePointer(tool.window, body, 'pointerdown', onA);
        body.dispatchEvent(
          new tool.window.MouseEvent('mousedown', {
            bubbles: true,
            cancelable: true,
            detail: 2,
            button: 0,
            ...onA,
          }),
        );
        firePointer(tool.window, body, 'pointerup', onA);
      });
      assert.strictEqual(captured.typingId, 'a');

      const onB = pointFor(captured.origin, { column: 23, row: 2 });
      await act(async () => {
        body.dispatchEvent(
          new tool.window.MouseEvent('contextmenu', {
            bubbles: true,
            cancelable: true,
            button: 2,
            ...onB,
          }),
        );
      });
      assert.deepStrictEqual([...captured.selected], ['b']);
      assert.strictEqual(captured.typingId, undefined);
    });
  });
});
