import * as assert from 'node:assert';
import { JSDOM } from 'jsdom';
import { act } from 'react';
import { afterEach, suite, test, vi } from 'vitest';
import { noop } from '../../../../helpers/fixtures';
import { diffLookOf, diffMeasuring } from '../../../../helpers/diffFixtures';
import { unmeasuredDiff } from '../../../../../components/diff/page/measures';
import { DiffView } from '../../../../../components/diff/page/view';
import {
  unplaced,
  type DiffPlace,
} from '../../../../../components/diff/page/place';
import type { PlaceChange } from '../../../../../components/diff/page/slice';
import * as cellTableModule from '../../../../../lib/page/cellTable';
import * as gpuDeviceModule from '../../../../../components/cells/page/gpuDevice';
import { noZoom } from '../../../../../lib/page/zoom';

class FakeOffscreenCanvas {
  constructor(
    readonly width: number,
    readonly height: number,
  ) {}
  getContext() {
    return {
      textBaseline: '',
      fillStyle: '',
      font: '',
      letterSpacing: '',
      save: noop,
      restore: noop,
      beginPath: noop,
      rect: noop,
      clip: noop,
      translate: noop,
      scale: noop,
      fillRect: noop,
      fillText: noop,
      measureText: (text: string) => ({ width: text.length * 8 }),
    };
  }
}

class NoopResizeObserver {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}

function fakeGpuDevice(): GPUDevice {
  const { promise: lost } = Promise.withResolvers<unknown>();
  return Object.setPrototypeOf(
    {
      limits: {
        maxTextureDimension2D: 256,
        maxBufferSize: 1024 * 1024,
        maxStorageBufferBindingSize: 1024 * 1024,
      },
      lost,
      createBindGroupLayout: () => ({}),
      createPipelineLayout: () => ({}),
      createShaderModule: () => ({}),
      createRenderPipeline: () => ({}),
      createBindGroup: () => ({}),
      createTexture: () => ({ createView: () => ({}), destroy: noop }),
      createBuffer: () => ({ destroy: noop }),
      createCommandEncoder: () => ({
        beginRenderPass: () => ({
          setPipeline: noop,
          setBindGroup: noop,
          setScissorRect: noop,
          setBlendConstant: noop,
          draw: noop,
          end: noop,
        }),
        finish: () => ({}),
      }),
      queue: {
        writeBuffer: noop,
        copyExternalImageToTexture: noop,
        submit: noop,
      },
    },
    Object.prototype,
  );
}

const measuresAt = (charWidth: number) => ({
  ...unmeasuredDiff,
  text: {
    charWidth,
    font: '12px monospace',
    spacing: 0,
    scale: 1,
    lineHeight: 20,
  },
});

suite('DiffView loading, zoom, Find expansion, and kept selection', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  test('defers firstChange while cell table is unloaded, remeasures sideways room on zoom, expands collapsed large files on Find when wholePaths strips headers, and reads live placeNow().selected on CellView recreation', async () => {
    const dom = new JSDOM('<!doctype html><main></main>', {
      pretendToBeVisual: true,
    });
    const fakeMedia = () =>
      Object.assign(new dom.window.EventTarget(), {
        matches: false,
        media: '',
        onchange: null,
        addListener: noop,
        removeListener: noop,
      });
    dom.window.matchMedia = fakeMedia;
    const doc = dom.window.document;
    const origCreate = doc.createElement.bind(doc);
    Reflect.set(doc, 'createElement', (tag: string) => {
      const el = origCreate(tag);
      if (tag === 'canvas') {
        Reflect.set(el, 'getContext', () => ({
          configure: noop,
          unconfigure: noop,
          getCurrentTexture: () => ({ createView: () => ({}) }),
        }));
      }
      return el;
    });
    const globals = {
      window: dom.window,
      document: doc,
      Element: dom.window.Element,
      HTMLElement: dom.window.HTMLElement,
      Node: dom.window.Node,
      MutationObserver: dom.window.MutationObserver,
      getComputedStyle: dom.window.getComputedStyle.bind(dom.window),
      devicePixelRatio: 1,
      OffscreenCanvas: FakeOffscreenCanvas,
      navigator: {
        userAgent: globalThis.navigator?.userAgent ?? '',
        gpu: { getPreferredCanvasFormat: () => 'bgra8unorm' },
      },
      matchMedia: fakeMedia,
      requestAnimationFrame: () => 1,
      cancelAnimationFrame: noop,
      requestIdleCallback: () => 1,
      cancelIdleCallback: noop,
      ResizeObserver: NoopResizeObserver,
      IS_REACT_ACT_ENVIRONMENT: true,
    };
    const saved = Object.fromEntries(
      Object.keys(globals).map((name) => [
        name,
        Object.getOwnPropertyDescriptor(globalThis, name),
      ]),
    );
    for (const [name, value] of Object.entries(globals)) {
      Object.defineProperty(globalThis, name, {
        configurable: true,
        writable: true,
        value,
      });
    }
    try {
      let currentTable: cellTableModule.CellTable | undefined;
      vi.spyOn(cellTableModule, 'useCellTable').mockImplementation(
        () => currentTable,
      );
      vi.spyOn(gpuDeviceModule, 'gpuDevice').mockReturnValue(fakeGpuDevice());
      let splitCodeWidth = 400;
      Object.defineProperty(dom.window.HTMLElement.prototype, 'clientWidth', {
        configurable: true,
        get(this: HTMLElement) {
          return this.classList.contains('split-code') ? splitCodeWidth : 500;
        },
      });
      Object.defineProperty(dom.window.HTMLElement.prototype, 'clientHeight', {
        configurable: true,
        value: 100,
      });
      Object.defineProperty(dom.window.HTMLElement.prototype, 'scrollHeight', {
        configurable: true,
        value: 4000,
      });
      const origRect = Reflect.get(
        dom.window.HTMLElement.prototype,
        'getBoundingClientRect',
      );
      Reflect.set(
        dom.window.HTMLElement.prototype,
        'getBoundingClientRect',
        function (this: HTMLElement) {
          if (this.classList.contains('diff-line')) {
            return {
              x: 0,
              y: 0,
              left: 0,
              top: 0,
              right: 400,
              bottom: 20,
              width: 400,
              height: 20,
              toJSON: () => ({}),
            };
          }
          return typeof origRect === 'function'
            ? Reflect.apply(origRect, this, [])
            : {
                x: 0,
                y: 0,
                left: 0,
                top: 0,
                right: 0,
                bottom: 0,
                width: 0,
                height: 0,
                toJSON: () => ({}),
              };
        },
      );
      Reflect.set(
        dom.window.HTMLElement.prototype,
        'scrollTo',
        function (
          this: HTMLElement,
          first: ScrollToOptions | number,
          second?: number,
        ) {
          if (typeof first === 'number') {
            this.scrollTop = second ?? 0;
          } else if (first.top !== undefined) {
            this.scrollTop = first.top;
          }
        },
      );
      const { createRoot } = await import('react-dom/client');
      const main = doc.querySelector('main');
      assert.ok(main);
      const root = createRoot(main);
      try {
        const longText = 'x'.repeat(60);
        const contextLines = Array.from({ length: 20 }, (_, i) => ({
          kind: 'context' as const,
          oldNumber: i + 1,
          newNumber: i + 1,
          text: i === 0 ? longText : `ctx ${i}`,
        }));
        const fileWithChange = {
          path: 'a.txt',
          binary: false,
          hunks: [
            {
              lines: [
                ...contextLines,
                {
                  kind: 'added' as const,
                  oldNumber: undefined,
                  newNumber: 21,
                  text: 'changed',
                },
              ],
            },
          ],
        };
        const largeCollapsedFile = {
          path: 'huge.txt',
          binary: false,
          placeholder: { lines: 30_000 },
          hunks: [],
        };
        let livePlace: DiffPlace = { ...unplaced };
        const onPlace = (change: PlaceChange) => {
          const patch =
            typeof change === 'function' ? change(livePlace) : change;
          livePlace = { ...livePlace, ...patch };
        };

        await act(async () => {
          root.render(
            <DiffView
              error={null}
              keptPlace={undefined}
              placeNow={() => undefined}
              onPlace={onPlace}
              files={[fileWithChange]}
              whole={undefined}
              origin={undefined}
              loading={false}
              diff={1}
              onLoad={noop}
              texts={new Map()}
              onLoadTexts={noop}
              matches={[]}
              current={0}
              jump={0}
              firstChange={0}
              look={{ ...diffLookOf(), sideBySide: false, wordWrap: false }}
              measures={measuresAt(10)}
              measuring={diffMeasuring}
            />,
          );
        });
        const scroller = doc.querySelector<HTMLElement>('.virtual-rows');
        assert.ok(scroller !== null);
        assert.strictEqual(scroller.scrollTop, 0);

        currentTable = cellTableModule.plainCells;
        await act(async () => {
          root.render(
            <DiffView
              error={null}
              keptPlace={undefined}
              placeNow={() => undefined}
              onPlace={onPlace}
              files={[fileWithChange]}
              whole={undefined}
              origin={undefined}
              loading={false}
              diff={1}
              onLoad={noop}
              texts={new Map()}
              onLoadTexts={noop}
              matches={[]}
              current={0}
              jump={0}
              firstChange={0}
              look={{ ...diffLookOf(), sideBySide: false, wordWrap: false }}
              measures={measuresAt(10)}
              measuring={diffMeasuring}
            />,
          );
        });
        assert.ok(
          scroller.scrollTop > 0,
          `expected firstChange scroll after table loaded, got ${scroller.scrollTop}`,
        );

        splitCodeWidth = 400;
        await act(async () => {
          root.render(
            <DiffView
              error={null}
              keptPlace={undefined}
              placeNow={() => undefined}
              onPlace={onPlace}
              files={[fileWithChange]}
              whole={undefined}
              origin={undefined}
              loading={false}
              diff={1}
              onLoad={noop}
              texts={new Map()}
              onLoadTexts={noop}
              matches={[]}
              current={0}
              jump={0}
              firstChange={undefined}
              look={{ ...diffLookOf(), sideBySide: false, wordWrap: false }}
              measures={measuresAt(10)}
              measuring={diffMeasuring}
              zoom={{ ...noZoom, scale: 1 }}
            />,
          );
        });
        const proxyBefore = doc.querySelector<HTMLElement>(
          '.scroll-proxy.horizontal .scroll-proxy-size',
        )?.style.width;
        assert.ok(proxyBefore !== undefined && proxyBefore !== '');
        splitCodeWidth = 200;
        await act(async () => {
          root.render(
            <DiffView
              error={null}
              keptPlace={undefined}
              placeNow={() => undefined}
              onPlace={onPlace}
              files={[fileWithChange]}
              whole={undefined}
              origin={undefined}
              loading={false}
              diff={1}
              onLoad={noop}
              texts={new Map()}
              onLoadTexts={noop}
              matches={[]}
              current={0}
              jump={0}
              firstChange={undefined}
              look={{ ...diffLookOf(), sideBySide: false, wordWrap: false }}
              measures={measuresAt(10)}
              measuring={diffMeasuring}
              zoom={{ ...noZoom, scale: 1.5 }}
            />,
          );
        });
        const proxyAfter = doc.querySelector<HTMLElement>(
          '.scroll-proxy.horizontal .scroll-proxy-size',
        )?.style.width;
        assert.ok(proxyAfter !== undefined && proxyAfter !== '');
        assert.ok(
          Number.parseFloat(proxyBefore) < 200 &&
            Number.parseFloat(proxyAfter) > 250,
          `expected remeasured horizontal proxy ratio after zoom, got ${proxyBefore} -> ${proxyAfter}`,
        );

        livePlace = { ...unplaced };
        await act(async () => {
          root.render(
            <DiffView
              error={null}
              keptPlace={livePlace}
              placeNow={() => livePlace}
              onPlace={onPlace}
              files={[largeCollapsedFile]}
              whole={undefined}
              origin={undefined}
              loading={false}
              diff={1}
              onLoad={noop}
              texts={new Map()}
              onLoadTexts={noop}
              matches={[{ file: 0, line: 0, start: 0, end: 3 }]}
              current={0}
              jump={1}
              firstChange={undefined}
              look={{
                ...diffLookOf(),
                sideBySide: false,
                wordWrap: false,
                wholePaths: { old: '/old/huge.txt', new: '/new/huge.txt' },
              }}
              measures={measuresAt(10)}
              measuring={diffMeasuring}
            />,
          );
        });
        assert.strictEqual(livePlace.toggled.get('huge.txt'), true);

        scroller.scrollTop = 0;
        const staleKept: DiffPlace = {
          ...unplaced,
          selected: {
            pane: 0,
            selection: {
              anchor: { start: 1, char: 0 },
              focus: { start: 1, char: 3 },
            },
            text: 'xxx',
          },
        };
        livePlace = { ...unplaced, selected: undefined };
        const keptSelectionSeen: unknown[] = [];
        await act(async () => {
          root.render(
            <DiffView
              key="kept"
              error={null}
              keptPlace={staleKept}
              placeNow={() => livePlace}
              onPlace={(change) => {
                const patch =
                  typeof change === 'function' ? change(livePlace) : change;
                if ('selected' in patch) {
                  keptSelectionSeen.push(patch.selected);
                }
                onPlace(change);
              }}
              files={[fileWithChange]}
              whole={undefined}
              origin={undefined}
              loading={false}
              diff={1}
              onLoad={noop}
              texts={new Map()}
              onLoadTexts={noop}
              matches={[]}
              current={0}
              jump={0}
              firstChange={undefined}
              look={{
                ...diffLookOf(),
                sideBySide: false,
                wordWrap: false,
                wholePaths: { old: '/a.txt', new: '/a.txt' },
              }}
              measures={measuresAt(10)}
              measuring={diffMeasuring}
            />,
          );
        });
        const host = doc.querySelector<HTMLElement>('.diff-cells');
        assert.ok(host !== null);
        const rowsBeforeZoom = host.seenRows?.() ?? [];
        assert.ok(rowsBeforeZoom.length > 0);
        assert.strictEqual(
          rowsBeforeZoom.some((each) => each.selected !== undefined),
          false,
        );
        await act(async () => {
          root.render(
            <DiffView
              key="kept"
              error={null}
              keptPlace={staleKept}
              placeNow={() => livePlace}
              onPlace={onPlace}
              files={[fileWithChange]}
              whole={undefined}
              origin={undefined}
              loading={false}
              diff={1}
              onLoad={noop}
              texts={new Map()}
              onLoadTexts={noop}
              matches={[]}
              current={0}
              jump={0}
              firstChange={undefined}
              look={{
                ...diffLookOf(),
                sideBySide: false,
                wordWrap: false,
                wholePaths: { old: '/a.txt', new: '/a.txt' },
              }}
              measures={measuresAt(12)}
              measuring={diffMeasuring}
            />,
          );
        });
        const rowsAfterZoom = host.seenRows?.() ?? [];
        assert.ok(rowsAfterZoom.length > 0);
        assert.strictEqual(
          rowsAfterZoom.some((each) => each.selected !== undefined),
          false,
        );
        assert.deepStrictEqual(keptSelectionSeen, []);

        livePlace = {
          ...unplaced,
          selected: {
            pane: 0,
            selection: {
              anchor: { start: 1, char: 0 },
              focus: { start: 1, char: 5 },
            },
            text: 'xxxxx',
          },
        };
        await act(async () => {
          root.render(
            <DiffView
              key="kept"
              error={null}
              keptPlace={staleKept}
              placeNow={() => livePlace}
              onPlace={onPlace}
              files={[fileWithChange]}
              whole={undefined}
              origin={undefined}
              loading={false}
              diff={1}
              onLoad={noop}
              texts={new Map()}
              onLoadTexts={noop}
              matches={[]}
              current={0}
              jump={0}
              firstChange={undefined}
              look={{
                ...diffLookOf(),
                sideBySide: false,
                wordWrap: false,
                wholePaths: { old: '/a.txt', new: '/a.txt' },
              }}
              measures={measuresAt(14)}
              measuring={diffMeasuring}
            />,
          );
        });
        const rowsAfterLiveZoom = host.seenRows?.() ?? [];
        assert.strictEqual(
          rowsAfterLiveZoom.some(
            (each) => each.selected?.from === 0 && each.selected?.to === 5,
          ),
          true,
        );

        splitCodeWidth = 400;
        const loadingSideways: number[] = [];
        livePlace = { ...unplaced, sideways: 180 };
        await act(async () => {
          root.render(
            <DiffView
              key="loading-sideways"
              error={null}
              keptPlace={livePlace}
              placeNow={() => livePlace}
              onPlace={(change) => {
                const patch =
                  typeof change === 'function' ? change(livePlace) : change;
                if (patch.sideways !== undefined) {
                  loadingSideways.push(patch.sideways);
                }
                onPlace(change);
              }}
              files={[]}
              whole={undefined}
              origin={undefined}
              loading={true}
              diff={2}
              onLoad={noop}
              texts={new Map()}
              onLoadTexts={noop}
              matches={[]}
              current={0}
              jump={0}
              firstChange={undefined}
              look={{ ...diffLookOf(), sideBySide: false, wordWrap: false }}
              measures={measuresAt(10)}
              measuring={diffMeasuring}
            />,
          );
        });
        assert.deepStrictEqual(loadingSideways, []);
        assert.strictEqual(livePlace.sideways, 180);

        const shortFile = {
          path: 'short.txt',
          binary: false,
          hunks: [
            {
              lines: [
                {
                  kind: 'context' as const,
                  oldNumber: 1,
                  newNumber: 1,
                  text: 'short',
                },
              ],
            },
          ],
        };
        const restoredSideways: number[] = [];
        livePlace = { ...unplaced, sideways: 300 };
        await act(async () => {
          root.render(
            <DiffView
              key="clamped-restore"
              error={null}
              keptPlace={livePlace}
              placeNow={() => livePlace}
              onPlace={(change) => {
                const patch =
                  typeof change === 'function' ? change(livePlace) : change;
                if (patch.sideways !== undefined) {
                  restoredSideways.push(patch.sideways);
                }
                onPlace(change);
              }}
              files={[shortFile]}
              whole={undefined}
              origin={undefined}
              loading={false}
              diff={3}
              onLoad={noop}
              texts={new Map()}
              onLoadTexts={noop}
              matches={[]}
              current={0}
              jump={0}
              firstChange={undefined}
              look={{ ...diffLookOf(), sideBySide: false, wordWrap: false }}
              measures={measuresAt(10)}
              measuring={diffMeasuring}
            />,
          );
        });
        assert.strictEqual(livePlace.sideways, 0);
        assert.deepStrictEqual(restoredSideways.at(-1), 0);
      } finally {
        await act(async () => {
          root.unmount();
        });
      }
    } finally {
      for (const [name, descriptor] of Object.entries(saved)) {
        if (descriptor === undefined) {
          Reflect.deleteProperty(globalThis, name);
        } else {
          Object.defineProperty(globalThis, name, descriptor);
        }
      }
      dom.window.close();
    }
  });
});
