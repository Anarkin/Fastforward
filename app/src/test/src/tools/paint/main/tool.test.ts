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
});
