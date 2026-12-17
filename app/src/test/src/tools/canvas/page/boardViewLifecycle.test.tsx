import * as assert from 'node:assert';
import { afterEach, suite, test, vi } from 'vitest';
import type { LineRanges } from '../../../../../components/syntax/page/engine';
import { BoardSurface } from '../../../../../tools/canvas/page/surface';
import { CanvasTool } from '../../../../../tools/canvas/page/tool';
import { inTool } from '../../../../helpers/toolFixtures';

interface PendingColor {
  readonly signal: AbortSignal | undefined;
  readonly resolve: (lines: LineRanges | undefined) => void;
}

const pendingColors: PendingColor[] = [];

vi.mock('../../../../../components/syntax/page/colorer', () => ({
  colorCode: (
    _language: string,
    _code: string,
    signal?: AbortSignal,
  ): Promise<LineRanges | undefined> =>
    new Promise((resolve) => {
      pendingColors.push({ signal, resolve });
    }),
}));

suite('Canvas BoardView unmount lifecycle', () => {
  afterEach(() => {
    pendingColors.length = 0;
    vi.restoreAllMocks();
  });

  test('disposes NodeColors and suppresses post-unmount redraws and animation frames', async () => {
    let drawCalls = 0;
    vi.spyOn(BoardSurface.prototype, 'draw').mockImplementation(
      (_board, _table, origin, shown) => {
        drawCalls += 1;
        shown?.colorsOf?.('n1', '# Title', 'markdown');
        return {
          origin: origin ?? { column: 0, row: 0 },
          cell: { width: 8, height: 18 },
          view: { width: 400, height: 300 },
          unit: { width: 8, height: 18 },
          left: 0,
          top: 0,
          widths: { char: 1, of: () => 1 },
          edgeAt: () => undefined,
          edgeLabelAt: () => undefined,
        };
      },
    );

    await inTool('canvas', CanvasTool, async (tool) => {
      let nextFrame = 0;
      const queued = new Map<number, FrameRequestCallback>();
      let requestedFrames = 0;
      const cancelledFrames: number[] = [];
      const observers: {
        readonly callback: ResizeObserverCallback;
        readonly observer: ResizeObserver;
      }[] = [];

      const origRaf = globalThis.requestAnimationFrame;
      const origCancelRaf = globalThis.cancelAnimationFrame;
      const origResizeObserver = globalThis.ResizeObserver;
      globalThis.requestAnimationFrame = (callback) => {
        requestedFrames += 1;
        const id = ++nextFrame;
        queued.set(id, callback);
        return id;
      };
      globalThis.cancelAnimationFrame = (id) => {
        cancelledFrames.push(id);
        queued.delete(id);
      };
      globalThis.ResizeObserver = class {
        constructor(callback: ResizeObserverCallback) {
          observers.push({ callback, observer: this });
        }
        observe(): void {}
        unobserve(): void {}
        disconnect(): void {}
      };

      try {
        await tool.send({
          type: 'show',
          tab: 'C1',
          file: 'C:\\work\\board.canvas',
        });
        await tool.send({
          type: 'board',
          tab: 'C1',
          file: 'C:\\work\\board.canvas',
          board: {
            nodes: [
              {
                id: 'n1',
                type: 'text',
                text: '# Title',
                x: 0,
                y: 0,
                width: 160,
                height: 80,
              },
            ],
            edges: [],
          },
        });

        assert.ok(drawCalls > 0);
        assert.strictEqual(pendingColors.length, 1);
        const firstRequest = pendingColors[0];
        assert.ok(firstRequest !== undefined);
        assert.strictEqual(firstRequest.signal?.aborted, false);

        const boardResize = observers.at(-1);
        assert.ok(boardResize !== undefined);
        boardResize.callback([], boardResize.observer);
        assert.strictEqual(queued.size, 1);
        const queuedId = [...queued.keys()][0];
        assert.ok(queuedId !== undefined);
        const queuedCallback = queued.get(queuedId);

        const framesBeforeUnmount = requestedFrames;
        const drawsBeforeUnmount = drawCalls;

        await tool.shown(false);

        assert.ok(cancelledFrames.includes(queuedId));
        assert.strictEqual(firstRequest.signal?.aborted, true);

        firstRequest.resolve([[{ start: 0, end: 7, kind: 'keyword' }]]);
        await Promise.resolve();
        await Promise.resolve();

        boardResize.callback([], boardResize.observer);
        queuedCallback?.(16);

        assert.strictEqual(requestedFrames, framesBeforeUnmount);
        assert.strictEqual(drawCalls, drawsBeforeUnmount);
        assert.strictEqual(queued.size, 0);
      } finally {
        globalThis.requestAnimationFrame = origRaf;
        globalThis.cancelAnimationFrame = origCancelRaf;
        globalThis.ResizeObserver = origResizeObserver;
      }
    });
  });
});
