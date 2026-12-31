import * as assert from 'node:assert';
import { JSDOM } from 'jsdom';
import { act } from 'react';
import { afterEach, suite, test, vi } from 'vitest';
import type { KeptText } from '../../../../../components/cells/page/cellView';
import * as gpuDeviceModule from '../../../../../components/cells/page/gpuDevice';
import { PagedByteBody } from '../../../../../components/viewer/page/pagedHexBody';
import { PagedTextBody } from '../../../../../components/viewer/page/pagedTextBody';
import type {
  PagedBytesCache,
  PagedRowsCache,
} from '../../../../../components/viewer/page/pagedTypes';
import { plainCells } from '../../../../../lib/page/cellTable';
import { defaultScrolling } from '../../../../../lib/page/scrollSettings';
import { noZoom } from '../../../../../lib/page/zoom';
import { noop } from '../../../../helpers/fixtures';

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

vi.mock('../../../../../components/cells/page/cellFont', () => ({
  useCellFont: () => ({
    font: { char: 8, family: 'monospace', spacing: 0 },
    onFont: noop,
    table: plainCells,
    widths: {
      advance: 8,
      char: 8,
      tabSize: 4,
      columnsOf: (text: string) => text.length,
      widthOf: (text: string) => text.length * 8,
    },
    dotLook: undefined,
  }),
}));

const noListen = () => () => undefined;
const noReadWhole = () => () => undefined;

async function withGpuDom(
  run: (dom: JSDOM, host: HTMLElement) => Promise<void>,
): Promise<void> {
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
    ResizeObserver: class {
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    },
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
    vi.spyOn(gpuDeviceModule, 'gpuDevice').mockReturnValue(fakeGpuDevice());
    const main = doc.querySelector<HTMLElement>('main');
    assert.ok(main !== null);
    await run(dom, main);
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
}

suite(
  'Paged viewer selection isolation across tabs and version reloads',
  () => {
    afterEach(() => {
      vi.restoreAllMocks();
    });

    test('restores per-tab kept selection without erasing it or leaking previous tab selections across switches', async () => {
      await withGpuDom(async (dom, host) => {
        const { createRoot } = await import('react-dom/client');
        const root = createRoot(host);
        try {
          const savedByTab = new Map<string, KeptText | undefined>([
            [
              'tab-1',
              {
                selection: {
                  anchor: { start: 0, char: 0 },
                  focus: { start: 0, char: 5 },
                },
                text: 'alpha',
              },
            ],
            [
              'tab-2',
              {
                selection: {
                  anchor: { start: 0, char: 0 },
                  focus: { start: 0, char: 4 },
                },
                text: 'beta',
              },
            ],
          ]);
          const erased: string[] = [];
          const renderText = (
            tab: string,
            version: string,
            rows: PagedRowsCache['rows'],
            size: number,
            allAsked = 0,
          ) =>
            act(async () => {
              root.render(
                <PagedTextBody
                  encoding="utf-8"
                  language={undefined}
                  viewing={{ tab, size, version }}
                  place={() => 0}
                  onPlace={noop}
                  zoom={noZoom}
                  scrolling={defaultScrolling}
                  wordWrap={false}
                  showWhitespace={false}
                  highlightOccurrences={true}
                  allAsked={allAsked}
                  sidewaysAcross={0}
                  keptLeft={0}
                  onSidewaysChange={noop}
                  keptRows={{
                    encoding: 'utf-8',
                    version,
                    rows,
                    top: { index: 0, from: 0 },
                  }}
                  keepRows={noop}
                  keptText={undefined}
                  keepText={noop}
                  keptColors={undefined}
                  keepColors={noop}
                  readWholeText={noReadWhole}
                  keptSelection={savedByTab.get(tab)}
                  onKeptSelection={(kept) => {
                    if (kept === undefined) {
                      erased.push(tab);
                    }
                    savedByTab.set(tab, kept);
                  }}
                  post={noop}
                  listen={noListen}
                  copyWhole={noop}
                />,
              );
            });

          const seen = () =>
            dom.window.document
              .querySelector<HTMLElement>('.cell-rows')
              ?.seenRows?.() ?? [];

          await renderText(
            'tab-1',
            'v1',
            [{ start: 0, end: 11, text: 'alpha alpha' }],
            11,
          );
          assert.deepStrictEqual(seen()[0]?.selected, { from: 0, to: 5 });

          await renderText(
            'tab-2',
            'v1',
            [{ start: 0, end: 9, text: 'beta beta' }],
            9,
          );
          assert.deepStrictEqual(erased, []);
          assert.deepStrictEqual(seen()[0]?.selected, { from: 0, to: 4 });
          assert.strictEqual(savedByTab.get('tab-2')?.text, 'beta');

          await renderText(
            'tab-2',
            'v2',
            [{ start: 0, end: 9, text: 'beta beta' }],
            20,
          );
          assert.deepStrictEqual(seen()[0]?.selected, { from: 0, to: 4 });

          await renderText(
            'tab-2',
            'v3',
            [{ start: 100, end: 110, text: 'later line' }],
            200,
          );
          assert.strictEqual(seen()[0]?.selected, undefined);
          assert.deepStrictEqual(erased, ['tab-2']);

          await renderText(
            'tab-2',
            'v3',
            [{ start: 0, end: 9, text: 'beta beta' }],
            200,
          );
          assert.strictEqual(seen()[0]?.selected, undefined);

          savedByTab.set('tab-2', {
            selection: {
              anchor: { start: 0, char: 0 },
              focus: { start: 0, char: 4 },
            },
            text: 'beta',
          });
          await renderText(
            'tab-2',
            'v4',
            [{ start: 0, end: 9, text: 'beta beta' }],
            9,
          );
          assert.deepStrictEqual(seen()[0]?.selected, { from: 0, to: 4 });

          await renderText(
            'tab-2',
            'v5',
            [{ start: 0, end: 11, text: 'gamma gamma' }],
            11,
          );
          assert.strictEqual(seen()[0]?.selected, undefined);
          assert.strictEqual(savedByTab.get('tab-2'), undefined);

          await renderText(
            'tab-2',
            'v5',
            [{ start: 100, end: 110, text: 'later line' }],
            200,
            1,
          );
          assert.ok(seen()[0]?.selected !== undefined);

          await renderText(
            'tab-2',
            'v6',
            [{ start: 100, end: 110, text: 'later line' }],
            200,
            1,
          );
          assert.strictEqual(seen()[0]?.selected, undefined);

          const hexSaved = new Map<string, KeptText | undefined>([
            [
              'hex-1:hex 16',
              {
                selection: {
                  anchor: { start: 0, char: 11 },
                  focus: { start: 0, char: 16 },
                },
                text: '41 42 ',
              },
            ],
            [
              'hex-2:hex 16',
              {
                selection: {
                  anchor: { start: 0, char: 11 },
                  focus: { start: 0, char: 13 },
                },
                text: '5A ',
              },
            ],
          ]);
          const hexErased: string[] = [];
          const renderHex = (tab: string, bytes: PagedBytesCache) =>
            act(async () => {
              root.render(
                <PagedByteBody
                  layout="hex"
                  viewing={{
                    tab,
                    size: bytes.data.length,
                    ...(bytes.version !== undefined && {
                      version: bytes.version,
                    }),
                  }}
                  onPlace={noop}
                  zoom={noZoom}
                  scrolling={defaultScrolling}
                  showWhitespace={false}
                  highlightOccurrences={true}
                  allAsked={0}
                  topByte={0}
                  placeOf={() => 0}
                  setTopByte={noop}
                  keptLeft={0}
                  onSidewaysChange={noop}
                  bytes={bytes}
                  setBytes={noop}
                  selectionFor={(bodyKey) => hexSaved.get(`${tab}:${bodyKey}`)}
                  onSelectionChange={(bodyKey, kept) => {
                    if (kept === undefined) {
                      hexErased.push(`${tab}:${bodyKey}`);
                    }
                    hexSaved.set(`${tab}:${bodyKey}`, kept);
                  }}
                  post={noop}
                  listen={noListen}
                  copyWhole={noop}
                />,
              );
            });

          await renderHex('hex-1', {
            version: 'v1',
            start: 0,
            data: [0x41, 0x42, 0x43],
            asked: 3,
          });
          assert.deepStrictEqual(seen()[0]?.selected, { from: 11, to: 16 });

          await renderHex('hex-2', {
            version: 'v1',
            start: 0,
            data: [0x5a, 0x59, 0x58],
            asked: 3,
          });
          assert.deepStrictEqual(hexErased, []);
          assert.deepStrictEqual(seen()[0]?.selected, { from: 11, to: 13 });
          assert.strictEqual(hexSaved.get('hex-2:hex 16')?.text, '5A ');
        } finally {
          await act(async () => root.unmount());
        }
      });
    });
  },
);
