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
  selected: ReadonlySet<string>;
  typingId: string | undefined;
}) {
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

function firePointer(
  win: { readonly MouseEvent: typeof MouseEvent },
  target: Element,
  type: 'pointerdown' | 'pointermove' | 'pointerup',
  options: {
    readonly clientX: number;
    readonly clientY: number;
    readonly pointerId?: number;
    readonly button?: number;
    readonly ctrlKey?: boolean;
    readonly metaKey?: boolean;
    readonly shiftKey?: boolean;
  },
) {
  const event = new win.MouseEvent(type, {
    bubbles: true,
    cancelable: true,
    clientX: options.clientX,
    clientY: options.clientY,
    button: options.button ?? 0,
    ctrlKey: options.ctrlKey ?? false,
    metaKey: options.metaKey ?? false,
    shiftKey: options.shiftKey ?? false,
  });
  Object.defineProperty(event, 'pointerId', {
    value: options.pointerId ?? 1,
  });
  target.dispatchEvent(event);
}

function stubPointerCapture(element: Element) {
  Object.defineProperty(element, 'setPointerCapture', {
    configurable: true,
    value: () => undefined,
  });
}

suite(
  'Canvas BoardView pointer, focus, find, pan, and edge interactions',
  () => {
    afterEach(() => {
      vi.restoreAllMocks();
    });

    test('double-clicking a text node clears the move gesture so dragging during click 2 does not move the node', async () => {
      const captured = {
        origin: undefined as Origin | undefined,
        selected: new Set<string>() as ReadonlySet<string>,
        typingId: undefined as string | undefined,
      };
      installSurfaceMock(captured);
      const board: Board = {
        nodes: [
          {
            id: 'n1',
            type: 'text',
            text: 'hello world',
            x: 0,
            y: 0,
            width: 20 * unit.width,
            height: 5 * unit.height,
          },
        ],
        edges: [],
      };
      await inTool('canvas', CanvasTool, async (tool) => {
        await tool.send({ type: 'show', tab: 'C1', file: '/b.canvas' });
        await tool.send({ type: 'board', tab: 'C1', file: '/b.canvas', board });
        const body = tool.document.querySelector('.board-body');
        assert.ok(body instanceof tool.window.HTMLElement);
        stubPointerCapture(body);
        assert.ok(captured.origin !== undefined);
        const start = pointFor(captured.origin, { column: 3, row: 2 });
        const dragged = pointFor(captured.origin, { column: 9, row: 2 });

        await act(async () => {
          firePointer(tool.window, body, 'pointerdown', {
            ...start,
            pointerId: 7,
          });
          body.dispatchEvent(
            new tool.window.MouseEvent('mousedown', {
              bubbles: true,
              cancelable: true,
              detail: 2,
              button: 0,
              ...start,
            }),
          );
        });
        assert.strictEqual(captured.typingId, 'n1');

        await act(async () => {
          firePointer(tool.window, body, 'pointermove', {
            ...dragged,
            pointerId: 7,
          });
          firePointer(tool.window, body, 'pointerup', {
            ...dragged,
            pointerId: 7,
          });
        });

        assert.deepStrictEqual(
          tool.posted.filter(
            (message) =>
              message.type === 'edit' && message.edit.kind === 'place',
          ),
          [],
        );
      });
    });

    test('focuses .board-body on mount, tab switch with restored typing, and Enter from a toolbar button without stealing modal focus', async () => {
      const captured = {
        origin: undefined as Origin | undefined,
        selected: new Set<string>() as ReadonlySet<string>,
        typingId: undefined as string | undefined,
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
        assert.strictEqual(tool.document.activeElement === body, true);

        stubPointerCapture(body);
        assert.ok(captured.origin !== undefined);
        const inside = pointFor(captured.origin, { column: 3, row: 2 });
        await act(async () => {
          firePointer(tool.window, body, 'pointerdown', inside);
          firePointer(tool.window, body, 'pointerup', inside);
        });
        assert.deepStrictEqual([...captured.selected], ['n1']);

        const gridButton = tool.document.querySelector('.nav-button.toggle');
        assert.ok(gridButton instanceof tool.window.HTMLElement);
        await tool.focus(gridButton);
        assert.strictEqual(tool.document.activeElement === gridButton, true);

        await act(async () => {
          gridButton.dispatchEvent(
            new tool.window.KeyboardEvent('keydown', {
              key: 'Enter',
              code: 'Enter',
              bubbles: true,
              cancelable: true,
            }),
          );
        });
        assert.strictEqual(captured.typingId, 'n1');
        assert.strictEqual(tool.document.activeElement === body, true);

        await tool.send({ type: 'show', tab: 'C2', file: '/b.canvas' });
        await tool.send({ type: 'board', tab: 'C2', file: '/b.canvas', board });
        await tool.send({ type: 'show', tab: 'C1', file: '/a.canvas' });
        const bodyAgain = tool.document.querySelector('.board-body');
        assert.ok(bodyAgain instanceof tool.window.HTMLElement);
        assert.strictEqual(captured.typingId, 'n1');
        assert.strictEqual(tool.document.activeElement === bodyAgain, true);

        await tool.send({ type: 'askChangedOnDisk', tab: 'C1' });
        const dialog = tool.document.querySelector("[aria-modal='true']");
        assert.ok(dialog !== null);
        const modalButton = dialog.querySelector('button');
        assert.ok(modalButton instanceof tool.window.HTMLElement);
        await tool.focus(modalButton);
        assert.strictEqual(tool.document.activeElement === modalButton, true);

        await tool.send({ type: 'show', tab: 'C2', file: '/b.canvas' });
        await tool.send({ type: 'show', tab: 'C1', file: '/a.canvas' });
        const remountedBody = tool.document.querySelector('.board-body');
        assert.ok(remountedBody instanceof tool.window.HTMLElement);
        assert.strictEqual(
          tool.document.activeElement === remountedBody,
          false,
        );

        const shellModal = tool.document.createElement('div');
        shellModal.setAttribute('aria-modal', 'true');
        const shellButton = tool.document.createElement('button');
        shellModal.append(shellButton);
        tool.document.body.append(shellModal);
        await tool.focus(shellButton);
        assert.strictEqual(tool.document.activeElement === shellButton, true);

        await tool.send({ type: 'show', tab: 'C2', file: '/b.canvas' });
        assert.strictEqual(tool.document.activeElement === shellButton, true);

        await tool.send({
          type: 'board',
          tab: 'C2',
          file: '/b.canvas',
          board: {
            nodes: [
              ...board.nodes,
              {
                id: 'n2',
                type: 'text',
                text: '',
                x: 200,
                y: 0,
                width: 160,
                height: 90,
              },
            ],
            edges: [],
          },
          made: 'n2',
        });
        assert.strictEqual(captured.typingId, 'n2');
        assert.strictEqual(tool.document.activeElement === shellButton, true);
        shellModal.remove();
      });
    });

    test('closes the Find bar on Escape when focused on a Find button or on empty canvas without closing the tab', async () => {
      const captured = {
        origin: undefined as Origin | undefined,
        selected: new Set<string>() as ReadonlySet<string>,
        typingId: undefined as string | undefined,
      };
      installSurfaceMock(captured);
      const board: Board = {
        nodes: [
          {
            id: 'n1',
            type: 'text',
            text: 'needle',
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

        await tool.press('f', { ctrlKey: true });
        const nextButton = tool.document.querySelector(
          '.floating-search .search-steps button',
        );
        assert.ok(nextButton instanceof tool.window.HTMLElement);
        await tool.focus(nextButton);
        await act(async () => {
          nextButton.dispatchEvent(
            new tool.window.KeyboardEvent('keydown', {
              key: 'Escape',
              code: 'Escape',
              bubbles: true,
              cancelable: true,
            }),
          );
        });
        assert.strictEqual(
          tool.document.querySelector('.floating-search'),
          null,
        );
        assert.deepStrictEqual(
          tool.kept.filter((message) => message.type === 'closeTab'),
          [],
        );

        await tool.press('f', { ctrlKey: true });
        const body = tool.document.querySelector('.board-body');
        assert.ok(body instanceof tool.window.HTMLElement);
        await tool.focus(body);
        await tool.press('Escape');
        assert.strictEqual(
          tool.document.querySelector('.floating-search'),
          null,
        );
        assert.deepStrictEqual(
          tool.kept.filter((message) => message.type === 'closeTab'),
          [],
        );
      });
    });

    test('Home settles an active wheel glide and ignores a placement ghost node', async () => {
      const captured = {
        origin: undefined as Origin | undefined,
        selected: new Set<string>() as ReadonlySet<string>,
        typingId: undefined as string | undefined,
      };
      installSurfaceMock(captured);
      const board: Board = {
        nodes: [
          {
            id: 'n1',
            type: 'text',
            text: 'home',
            x: 10 * unit.width,
            y: 10 * unit.height,
            width: 12 * unit.width,
            height: 4 * unit.height,
          },
        ],
        edges: [],
      };
      const expectedHome = originOf(boundsOf(board, unit));

      await inTool(
        'canvas',
        CanvasTool,
        async (tool) => {
          const queued: FrameRequestCallback[] = [];
          const origRaf = globalThis.requestAnimationFrame;
          const origCancel = globalThis.cancelAnimationFrame;
          let clock = 1000;
          vi.spyOn(performance, 'now').mockImplementation(() => clock);
          globalThis.requestAnimationFrame = (callback) => {
            queued.push(callback);
            return queued.length;
          };
          globalThis.cancelAnimationFrame = (id) => {
            if (id >= 1 && id <= queued.length) {
              queued[id - 1] = () => undefined;
            }
          };
          try {
            await tool.send({ type: 'show', tab: 'C1', file: '/a.canvas' });
            await tool.send({
              type: 'board',
              tab: 'C1',
              file: '/a.canvas',
              board,
            });
            const body = tool.document.querySelector('.board-body');
            assert.ok(body instanceof tool.window.HTMLElement);

            await act(async () => {
              body.dispatchEvent(
                new tool.window.WheelEvent('wheel', {
                  deltaY: 3,
                  deltaMode: 1,
                  bubbles: true,
                  cancelable: true,
                }),
              );
            });
            assert.ok(queued.length > 0);

            await tool.press('Home');
            assert.deepStrictEqual(captured.origin, expectedHome);

            clock += 50;
            await act(async () => {
              for (const frame of queued.splice(0)) {
                frame(clock);
              }
            });
            assert.deepStrictEqual(captured.origin, expectedHome);

            await act(async () => {
              firePointer(tool.window, body, 'pointermove', {
                clientX: 4000,
                clientY: 4000,
              });
            });
            await tool.press('1', { ctrlKey: true });
            await tool.press('Home');
            assert.deepStrictEqual(captured.origin, expectedHome);
          } finally {
            globalThis.requestAnimationFrame = origRaf;
            globalThis.cancelAnimationFrame = origCancel;
          }
        },
        { scrolling: { wheelRows: 3, smooth: true, smoothSnap: true } },
      );
    });

    test('clears pan-held when Space is released with Ctrl held or when typing begins', async () => {
      const captured = {
        origin: undefined as Origin | undefined,
        selected: new Set<string>() as ReadonlySet<string>,
        typingId: undefined as string | undefined,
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
            width: 12 * unit.width,
            height: 4 * unit.height,
          },
        ],
        edges: [],
      };
      await inTool('canvas', CanvasTool, async (tool) => {
        await tool.send({ type: 'show', tab: 'C1', file: '/a.canvas' });
        await tool.send({ type: 'board', tab: 'C1', file: '/a.canvas', board });
        const body = tool.document.querySelector('.board-body');
        assert.ok(body instanceof tool.window.HTMLElement);
        stubPointerCapture(body);

        await act(async () => {
          body.dispatchEvent(
            new tool.window.KeyboardEvent('keydown', {
              key: ' ',
              code: 'Space',
              bubbles: true,
              cancelable: true,
            }),
          );
        });
        assert.strictEqual(body.classList.contains('pan-held'), true);

        await act(async () => {
          body.dispatchEvent(
            new tool.window.KeyboardEvent('keyup', {
              key: ' ',
              code: 'Space',
              ctrlKey: true,
              bubbles: true,
              cancelable: true,
            }),
          );
        });
        assert.strictEqual(body.classList.contains('pan-held'), false);

        assert.ok(captured.origin !== undefined);
        const inside = pointFor(captured.origin, { column: 3, row: 2 });
        await act(async () => {
          firePointer(tool.window, body, 'pointerdown', inside);
          firePointer(tool.window, body, 'pointerup', inside);
        });
        await act(async () => {
          body.dispatchEvent(
            new tool.window.KeyboardEvent('keydown', {
              key: ' ',
              code: 'Space',
              bubbles: true,
              cancelable: true,
            }),
          );
        });
        assert.strictEqual(body.classList.contains('pan-held'), true);
        await tool.press('Enter');
        assert.strictEqual(captured.typingId, 'n1');
        assert.strictEqual(body.classList.contains('pan-held'), false);
      });
    });

    test('handles edge labels over nodes, modifier stub clicks, and suppresses hidden marks while typing', async () => {
      const captured = {
        origin: undefined as Origin | undefined,
        selected: new Set<string>() as ReadonlySet<string>,
        typingId: undefined as string | undefined,
      };
      installSurfaceMock(captured);
      const board: Board = {
        nodes: [
          {
            id: 'a',
            type: 'text',
            text: 'left',
            x: 0,
            y: 0,
            width: 10 * unit.width,
            height: 5 * unit.height,
          },
          {
            id: 'b',
            type: 'text',
            text: 'right',
            x: 12 * unit.width,
            y: 0,
            width: 10 * unit.width,
            height: 5 * unit.height,
          },
          {
            id: 'c',
            type: 'text',
            text: 'other',
            x: 0,
            y: 12 * unit.height,
            width: 10 * unit.width,
            height: 5 * unit.height,
          },
        ],
        edges: [
          {
            id: 'e1',
            fromNode: 'a',
            fromSide: 'right',
            toNode: 'b',
            toSide: 'left',
            label: 'LONG LABEL OVERLAP',
          },
        ],
      };
      await inTool('canvas', CanvasTool, async (tool) => {
        await tool.send({ type: 'show', tab: 'C1', file: '/a.canvas' });
        await tool.send({ type: 'board', tab: 'C1', file: '/a.canvas', board });
        const body = tool.document.querySelector('.board-body');
        assert.ok(body instanceof tool.window.HTMLElement);
        stubPointerCapture(body);
        assert.ok(captured.origin !== undefined);

        const labelOverA = pointFor(captured.origin, { column: 6, row: 2 });
        await act(async () => {
          firePointer(tool.window, body, 'pointerdown', labelOverA);
          firePointer(tool.window, body, 'pointerup', labelOverA);
        });
        assert.deepStrictEqual([...captured.selected], ['e1']);

        await act(async () => {
          firePointer(tool.window, body, 'pointerdown', labelOverA);
          body.dispatchEvent(
            new tool.window.MouseEvent('mousedown', {
              bubbles: true,
              cancelable: true,
              detail: 2,
              button: 0,
              ...labelOverA,
            }),
          );
          firePointer(tool.window, body, 'pointerup', labelOverA);
        });
        assert.strictEqual(captured.typingId, 'e1');

        const labelOverB = pointFor(captured.origin, { column: 15, row: 2 });
        await act(async () => {
          firePointer(tool.window, body, 'pointerdown', labelOverB);
          firePointer(tool.window, body, 'pointerup', labelOverB);
        });
        assert.strictEqual(captured.typingId, 'e1');

        await act(async () => {
          body.dispatchEvent(
            new tool.window.KeyboardEvent('keydown', {
              key: 'Escape',
              code: 'Escape',
              bubbles: true,
              cancelable: true,
            }),
          );
        });
        assert.strictEqual(captured.typingId, undefined);

        const onC = pointFor(captured.origin, { column: 3, row: 14 });
        await act(async () => {
          firePointer(tool.window, body, 'pointerdown', onC);
          firePointer(tool.window, body, 'pointerup', onC);
        });
        assert.deepStrictEqual([...captured.selected], ['c']);

        const stubOfE1 = pointFor(captured.origin, { column: 10, row: 2 });
        await act(async () => {
          firePointer(tool.window, body, 'pointermove', stubOfE1);
        });
        await act(async () => {
          body.dispatchEvent(
            new tool.window.MouseEvent('contextmenu', {
              bubbles: true,
              cancelable: true,
              button: 2,
              ...stubOfE1,
            }),
          );
        });
        assert.deepStrictEqual([...captured.selected], ['e1']);

        await act(async () => {
          firePointer(tool.window, body, 'pointerdown', onC);
          firePointer(tool.window, body, 'pointerup', onC);
        });
        assert.deepStrictEqual([...captured.selected], ['c']);

        await act(async () => {
          firePointer(tool.window, body, 'pointermove', stubOfE1);
        });
        await act(async () => {
          firePointer(tool.window, body, 'pointerdown', {
            ...stubOfE1,
            shiftKey: true,
          });
          firePointer(tool.window, body, 'pointerup', {
            ...stubOfE1,
            shiftKey: true,
          });
        });
        assert.deepStrictEqual([...captured.selected], ['c', 'e1']);

        await act(async () => {
          firePointer(tool.window, body, 'pointerdown', {
            ...stubOfE1,
            shiftKey: true,
          });
          firePointer(tool.window, body, 'pointerup', {
            ...stubOfE1,
            shiftKey: true,
          });
        });
        assert.deepStrictEqual([...captured.selected], ['c']);

        await act(async () => {
          firePointer(tool.window, body, 'pointerdown', onC);
          body.dispatchEvent(
            new tool.window.MouseEvent('mousedown', {
              bubbles: true,
              cancelable: true,
              detail: 2,
              button: 0,
              ...onC,
            }),
          );
          firePointer(tool.window, body, 'pointerup', onC);
        });
        assert.strictEqual(captured.typingId, 'c');

        const markOutsideC = pointFor(captured.origin, { column: 10, row: 14 });
        await act(async () => {
          firePointer(tool.window, body, 'pointerdown', markOutsideC);
          firePointer(tool.window, body, 'pointerup', markOutsideC);
        });
        assert.strictEqual(captured.typingId, undefined);
        assert.deepStrictEqual([...captured.selected], []);
      });
    });
  },
);
