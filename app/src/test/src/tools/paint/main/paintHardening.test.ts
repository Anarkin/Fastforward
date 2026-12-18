import * as assert from 'node:assert';
import * as path from 'node:path';
import { afterEach, suite, test, vi } from 'vitest';
import { maxImageSize } from '../../../../../lib/shared/images';
import { plainOf } from '../../../../../lib/shared/sentences';
import { strings } from '../../../../../lib/shared/strings';
import {
  unattachedShell,
  type Notice,
  type Page,
  type Tab,
} from '../../../../../shell/main/toolContract';
import { PaintSessions } from '../../../../../tools/paint/main/sessions';
import { PaintTool } from '../../../../../tools/paint/main/tool';
import { drawFill } from '../../../../../tools/paint/page/fillDrawing';
import {
  createPaintStore,
  currentTabObjects,
  isCurrentTabDirty,
} from '../../../../../tools/paint/page/store';
import {
  canvasSizeLimit,
  clampedBlankSize,
  maxBlankPixels,
} from '../../../../../tools/paint/shared/canvas';
import { validFillRuns } from '../../../../../tools/paint/shared/fillRuns';
import {
  paintObjectsSchema,
  type BoxObject,
  type FillObject,
} from '../../../../../tools/paint/shared/objects';
import { paintedImageRoute } from '../../../../../tools/paint/shared/images';
import {
  paintToHostDecoder,
  type PaintToHost,
  type PaintToWebview,
} from '../../../../../tools/paint/shared/protocol';
import { blankBytes, pngBytes } from './paintToolFixtures';

const pngWithMetadata = Buffer.concat([
  Buffer.from(pngBytes),
  Buffer.from('tEXtAuthor\0Test', 'latin1'),
]);

const textBox: BoxObject = {
  id: 'b1',
  type: 'box',
  color: '#ff0000',
  borderWidth: 2,
  x: 10,
  y: 20,
  width: 80,
  height: 40,
  text: 'hello',
  font: 'sans',
  fontSizeEm: 2,
};

function mockFillContext() {
  const drawn = { rects: 0, bitmaps: [] as unknown[] };
  const ctx = {
    fillStyle: '',
    globalAlpha: 1,
    fillRect: () => {
      drawn.rects += 1;
    },
    drawImage: (image: unknown, x: number, y: number) => {
      drawn.bitmaps.push({ image, x, y });
    },
  };
  return { drawn, ctx };
}

function busyFill(id: string, width: number, height: number): FillObject {
  const pieces = 6_000;
  return {
    id,
    type: 'fill',
    color: '#ff0000',
    x: 0,
    y: 0,
    width,
    height,
    runs: Uint8Array.from({ length: pieces * 4 }, (_, at) =>
      at % 4 === 1 ? 0 : at % 4 === 3 ? 255 : 1,
    ),
  };
}

suite('Paint hardening regressions', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  test('enforces total pixel cap on sizeBlank protocol and clampedBlankSize', () => {
    assert.strictEqual(
      paintToHostDecoder.decode({
        type: 'sizeBlank',
        tab: 't1',
        width: 8192,
        height: 8192,
      }),
      undefined,
    );
    assert.deepStrictEqual(
      paintToHostDecoder.decode({
        type: 'sizeBlank',
        tab: 't1',
        width: 801,
        height: 8192,
      }),
      { type: 'sizeBlank', tab: 't1', width: 801, height: 8192 },
    );
    assert.deepStrictEqual(
      paintToHostDecoder.decode({
        type: 'sizeBlank',
        tab: 't1',
        width: 7680,
        height: 4320,
      }),
      { type: 'sizeBlank', tab: 't1', width: 7680, height: 4320 },
    );

    assert.deepStrictEqual(clampedBlankSize({ width: 0, height: 0 }), {
      width: 1280,
      height: 720,
    });
    assert.deepStrictEqual(
      clampedBlankSize({ width: Number.NaN, height: 500 }),
      {
        width: 1280,
        height: 720,
      },
    );
    assert.deepStrictEqual(clampedBlankSize({ width: -10, height: 100 }), {
      width: 1280,
      height: 720,
    });
    const scaled = clampedBlankSize({ width: 10_000, height: 10_000 });
    assert.ok(scaled.width >= 1 && scaled.width <= canvasSizeLimit);
    assert.ok(scaled.height >= 1 && scaled.height <= canvasSizeLimit);
    assert.ok(scaled.width * scaled.height <= maxBlankPixels);
    assert.deepStrictEqual(clampedBlankSize({ width: 7680, height: 4320 }), {
      width: 7680,
      height: 4320,
    });
  });

  test('never lets names() or another window steal an opening capture', async () => {
    const captureBytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 42]);
    const pageA: Page = { disposed: false, post: () => undefined };
    const pageB: Page = { disposed: false, post: () => undefined };
    const existingTab: Tab = { id: 'existing', tool: 'paint' };
    const tabsByPage = new Map<Page, Tab[]>([
      [pageA, [existingTab]],
      [pageB, []],
    ]);
    let nextId = 1;
    let releaseOpenA: (() => void) | undefined;
    const openStarted = Promise.withResolvers<void>();

    const tool = new PaintTool({
      realSize: () => false,
      saveRealSize: () => Promise.resolve(),
      saveFolder: () => path.resolve('/downloads'),
      saveFile: () => Promise.resolve(),
      blankImage: () => blankBytes,
      now: () => new Date(2026, 0, 12, 19, 57, 52),
    });

    tool.attach({
      ...unattachedShell,
      page: () => pageA,
      pages: () => [pageA, pageB],
      tabs: () => [
        ...(tabsByPage.get(pageA) ?? []),
        ...(tabsByPage.get(pageB) ?? []),
      ],
      tabsOf: (page) => tabsByPage.get(page) ?? [],
      holds: (page, tabId) =>
        (tabsByPage.get(page) ?? []).some((each) => each.id === tabId),
      open: async (on, openedTool, roots) => {
        for (const root of roots) {
          if (on === pageA) {
            openStarted.resolve();
            await new Promise<void>((resolve) => {
              releaseOpenA = resolve;
            });
          }
          const created: Tab = {
            id: `t${nextId++}`,
            tool: openedTool,
            ...(root !== undefined && { root }),
          };
          tabsByPage.set(on, [...(tabsByPage.get(on) ?? []), created]);
          await tool.show(on, created);
        }
      },
    });

    const openingCapture = tool.openCapture(captureBytes);
    await openStarted.promise;

    const namesDuringOpen = tool.names([existingTab]);
    assert.strictEqual(namesDuringOpen.get('existing')?.unsaved, undefined);

    const rogueTab: Tab = { id: 'rogue', tool: 'paint' };
    tabsByPage.set(pageB, [rogueTab]);
    await tool.show(pageB, rogueTab);
    assert.strictEqual(tool.unsaved.has(rogueTab), false);
    assert.strictEqual(tool.unsaved.has(existingTab), false);

    releaseOpenA?.();
    await openingCapture;

    const createdOnA = (tabsByPage.get(pageA) ?? []).find(
      (each) => each.id !== 'existing',
    );
    assert.ok(createdOnA !== undefined);
    assert.strictEqual(tool.unsaved.has(createdOnA), true);
    assert.strictEqual(tool.unsaved.has(rogueTab), false);
    assert.strictEqual(tool.unsaved.has(existingTab), false);
  });

  test('breaks nudge merge on save so undoing post-save nudges lands back on the saved revision', () => {
    const posted: PaintToHost[] = [];
    const store = createPaintStore((msg) => posted.push(msg));
    store.getState().receive({
      type: 'show',
      tab: 't1',
      file: '/photos/a.png',
    });
    store.getState().receive({
      type: 'painting',
      tab: 't1',
      file: '/photos/a.png',
      size: 100,
      version: 'v1:0',
      objects: [textBox],
      revision: 1,
      savedRevision: 1,
    });
    store.getState().selectObject('b1');
    assert.strictEqual(store.getState().nudgeSelected(5, 0), true);
    const savedRevision = store.getState().tabs.get('t1')?.history
      ?.present.revision;
    assert.ok(savedRevision !== undefined);
    store.getState().receive({
      type: 'saved',
      tab: 't1',
      savedRevision,
      size: 120,
    });
    assert.strictEqual(isCurrentTabDirty(store.getState()), false);

    assert.strictEqual(store.getState().nudgeSelected(5, 0), true);
    assert.strictEqual(isCurrentTabDirty(store.getState()), true);
    assert.strictEqual(currentTabObjects(store.getState())[0]?.x, 20);

    assert.strictEqual(store.getState().undo(), true);
    assert.strictEqual(currentTabObjects(store.getState())[0]?.x, 15);
    assert.strictEqual(isCurrentTabDirty(store.getState()), false);
  });

  test('flushes active text edits on releaseTab and accepts syncObjects while shell is releasing the tab', async () => {
    const posted: PaintToHost[] = [];
    const store = createPaintStore((msg) => posted.push(msg));
    store.getState().receive({
      type: 'show',
      tab: 't1',
      file: '/photos/a.png',
    });
    store.getState().receive({
      type: 'painting',
      tab: 't1',
      file: '/photos/a.png',
      size: 100,
      version: 'v1:0',
      objects: [textBox],
      revision: 1,
      savedRevision: 1,
    });
    store.getState().beginEditText('b1');
    store.getState().updateEditingText('b1', 'updated text');
    posted.length = 0;

    store.getState().releaseTab('t1');
    const flushed = posted.find((each) => each.type === 'syncObjects');
    assert.ok(flushed !== undefined && flushed.type === 'syncObjects');
    assert.strictEqual(
      flushed.objects[0]?.type === 'box' ? flushed.objects[0].text : undefined,
      'updated text',
    );

    const page: Page = { disposed: false, post: () => undefined };
    const tab: Tab = {
      id: 't1',
      tool: 'paint',
      root: path.resolve('/photos/a.png'),
    };
    let releasing = false;
    const tool = new PaintTool({
      realSize: () => false,
      saveRealSize: () => Promise.resolve(),
      saveFolder: () => path.resolve('/downloads'),
      saveFile: () => Promise.resolve(),
      readFile: () => Promise.resolve(Buffer.from(pngBytes)),
      statFile: () =>
        Promise.resolve({
          isFile: true,
          size: pngBytes.byteLength,
          version: 'v1',
        }),
    });
    tool.attach({
      ...unattachedShell,
      page: () => page,
      pages: () => [page],
      tabs: () => [tab],
      holds: () => false,
      releasing: (_on, tabId) => releasing && tabId === 't1',
    });

    await tool.receive(page, flushed);
    assert.strictEqual(tool.unsaved.has(tab), false);

    releasing = true;
    await tool.receive(page, flushed);
    assert.strictEqual(tool.unsaved.has(tab), true);
  });

  test('evicts unreferenced deleted image assets under cap while preserving live scene assets', () => {
    const sessions = new PaintSessions();
    const session = sessions.ensure('t1');
    const liveId = sessions.addAsset(
      't1',
      new Uint8Array([1, 2, 3, 4]),
      'd-live',
    );
    assert.ok(liveId !== undefined);
    session.objects = [
      {
        id: 'img1',
        type: 'image',
        assetId: liveId,
        x: 0,
        y: 0,
        width: 10,
        height: 10,
      },
    ];
    for (let i = 0; i < 63; i += 1) {
      const id = sessions.addAsset(
        't1',
        new Uint8Array([i + 10, i + 20, i + 30]),
        `d-${i}`,
      );
      assert.ok(id !== undefined);
    }
    assert.strictEqual(session.assets.size, 64);

    const addedAfterCap = sessions.addAsset(
      't1',
      new Uint8Array([250, 251, 252]),
      'd-after',
    );
    assert.ok(addedAfterCap !== undefined);
    assert.ok(session.assets.has(liveId));
    assert.strictEqual(session.assets.size, 64);

    session.objects = [...session.assets.keys()].map((assetId, idx) => ({
      id: `live-${idx}`,
      type: 'image',
      assetId,
      x: 0,
      y: 0,
      width: 10,
      height: 10,
    }));
    assert.strictEqual(
      sessions.addAsset('t1', new Uint8Array([200, 201, 202]), 'd-full'),
      undefined,
    );
  });

  test('reports metadata loss only after saveFile succeeds and warns when disk change prevents re-reading metadata', async () => {
    const source = path.resolve('/photos/meta.png');
    const notices: Notice[] = [];
    const sent: PaintToWebview[] = [];
    const page: Page = {
      disposed: false,
      post: (msg) => {
        if (msg.type === 'tool' && msg.tool === 'paint') {
          sent.push(msg.message);
        }
      },
    };
    const tab: Tab = { id: 't1', tool: 'paint', root: source };
    const version = 'v1';
    let failSave = true;
    const tool = new PaintTool({
      realSize: () => false,
      saveRealSize: () => Promise.resolve(),
      saveFolder: () => path.resolve('/downloads'),
      saveFile: () =>
        failSave ? Promise.reject(new Error('disk full')) : Promise.resolve(),
      readFile: () => Promise.resolve(pngWithMetadata),
      statFile: () =>
        Promise.resolve({
          isFile: true,
          size: pngWithMetadata.byteLength,
          version,
        }),
      withMetadataOf: () => Promise.reject(new Error('exif failed')),
    });
    tool.attach({
      ...unattachedShell,
      page: () => page,
      pages: () => [page],
      tabs: () => [tab],
      holds: () => true,
      notice: (_on, notice) => notices.push(notice),
    });

    await tool.show(page, tab);
    const served = await tool.image(
      new URL(`app://app${paintedImageRoute}?tab=t1&v=v1`),
    );
    assert.strictEqual(served.status, 200);
    await tool.receive(page, {
      type: 'syncObjects',
      tab: 't1',
      objects: [textBox],
      revision: 1,
    });

    await tool.receive(page, {
      type: 'save',
      tab: 't1',
      bytes: pngBytes,
      revision: 1,
    });
    assert.strictEqual(
      notices.some(
        (each) =>
          plainOf(each.message) ===
          plainOf(strings.paint.metadataLost(source, 'exif failed')),
      ),
      false,
    );

    notices.length = 0;
    failSave = false;
    await tool.receive(page, {
      type: 'save',
      tab: 't1',
      bytes: pngBytes,
      revision: 1,
    });
    assert.ok(
      notices.some(
        (each) =>
          plainOf(each.message) ===
          plainOf(strings.paint.metadataLost(source, 'exif failed')),
      ),
    );

    const sourceA = path.resolve('/photos/evicted.png');
    const sourceB = path.resolve('/photos/giant.png');
    const tabA: Tab = { id: 'ta', tool: 'paint', root: sourceA };
    const tabB: Tab = { id: 'tb', tool: 'paint', root: sourceB };
    const giantPng = Buffer.allocUnsafe(maxImageSize);
    giantPng.set(pngBytes, 0);
    const smallMeta = Buffer.concat([
      Buffer.from(pngBytes),
      Buffer.from('tEXtAuthor\0Test', 'latin1'),
    ]);
    let versionA = 'va1';
    const evictedNotices: Notice[] = [];
    const evictedTool = new PaintTool({
      realSize: () => false,
      saveRealSize: () => Promise.resolve(),
      saveFolder: () => path.resolve('/downloads'),
      saveFile: () => Promise.resolve(),
      readFile: (file) =>
        Promise.resolve(file === sourceA ? smallMeta : giantPng),
      statFile: (file) =>
        Promise.resolve({
          isFile: true,
          size: file === sourceA ? smallMeta.byteLength : giantPng.byteLength,
          version: file === sourceA ? versionA : 'vb1',
        }),
      withMetadataOf: (_orig, rendered) => Promise.resolve(rendered),
    });
    evictedTool.attach({
      ...unattachedShell,
      page: () => page,
      pages: () => [page],
      tabs: () => [tabA, tabB],
      holds: () => true,
      notice: (_on, notice) => evictedNotices.push(notice),
    });

    await evictedTool.show(page, tabA);
    assert.strictEqual(
      (
        await evictedTool.image(
          new URL(`app://app${paintedImageRoute}?tab=ta&v=va1`),
        )
      ).status,
      200,
    );
    await evictedTool.show(page, tabB);
    assert.strictEqual(
      (
        await evictedTool.image(
          new URL(`app://app${paintedImageRoute}?tab=tb&v=vb1`),
        )
      ).status,
      200,
    );
    await evictedTool.show(page, tabA);
    await evictedTool.receive(page, {
      type: 'syncObjects',
      tab: 'ta',
      objects: [textBox],
      revision: 1,
    });
    versionA = 'va2';
    await evictedTool.receive(page, {
      type: 'save',
      tab: 'ta',
      bytes: pngBytes,
      revision: 1,
      overwrite: true,
    });
    assert.ok(
      evictedNotices.some(
        (each) =>
          plainOf(each.message) ===
          plainOf(
            strings.paint.metadataLost(
              sourceA,
              strings.paint.metadataChangedOnDisk,
            ),
          ),
      ),
    );
  });

  test('validates fill runs bounds and enforces cross-tab fill run budget', async () => {
    assert.strictEqual(validFillRuns(2, 2, new Uint8Array([4, 255])), true);
    assert.strictEqual(validFillRuns(2, 2, new Uint8Array([5, 255])), false);
    assert.strictEqual(validFillRuns(2, 2, new Uint8Array([0, 255])), false);
    assert.strictEqual(validFillRuns(2, 2, new Uint8Array([1])), false);
    assert.strictEqual(
      validFillRuns(
        2,
        2,
        new Uint8Array([0x81, 0x81, 0x81, 0x81, 0x81, 0x01, 255]),
      ),
      false,
    );
    assert.strictEqual(
      validFillRuns(10_000, 10_000, new Uint8Array([1, 255])),
      false,
    );
    assert.strictEqual(
      paintObjectsSchema.decode([
        {
          id: 'f1',
          type: 'fill',
          color: '#ff0000',
          x: 0,
          y: 0,
          width: 2,
          height: 2,
          runs: new Uint8Array([5, 255]),
        },
      ]),
      undefined,
    );

    const sessions = new PaintSessions();
    const hugeRuns = new Uint8Array(64 * 1024 * 1024);
    const fill: FillObject = {
      id: 'f-big',
      type: 'fill',
      color: '#ff0000',
      x: 0,
      y: 0,
      width: 100,
      height: 100,
      runs: hugeRuns,
    };
    sessions.ensure('t1').objects = [fill];
    sessions.ensure('t2').objects = [fill];
    assert.strictEqual(sessions.withinRunBudget('t3', [fill]), false);
    assert.strictEqual(sessions.withinRunBudget('t1', [fill]), true);

    const source = path.resolve('/photos/budget.png');
    const sent: PaintToWebview[] = [];
    const notices: Notice[] = [];
    const page: Page = {
      disposed: false,
      post: (msg) => {
        if (msg.type === 'tool' && msg.tool === 'paint') {
          sent.push(msg.message);
        }
      },
    };
    const t1: Tab = { id: 't1', tool: 'paint', root: source };
    const t2: Tab = { id: 't2', tool: 'paint', root: source };
    const t3: Tab = { id: 't3', tool: 'paint', root: source };
    const validHugeRuns = new Uint8Array(64 * 1024 * 1024);
    for (let i = 0; i < validHugeRuns.length; i += 2) {
      validHugeRuns[i] = 1;
      validHugeRuns[i + 1] = 255;
    }
    const validBigFill: FillObject = {
      id: 'f-ok',
      type: 'fill',
      color: '#ff0000',
      x: 0,
      y: 0,
      width: 8192,
      height: 8192,
      runs: validHugeRuns,
    };
    const tool = new PaintTool({
      realSize: () => false,
      saveRealSize: () => Promise.resolve(),
      saveFolder: () => path.resolve('/downloads'),
      saveFile: () => Promise.resolve(),
      readFile: () => Promise.resolve(Buffer.from(pngBytes)),
      statFile: () =>
        Promise.resolve({
          isFile: true,
          size: pngBytes.byteLength,
          version: 'v1',
        }),
    });
    tool.attach({
      ...unattachedShell,
      page: () => page,
      pages: () => [page],
      tabs: () => [t1, t2, t3],
      holds: () => true,
      notice: (_on, notice) => notices.push(notice),
    });

    await tool.receive(page, {
      type: 'syncObjects',
      tab: 't1',
      objects: [validBigFill],
      revision: 1,
    });
    await tool.receive(page, {
      type: 'syncObjects',
      tab: 't2',
      objects: [validBigFill],
      revision: 1,
    });
    await tool.show(page, t3);
    sent.length = 0;
    await tool.receive(page, {
      type: 'syncObjects',
      tab: 't3',
      objects: [validBigFill],
      revision: 1,
    });
    assert.strictEqual(
      notices.some(
        (each) => plainOf(each.message) === plainOf(strings.paint.limitReached),
      ),
      true,
    );
    const resynced = sent.find(
      (each): each is Extract<PaintToWebview, { readonly type: 'painting' }> =>
        each.type === 'painting',
    );
    assert.ok(resynced !== undefined && resynced.version !== undefined);
    assert.strictEqual(resynced.reset, true);
    assert.deepStrictEqual(resynced.objects, []);
    assert.strictEqual(resynced.revision, 0);

    const store = createPaintStore(() => undefined);
    store.getState().receive({ type: 'show', tab: 't3', file: source });
    store.getState().receive({
      type: 'painting',
      tab: 't3',
      file: source,
      size: pngBytes.byteLength,
      version: resynced.version,
      objects: [],
      revision: 0,
      savedRevision: 0,
    });
    store.getState().addObject(textBox);
    assert.strictEqual(currentTabObjects(store.getState()).length, 1);
    store.getState().receive(resynced);
    assert.deepStrictEqual(currentTabObjects(store.getState()), []);
    assert.strictEqual(isCurrentTabDirty(store.getState()), false);
  });

  test('recomputes fill bitmap on dimension change and bounds cross-fill bitmap memory', () => {
    const canvases: { width: number; height: number }[] = [];
    vi.stubGlobal('document', {
      createElement: () => {
        const own = mockFillContext();
        const canvas = { width: 0, height: 0, getContext: () => own.ctx };
        canvases.push(canvas);
        return canvas;
      },
    });

    const shared = busyFill('f-shared', 1200, 10);
    const { ctx } = mockFillContext();
    drawFill(ctx, shared);
    drawFill(ctx, { ...shared, width: 600, height: 20 });
    assert.strictEqual(canvases.length, 2);
    assert.deepStrictEqual(
      canvases.map(({ width, height }) => [width, height]),
      [
        [0, 0],
        [600, 20],
      ],
    );

    canvases.length = 0;
    const fillA = busyFill('f-a', 4000, 2500);
    const fillB = busyFill('f-b', 4000, 2500);
    const fillC = busyFill('f-c', 4000, 2500);
    const fillD = busyFill('f-d', 4000, 2500);
    drawFill(ctx, fillA);
    drawFill(ctx, fillB);
    drawFill(ctx, fillC);
    drawFill(ctx, fillD);
    assert.strictEqual(canvases.length, 4);
    assert.deepStrictEqual(
      canvases.map(({ width, height }) => [width, height]),
      [
        [0, 0],
        [4000, 2500],
        [4000, 2500],
        [4000, 2500],
      ],
    );
  });
});
