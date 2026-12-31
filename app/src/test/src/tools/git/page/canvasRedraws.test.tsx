import * as assert from 'node:assert';
import { JSDOM } from 'jsdom';
import { act, useRef } from 'react';
import { suite, test, vi } from 'vitest';
import type { GraphRow } from '../../../../../tools/git/shared/protocol';
import type { RowLook } from '../../../../../tools/git/page/commitLooks';
import type { RowHit } from '../../../../../tools/git/page/commitHits';
import type { FileHit } from '../../../../../tools/git/page/fileHits';
import type { FileRowLook } from '../../../../../tools/git/page/fileRowLooks';
import { searchFilter } from '../../../../../lib/shared/filter';
import { plainSearch } from '../../../../../lib/shared/searchOptions';
import { fileChange } from '../../../../helpers/gitValues';
import { unchangingMedia } from './commitListFixtures';

const canvasTracker = vi.hoisted(() => ({
  presents: [] as { readonly frameKey: string; readonly drawn: boolean }[],
  viewCalls: 0,
  width: 300,
}));

vi.mock('../../../../../components/cells/page/listCanvas', () => ({
  drawnWithRoom: (draw: () => string | undefined) => {
    draw();
  },
  ListCanvas: class {
    private readonly rows = new Map<string, unknown>();
    private lastKey = '';
    private lastRows: readonly unknown[] = [];

    viewOf(_element: HTMLElement, listed: HTMLElement) {
      canvasTracker.viewCalls += 1;
      const width = listed.clientWidth || canvasTracker.width;
      return {
        cells: { grounded: () => undefined },
        runs: {
          textScale: 1,
          generation: 1,
          measure: () => 8,
          tile: () => undefined,
          painted: () => undefined,
        },
        scale: 1,
        width,
        origin: 0,
        viewHeight: 200,
        pixelWidth: width,
        pixelHeight: 200,
        originPixels: 0,
        shiftX: 0,
      };
    }

    rowsFor() {
      return this.rows;
    }

    present(
      _view: unknown,
      shown: readonly { readonly row: unknown }[],
      frameKey: string,
    ) {
      const same =
        frameKey === this.lastKey &&
        shown.length === this.lastRows.length &&
        shown.every((item, idx) => item.row === this.lastRows[idx]);
      canvasTracker.presents.push({ frameKey, drawn: !same });
      if (same) {
        return 'same';
      }
      this.lastKey = frameKey;
      this.lastRows = shown.map((item) => item.row);
      return 'drawn';
    }

    dispose() {}
  },
}));

vi.mock('../../../../../tools/git/page/commitListLooks', () => ({
  looksOf: () => ({
    ground: [0, 0, 0, 1],
    textScale: 1,
    lanes: [[1, 1, 1, 1]],
    subject: { family: 'sans', size: 12, weight: 400 },
    meta: { family: 'sans', size: 12, weight: 400 },
    mono: { family: 'mono', size: 12, weight: 400 },
    ink: {
      subject: [1, 1, 1, 1],
      meta: [1, 1, 1, 1],
      hash: [1, 1, 1, 1],
      selected: [1, 1, 1, 1],
      hover: [1, 1, 1, 1],
    },
    fills: {
      selected: [0, 0, 1, 1],
      hover: [0, 1, 0, 1],
      range: [0, 0, 1, 0.5],
      match: [1, 1, 0, 1],
    },
  }),
}));

vi.mock(
  '../../../../../tools/git/page/commitRowPaint',
  async (importOriginal) => ({
    ...(await importOriginal<
      typeof import('../../../../../tools/git/page/commitRowPaint')
    >()),
    recordCommitRow: () => undefined,
  }),
);

vi.mock('../../../../../tools/git/page/fileListLooks', () => ({
  fileListLooksOf: () => ({
    ground: [0, 0, 0, 1],
    hover: [0, 1, 0, 1],
    selected: [0, 0, 1, 1],
    border: [0, 0, 0, 1],
    focus: [0, 0, 1, 1],
    ink: '#fff',
    selectedInk: '#fff',
    twistyInk: '#fff',
    mutedOpacity: 0.5,
    mono: { family: 'mono', size: 12, weight: '400' },
    proportional: { family: 'sans', size: 12, weight: '400' },
    header: { family: 'sans', size: 11, weight: '600' },
    monoBaseline: 10,
    proportionalBaseline: 10,
    twistyBaseline: 10,
    markLeft: 4,
    fileNameLeft: 20,
    twistyLeft: 4,
    folderNameLeft: 20,
    headerLeft: 4,
    rightPadding: 8,
    rowRadius: 2,
    kinds: new Map(),
    markInk: '#fff',
    markGround: [0, 0, 0, 1],
    markTop: 2,
    markHeight: 16,
    textScale: 1,
    partInk: () => '#fff',
    dispose: () => undefined,
  }),
}));

vi.mock('../../../../../components/cells/page/runText', () => ({
  ascentOf: () => 10,
  ellipsis: '…',
  fitted: (_runs: unknown, text: string) => text,
  putRun: () => 0,
}));

suite('Git canvas redraw triggers', () => {
  test('CommitCanvas redraws when a visible GraphRow changes without changing commitRowSign', async () => {
    const dom = new JSDOM('<!doctype html><main></main>');
    dom.window.matchMedia = unchangingMedia(dom.window);
    const globals = {
      window: dom.window,
      document: dom.window.document,
      Element: dom.window.Element,
      HTMLElement: dom.window.HTMLElement,
      IS_REACT_ACT_ENVIRONMENT: true,
    };
    const saved = Object.fromEntries(
      Object.keys(globals).map((name) => [name, Reflect.get(globalThis, name)]),
    );
    Object.assign(globalThis, globals);
    try {
      const { createRoot } = await import('react-dom/client');
      const { CommitCanvas } =
        await import('../../../../../tools/git/page/commitCanvas');
      const main = dom.window.document.querySelector('main');
      assert.ok(main);
      const root = createRoot(main);
      const look: RowLook = {
        kind: 'commit',
        subject: 'Merge branch',
        author: 'Dev',
        date: 'now',
        checkedOut: false,
        selected: false,
        compareFrom: false,
        bubbles: [],
        lines: undefined,
        marks: { subject: [], author: [] },
      };
      const place = { top: 0, height: 24 };

      function Host({ graphRow }: { graphRow: GraphRow }) {
        const list = useRef<HTMLDivElement>(null);
        const bubbleProbe = useRef<HTMLDivElement>(null);
        const hits = useRef<readonly RowHit[]>([]);
        return (
          <>
            <div ref={list} />
            <CommitCanvas
              list={list}
              hits={hits}
              bubbleProbe={bubbleProbe}
              shown={[0]}
              placeOf={() => place}
              graphOf={() => graphRow}
              lookOf={() => look}
              indentOf={() => 20}
              line={24}
              scale={1}
              active={true}
            />
          </>
        );
      }

      canvasTracker.presents.length = 0;
      const collapsed: GraphRow = {
        lane: 0,
        color: 0,
        lines: [],
        merge: 'collapsed',
      };
      await act(async () => {
        root.render(<Host graphRow={collapsed} />);
      });
      assert.strictEqual(canvasTracker.presents.at(-1)?.drawn, true);

      const expanded: GraphRow = {
        lane: 0,
        color: 0,
        lines: [{ from: 0, to: 1, bottom: true, color: 1 }],
        merge: 'expanded',
      };
      await act(async () => {
        root.render(<Host graphRow={expanded} />);
      });
      assert.strictEqual(canvasTracker.presents.at(-1)?.drawn, true);

      await act(async () => root.unmount());
    } finally {
      Object.assign(globalThis, saved);
    }
  });

  test('FilesCanvas redraws when its list container resizes horizontally', async () => {
    const dom = new JSDOM('<!doctype html><main></main>');
    dom.window.matchMedia = unchangingMedia(dom.window);
    let onResize: (() => void) | undefined;
    const globals = {
      window: dom.window,
      document: dom.window.document,
      Element: dom.window.Element,
      HTMLElement: dom.window.HTMLElement,
      ResizeObserver: class {
        private readonly callback: () => void;
        constructor(callback: () => void) {
          this.callback = callback;
        }
        observe(): void {
          onResize = this.callback;
        }
        unobserve(): void {}
        disconnect(): void {
          onResize = undefined;
        }
      },
      IS_REACT_ACT_ENVIRONMENT: true,
    };
    const saved = Object.fromEntries(
      Object.keys(globals).map((name) => [name, Reflect.get(globalThis, name)]),
    );
    Object.assign(globalThis, globals);
    try {
      const { createRoot } = await import('react-dom/client');
      const { FilesCanvas } =
        await import('../../../../../tools/git/page/filesCanvas');
      const main = dom.window.document.querySelector('main');
      assert.ok(main);
      const root = createRoot(main);
      const look: FileRowLook = {
        kind: 'file',
        key: 'unstaged:file:a.ts',
        area: 'unstaged',
        selected: false,
        name: 'a.ts',
        path: 'a.ts',
        root: '/repo',
        depth: 0,
        change: fileChange('a.ts'),
      };

      function Host() {
        const list = useRef<HTMLDivElement>(null);
        const hits = useRef<readonly FileHit[]>([]);
        return (
          <div ref={list}>
            <FilesCanvas
              list={list}
              drawn={{
                count: 1,
                placeOf: (index) =>
                  index === 0 ? { top: 0, height: 22 } : undefined,
                pinnedAt: () => [],
              }}
              lookOf={() => look}
              filter={searchFilter('', plainSearch)}
              hits={hits}
              line={22}
              active={true}
            />
          </div>
        );
      }

      canvasTracker.viewCalls = 0;
      canvasTracker.width = 240;
      await act(async () => {
        root.render(<Host />);
      });
      const initialCalls = canvasTracker.viewCalls;
      assert.ok(initialCalls >= 1);
      assert.ok(onResize !== undefined);

      canvasTracker.width = 420;
      await act(async () => {
        onResize?.();
      });
      assert.ok(canvasTracker.viewCalls > initialCalls);

      await act(async () => root.unmount());
    } finally {
      Object.assign(globalThis, saved);
    }
  });
});
