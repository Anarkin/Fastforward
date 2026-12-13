import * as assert from 'node:assert';
import * as path from 'node:path';
import { suite, test } from 'vitest';
import { strings } from '../../../../../lib/shared/strings';
import {
  unattachedShell,
  type Notice,
  type Page,
  type Tab,
} from '../../../../../shell/main/toolContract';
import type { ToWebview } from '../../../../../shell/shared/protocol';
import { PaintTool } from '../../../../../tools/paint/main/tool';
import { paintedImageRoute } from '../../../../../tools/paint/shared/images';
import type { PaintToWebview } from '../../../../../tools/paint/shared/protocol';

const pngBytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);

function harness({
  saveFolder = path.resolve('/downloads'),
  now = new Date(2026, 0, 12, 19, 57, 52),
}: {
  readonly saveFolder?: string;
  readonly now?: Date;
} = {}) {
  const sent: PaintToWebview[] = [];
  const notices: Notice[] = [];
  const copied: Uint8Array[] = [];
  const saved = new Map<string, Uint8Array>();
  const disk = new Map<string, Uint8Array>();
  let clipboardImage:
    | {
        readonly bytes: Uint8Array;
        readonly width: number;
        readonly height: number;
      }
    | undefined;
  let tabs: Tab[] = [];
  let realSize = false;
  let nextId = 1;

  const page: Page = {
    disposed: false,
    post: (message: ToWebview) => {
      if (message.type === 'tool' && message.tool === 'paint') {
        sent.push(message.message);
      }
    },
  };

  const tool = new PaintTool({
    realSize: () => realSize,
    saveRealSize: (next) => {
      realSize = next;
      return Promise.resolve();
    },
    saveFolder: () => saveFolder,
    saveFile: (target, bytes) => {
      const copy = new Uint8Array(bytes);
      saved.set(target, copy);
      disk.set(target, copy);
      return Promise.resolve();
    },
    copyImage: (bytes) => {
      copied.push(new Uint8Array(bytes));
    },
    readClipboardImage: () => Promise.resolve(clipboardImage),
    ensureFolder: () => Promise.resolve(),
    readFile: (target) => {
      const found = disk.get(target);
      if (found === undefined) {
        return Promise.reject(
          Object.assign(new Error('ENOENT'), { code: 'ENOENT' }),
        );
      }
      return Promise.resolve(Buffer.from(found));
    },
    statFile: (target) => {
      const found = disk.get(target);
      if (found === undefined) {
        return Promise.reject(
          Object.assign(new Error('ENOENT'), { code: 'ENOENT' }),
        );
      }
      return Promise.resolve({
        isFile: true,
        size: found.byteLength,
        version: `1:${found.byteLength}`,
      });
    },
    exists: (target) => Promise.resolve(disk.has(target)),
    hiddenParts: () => Promise.resolve([false, false]),
    now: () => now,
  });

  tool.attach({
    ...unattachedShell,
    page: () => page,
    pages: () => [page],
    tabs: () => tabs,
    holds: (_on, tabId) => tabs.some((each) => each.id === tabId),
    open: async (_on, openedTool, roots, reuse) => {
      for (const root of roots) {
        const existing =
          reuse && root !== undefined
            ? tabs.find(
                (each) => each.tool === openedTool && each.root === root,
              )
            : undefined;
        const chosen =
          existing ??
          (() => {
            const created: Tab = {
              id: `t${nextId++}`,
              tool: openedTool,
              ...(root !== undefined && { root }),
            };
            tabs = [...tabs, created];
            return created;
          })();
        await tool.show(page, chosen);
      }
    },
    setRoot: (tabId, root) => {
      tabs = tabs.map((each) => (each.id === tabId ? { ...each, root } : each));
    },
    notice: (_on, notice) => {
      notices.push(notice);
    },
  });

  return {
    tool,
    page,
    sent,
    notices,
    copied,
    saved,
    disk,
    setClipboardImage: (next: typeof clipboardImage) => {
      clipboardImage = next;
    },
    tabs: () => tabs,
    realSize: () => realSize,
  };
}

suite('PaintTool', () => {
  test('opens supported raster files on disk, serves their image bytes, refuses unsupported formats, and saves copies into saveFolder on saveToFolder', async () => {
    const saveFolder = path.resolve('/downloads');
    const source = path.resolve('/photos/cat.png');
    const h = harness({ saveFolder });
    h.disk.set(source, pngBytes);

    await h.tool.open(h.page, [path.resolve('/photos/logo.svg')]);
    assert.strictEqual(h.tabs().length, 0);
    assert.strictEqual(h.notices.at(-1)?.level, 'error');

    await h.tool.open(h.page, [source]);
    assert.strictEqual(h.tabs().length, 1);
    const tab = h.tabs()[0];
    assert.ok(tab !== undefined);
    assert.strictEqual(h.tool.unsaved.has(tab), false);
    assert.deepStrictEqual(h.tool.names(h.tabs()).get(tab.id), {
      name: 'cat.png',
    });

    const served = await h.tool.image(
      new URL(`app://app${paintedImageRoute}?tab=${tab.id}&v=1`),
    );
    assert.strictEqual(served.status, 200);
    assert.strictEqual(served.headers.get('content-type'), 'image/png');
    assert.deepStrictEqual(
      new Uint8Array(await served.arrayBuffer()),
      pngBytes,
    );

    await h.tool.receive(h.page, { type: 'copyImage', tab: tab.id });
    assert.deepStrictEqual(h.copied, [pngBytes]);

    await h.tool.receive(h.page, { type: 'saveToFolder', tab: tab.id });
    const expectedTarget = path.join(saveFolder, '2026-01-12--19-57-52.png');
    assert.deepStrictEqual(h.saved.get(expectedTarget), pngBytes);
    assert.strictEqual(h.tabs()[0]?.root, expectedTarget);
    assert.deepStrictEqual(h.notices.at(-1), {
      level: 'info',
      message: strings.paint.savedTo(expectedTarget),
    });
  });

  test('opens an in-memory capture as an unsaved tab, serves its PNG bytes, and transitions in-place to a saved file tab with collision suffixing when saved', async () => {
    const saveFolder = path.resolve('/downloads');
    const h = harness({ saveFolder });
    const colliding = path.join(saveFolder, '2026-01-12--19-57-52.png');
    h.disk.set(colliding, new Uint8Array([1]));

    await h.tool.openCapture(pngBytes);
    const tab = h.tabs()[0];
    assert.ok(tab !== undefined);
    assert.strictEqual(tab.root, undefined);
    assert.strictEqual(h.tool.unsaved.has(tab), true);
    assert.deepStrictEqual(h.tool.names(h.tabs()).get(tab.id), {
      name: '2026-01-12--19-57-52.png',
      unsaved: true,
    });
    assert.strictEqual(h.tool.pathOf(tab), saveFolder);

    const served = await h.tool.image(
      new URL(`app://app${paintedImageRoute}?tab=${tab.id}&v=0`),
    );
    assert.strictEqual(served.status, 200);
    assert.deepStrictEqual(
      new Uint8Array(await served.arrayBuffer()),
      pngBytes,
    );

    await h.tool.receive(h.page, { type: 'copyImage', tab: tab.id });
    assert.deepStrictEqual(h.copied, [pngBytes]);

    const ok = await h.tool.unsaved.save(h.page, tab);
    assert.strictEqual(ok, true);
    const savedTarget = path.join(saveFolder, '2026-01-12--19-57-52-2.png');
    assert.deepStrictEqual(h.saved.get(savedTarget), pngBytes);
    const updated = h.tabs()[0];
    assert.ok(updated !== undefined);
    assert.strictEqual(updated.root, savedTarget);
    assert.strictEqual(h.tool.unsaved.has(updated), false);
    assert.deepStrictEqual(h.tool.names(h.tabs()).get(updated.id), {
      name: '2026-01-12--19-57-52-2.png',
    });
  });

  test('discards an unsaved capture cleanly and updates realSize across pages', async () => {
    const h = harness();
    await h.tool.openCapture(pngBytes);
    const tab = h.tabs()[0];
    assert.ok(tab !== undefined);
    assert.strictEqual(h.tool.unsaved.has(tab), true);

    h.tool.unsaved.discard(tab);
    assert.strictEqual(h.tool.unsaved.has(tab), false);

    await h.tool.receive(h.page, { type: 'setRealSize', realSize: true });
    assert.strictEqual(h.realSize(), true);
  });

  test('awaits async clipboard writes and surfaces clipboard rejections as error notices', async () => {
    const notices: Notice[] = [];
    const page: Page = {
      disposed: false,
      post: () => undefined,
    };
    let tabs: Tab[] = [];
    const saveFolder = path.resolve('/downloads');
    const now = new Date(2026, 0, 12, 19, 57, 52);
    const tool = new PaintTool({
      realSize: () => false,
      saveRealSize: () => Promise.resolve(),
      saveFolder: () => saveFolder,
      saveFile: () => Promise.resolve(),
      copyImage: () => Promise.reject(new Error('Clipboard locked')),
      hiddenParts: () => Promise.resolve([false]),
      now: () => now,
    });
    tool.attach({
      ...unattachedShell,
      page: () => page,
      pages: () => [page],
      tabs: () => tabs,
      holds: (_on, tabId) => tabs.some((each) => each.id === tabId),
      open: async (_on, openedTool) => {
        const created: Tab = { id: 'p1', tool: openedTool };
        tabs = [created];
        await tool.show(page, created);
      },
      notice: (_on, notice) => notices.push(notice),
    });

    await tool.openCapture(pngBytes);
    await tool.receive(page, { type: 'copyImage', tab: 'p1' });
    assert.deepStrictEqual(notices, [
      {
        level: 'error',
        message: strings.paint.couldNotCopy(
          path.join(saveFolder, '2026-01-12--19-57-52.png'),
          'Clipboard locked',
        ),
      },
    ]);
  });

  test('rejects IPC messages targeting non-Paint tabs, sanitizes WebP/BMP clipboard overrides, binds captures on detached opening pages, and avoids duplicate writes during concurrent save and unsaved.save', async () => {
    const saveFolder = path.resolve('/downloads');
    const viewerFile = path.resolve('/photos/other.png');
    const bmpFile = path.resolve('/photos/icon.bmp');
    const pngFile = path.resolve('/photos/photo.png');
    const copied: { bytes: Uint8Array; sanitize: boolean | undefined }[] = [];
    const saved = new Map<string, Uint8Array>();
    const disk = new Map<string, Uint8Array>([
      [viewerFile, pngBytes],
      [bmpFile, new Uint8Array([0x42, 0x4d, 1, 2])],
      [pngFile, pngBytes],
    ]);
    const page: Page = { disposed: false, post: () => undefined };
    const detached: Page = { disposed: true, post: () => undefined };
    let focusedLive: Page | undefined = page;
    let tabs: Tab[] = [
      { id: 'v1', tool: 'viewer', root: viewerFile },
      { id: 'p-bmp', tool: 'paint', root: bmpFile },
      { id: 'p-png', tool: 'paint', root: pngFile },
    ];
    let releaseFirstSave: (() => void) | undefined;
    let nextId = 1;

    const tool = new PaintTool({
      realSize: () => false,
      saveRealSize: () => Promise.resolve(),
      saveFolder: () => saveFolder,
      saveFile: async (target, bytes) => {
        if (releaseFirstSave === undefined && saved.size === 0) {
          await new Promise<void>((resolve) => {
            releaseFirstSave = resolve;
          });
        }
        saved.set(target, new Uint8Array(bytes));
        disk.set(target, new Uint8Array(bytes));
      },
      copyImage: (bytes, options) => {
        copied.push({
          bytes: new Uint8Array(bytes),
          sanitize: options?.sanitize,
        });
      },
      ensureFolder: () => Promise.resolve(),
      readFile: (target) => {
        const found = disk.get(target);
        return found === undefined
          ? Promise.reject(new Error('ENOENT'))
          : Promise.resolve(Buffer.from(found));
      },
      exists: (target) => Promise.resolve(disk.has(target)),
      now: () => new Date(2026, 0, 12, 19, 57, 52),
    });
    tool.attach({
      ...unattachedShell,
      page: () => focusedLive,
      openingPage: () => focusedLive ?? detached,
      pages: () => (focusedLive === undefined ? [] : [focusedLive]),
      tabs: () => tabs,
      holds: (_on, tabId) => tabs.some((each) => each.id === tabId),
      open: async (on, openedTool, roots) => {
        for (const root of roots) {
          const created: Tab = {
            id: `c${nextId++}`,
            tool: openedTool,
            ...(root !== undefined && { root }),
          };
          tabs = [...tabs, created];
          if (!on.disposed) {
            await tool.show(on, created);
          }
        }
      },
      setRoot: (tabId, root) => {
        tabs = tabs.map((each) =>
          each.id === tabId ? { ...each, root } : each,
        );
      },
    });

    await tool.receive(page, { type: 'saveToFolder', tab: 'v1' });
    await tool.receive(page, {
      type: 'copyImage',
      tab: 'v1',
      png: new Uint8Array([1, 2, 3]),
    });
    assert.strictEqual(tabs[0]?.root, viewerFile);
    assert.strictEqual(saved.size, 0);
    assert.strictEqual(copied.length, 0);

    const override = new Uint8Array([137, 80, 78, 71, 9, 9]);
    await tool.receive(page, {
      type: 'copyImage',
      tab: 'p-bmp',
      png: override,
    });
    await tool.receive(page, {
      type: 'copyImage',
      tab: 'p-png',
      png: override,
    });
    assert.deepStrictEqual(copied, [
      { bytes: override, sanitize: true },
      { bytes: pngBytes, sanitize: undefined },
    ]);

    focusedLive = undefined;
    await tool.openCapture(pngBytes);
    const captureTab = tabs.find((each) => each.id === 'c1');
    assert.ok(captureTab !== undefined);
    assert.strictEqual(tool.unsaved.has(captureTab), true);

    focusedLive = page;
    const firstSave = tool.receive(page, { type: 'saveToFolder', tab: 'c1' });
    const closeSave = tool.unsaved.save(page, captureTab);
    await new Promise((resolve) => setTimeout(resolve, 0));
    releaseFirstSave?.();
    await Promise.all([firstSave, closeSave]);
    assert.strictEqual(saved.size, 1);
  });

  test('syncs object edits, tracks dirty state, saves in place preserving baseBytes, handles requestRender on unsaved.save, and sanitizes edited PNG copies', async () => {
    const saveFolder = path.resolve('/downloads');
    const source = path.resolve('/photos/edit.png');
    const h = harness({ saveFolder });
    const originalBytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 1]);
    const editedBytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 9, 9]);
    const reEditedBytes = new Uint8Array([
      137, 80, 78, 71, 13, 10, 26, 10, 7, 7, 7,
    ]);
    h.disk.set(source, originalBytes);

    await h.tool.open(h.page, [source]);
    const tab = h.tabs()[0];
    assert.ok(tab !== undefined);
    assert.strictEqual(h.tool.unsaved.has(tab), false);

    const rect = {
      id: 'b1',
      type: 'box' as const,
      color: '#ff0000',
      borderWidth: 3,
      x: 5,
      y: 5,
      width: 20,
      height: 15,
      text: 'Hi',
      font: 'sans' as const,
      fontSizeEm: 2,
    };
    await h.tool.receive(h.page, {
      type: 'syncObjects',
      tab: tab.id,
      objects: [rect],
      revision: 1,
    });
    assert.strictEqual(h.tool.unsaved.has(tab), true);
    assert.deepStrictEqual(h.tool.names(h.tabs()).get(tab.id), {
      name: 'edit.png',
      unsaved: true,
    });

    await h.tool.receive(h.page, {
      type: 'copyImage',
      tab: tab.id,
      png: editedBytes,
    });
    assert.deepStrictEqual(h.copied.at(-1), editedBytes);

    await h.tool.receive(h.page, {
      type: 'save',
      tab: tab.id,
      bytes: editedBytes,
      revision: 1,
    });
    assert.deepStrictEqual(h.disk.get(source), editedBytes);
    assert.strictEqual(h.tool.unsaved.has(tab), false);
    assert.deepStrictEqual(h.sent.at(-1), {
      type: 'saved',
      tab: tab.id,
      savedRevision: 1,
      size: editedBytes.byteLength,
    });

    const servedBase = await h.tool.image(
      new URL(`app://app${paintedImageRoute}?tab=${tab.id}&v=1`),
    );
    assert.deepStrictEqual(
      new Uint8Array(await servedBase.arrayBuffer()),
      originalBytes,
    );

    await h.tool.receive(h.page, {
      type: 'syncObjects',
      tab: tab.id,
      objects: [{ ...rect, x: 8 }],
      revision: 2,
    });
    assert.strictEqual(h.tool.unsaved.has(tab), true);

    const pendingSave = h.tool.unsaved.save(h.page, tab);
    await new Promise((resolve) => setTimeout(resolve, 0));
    const renderRequest = h.sent.findLast(
      (each) => each.type === 'requestRender',
    );
    assert.ok(
      renderRequest !== undefined && renderRequest.type === 'requestRender',
    );
    assert.strictEqual(renderRequest.mimeType, 'image/png');
    await h.tool.receive(h.page, {
      type: 'rendered',
      tab: tab.id,
      requestId: renderRequest.requestId,
      bytes: reEditedBytes,
    });
    assert.strictEqual(await pendingSave, true);
    assert.deepStrictEqual(h.disk.get(source), reEditedBytes);
    assert.strictEqual(h.tool.unsaved.has(tab), false);

    await h.tool.receive(h.page, {
      type: 'syncObjects',
      tab: tab.id,
      objects: [],
      revision: 3,
    });
    assert.strictEqual(h.tool.unsaved.has(tab), true);
    assert.strictEqual(await h.tool.unsaved.save(h.page, tab), true);
    assert.deepStrictEqual(h.disk.get(source), originalBytes);
    assert.strictEqual(h.tool.unsaved.has(tab), false);
  });

  test('pastes OS clipboard images as served per-tab assets and prefers internal object duplicates until OS clipboard image changes', async () => {
    const source = path.resolve('/photos/canvas.png');
    const h = harness();
    h.disk.set(source, pngBytes);
    await h.tool.open(h.page, [source]);
    const tab = h.tabs()[0];
    assert.ok(tab !== undefined);

    const clipA = new Uint8Array([137, 80, 78, 71, 1, 2, 3, 4]);
    const clipB = new Uint8Array([137, 80, 78, 71, 9, 8, 7, 6]);
    h.setClipboardImage({ bytes: clipA, width: 32, height: 18 });

    await h.tool.receive(h.page, {
      type: 'paste',
      tab: tab.id,
      hasObject: false,
      x: 10,
      y: 20,
    });
    const firstPaste = h.sent.at(-1);
    assert.ok(firstPaste?.type === 'pastedImage');
    assert.strictEqual(firstPaste.width, 32);
    assert.strictEqual(firstPaste.height, 18);
    assert.strictEqual(firstPaste.x, 10);
    assert.strictEqual(firstPaste.y, 20);

    const servedAsset = await h.tool.image(
      new URL(
        `app://app${paintedImageRoute}?tab=${tab.id}&asset=${firstPaste.assetId}`,
      ),
    );
    assert.strictEqual(servedAsset.status, 200);
    assert.deepStrictEqual(
      new Uint8Array(await servedAsset.arrayBuffer()),
      clipA,
    );

    await h.tool.receive(h.page, {
      type: 'paste',
      tab: tab.id,
      hasObject: true,
      x: 10,
      y: 20,
    });
    assert.deepStrictEqual(h.sent.at(-1), {
      type: 'pasteObject',
      tab: tab.id,
    });

    h.setClipboardImage({ bytes: clipB, width: 12, height: 14 });
    await h.tool.receive(h.page, {
      type: 'paste',
      tab: tab.id,
      hasObject: true,
      x: 5,
      y: 6,
    });
    const secondPaste = h.sent.at(-1);
    assert.ok(secondPaste?.type === 'pastedImage');
    assert.strictEqual(secondPaste.width, 12);
    assert.strictEqual(secondPaste.height, 14);
  });

  test('validates rendered save format headers, shares image assets before cross-tab paste, preserves dirty refresh history, and protects served baseBytes on external disk edits', async () => {
    const fileA = path.resolve('/photos/a.png');
    const fileB = path.resolve('/photos/b.png');
    const originalA = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 1, 1]);
    const externalA = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 9, 9]);
    const editedA = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 5, 5]);
    const h = harness();
    h.disk.set(fileA, originalA);
    h.disk.set(fileB, pngBytes);

    await h.tool.open(h.page, [fileA]);
    const tabA = h.tabs()[0];
    assert.ok(tabA !== undefined);
    const initialServed = await h.tool.image(
      new URL(`app://app${paintedImageRoute}?tab=${tabA.id}&v=0`),
    );
    assert.strictEqual(initialServed.status, 200);

    const clipBytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 4, 4]);
    h.setClipboardImage({ bytes: clipBytes, width: 10, height: 10 });
    await h.tool.receive(h.page, {
      type: 'paste',
      tab: tabA.id,
      hasObject: false,
      x: 0,
      y: 0,
    });
    const pasted = h.sent.at(-1);
    assert.ok(pasted?.type === 'pastedImage');

    await h.tool.receive(h.page, {
      type: 'syncObjects',
      tab: tabA.id,
      objects: [
        {
          id: 'i1',
          type: 'image',
          assetId: pasted.assetId,
          x: 0,
          y: 0,
          width: 10,
          height: 10,
        },
      ],
      revision: 1,
    });

    const beforeInvalidSave = h.notices.length;
    await h.tool.receive(h.page, {
      type: 'save',
      tab: tabA.id,
      bytes: new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]),
      revision: 1,
    });
    assert.strictEqual(h.notices.length, beforeInvalidSave + 1);
    assert.strictEqual(h.notices.at(-1)?.level, 'error');
    assert.deepStrictEqual(h.disk.get(fileA), originalA);

    h.disk.set(fileA, externalA);
    await h.tool.receive(h.page, {
      type: 'save',
      tab: tabA.id,
      bytes: editedA,
      revision: 1,
    });
    assert.deepStrictEqual(h.disk.get(fileA), editedA);
    const keptBase = await h.tool.image(
      new URL(`app://app${paintedImageRoute}?tab=${tabA.id}&v=1`),
    );
    assert.deepStrictEqual(
      new Uint8Array(await keptBase.arrayBuffer()),
      originalA,
    );

    const beforeCopyErr = h.notices.length;
    await h.tool.receive(h.page, {
      type: 'copyImage',
      tab: tabA.id,
    });
    assert.strictEqual(h.notices.length, beforeCopyErr + 1);
    assert.strictEqual(h.notices.at(-1)?.level, 'error');

    await h.tool.open(h.page, [fileB]);
    const tabB = h.tabs()[1];
    assert.ok(tabB !== undefined);
    await h.tool.receive(h.page, {
      type: 'paste',
      tab: tabB.id,
      hasObject: true,
      assetId: pasted.assetId,
      x: 2,
      y: 3,
    });
    assert.deepStrictEqual(h.sent.at(-1), {
      type: 'pasteObject',
      tab: tabB.id,
    });
    const sharedAsset = await h.tool.image(
      new URL(
        `app://app${paintedImageRoute}?tab=${tabB.id}&asset=${pasted.assetId}`,
      ),
    );
    assert.strictEqual(sharedAsset.status, 200);
    assert.deepStrictEqual(
      new Uint8Array(await sharedAsset.arrayBuffer()),
      clipBytes,
    );
  });

  test('loads persisted tool prefs on ready, saves setPrefs updates, and broadcasts prefs to all live pages', async () => {
    const stored = new Map<string, unknown>([
      [
        'prefs',
        {
          tool: 'pencil',
          pencil: { color: '#00ff00', strokeWidth: 5 },
          text: { color: '#0000ff', font: 'mono', fontSizeEm: 4 },
          rectangle: { color: '#ffff00', strokeWidth: 7 },
        },
      ],
    ]);
    const sentA: PaintToWebview[] = [];
    const sentB: PaintToWebview[] = [];
    const pageA: Page = {
      disposed: false,
      post: (msg) => {
        if (msg.type === 'tool' && msg.tool === 'paint') {
          sentA.push(msg.message);
        }
      },
    };
    const pageB: Page = {
      disposed: false,
      post: (msg) => {
        if (msg.type === 'tool' && msg.tool === 'paint') {
          sentB.push(msg.message);
        }
      },
    };
    const source = path.resolve('/photos/prefs.png');
    const tab: Tab = { id: 'p1', tool: 'paint', root: source };
    const tool = new PaintTool({
      realSize: () => false,
      saveRealSize: () => Promise.resolve(),
      store: {
        get: (key) => stored.get(key),
        update: (key, value) => {
          stored.set(key, value);
          return Promise.resolve();
        },
      },
      saveFolder: () => path.resolve('/downloads'),
      saveFile: () => Promise.resolve(),
      copyImage: () => undefined,
      statFile: () =>
        Promise.resolve({ isFile: true, size: 8, version: '1:8' }),
    });
    tool.attach({
      ...unattachedShell,
      page: () => pageA,
      pages: () => [pageA, pageB],
      tabs: () => [tab],
      holds: (_on, id) => id === tab.id,
    });

    tool.ready(pageA);
    assert.deepStrictEqual(
      sentA.find((msg) => msg.type === 'prefs'),
      { type: 'prefs', prefs: stored.get('prefs') },
    );

    const updated = {
      tool: 'rectangle' as const,
      pencil: { color: '#00ff00', strokeWidth: 5 },
      text: { color: '#0000ff', font: 'mono' as const, fontSizeEm: 4 },
      rectangle: { color: '#ff0000', strokeWidth: 10 },
    };
    const countABefore = sentA.length;
    await tool.receive(pageA, { type: 'setPrefs', prefs: updated });
    assert.deepStrictEqual(stored.get('prefs'), updated);
    assert.strictEqual(sentA.length, countABefore);
    assert.deepStrictEqual(sentB.at(-1), { type: 'prefs', prefs: updated });
  });
});
