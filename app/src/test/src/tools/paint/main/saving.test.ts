import * as assert from 'node:assert';
import * as path from 'node:path';
import { suite, test } from 'vitest';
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

const box = {
  id: 'b1',
  type: 'box' as const,
  color: '#ff0000',
  borderWidth: 2,
  x: 1,
  y: 1,
  width: 10,
  height: 10,
  text: '',
  font: 'sans' as const,
  fontSizeEm: 2,
};

suite(
  'Paint saving concurrency, external deletion, and base cache lifecycle',
  () => {
    test('keeps newer edits dirty across async 0-object saves, preserves dirty tabs when disk files vanish, keeps served base across tab hide/show, and releases baseBytes on clean undo', async () => {
      const file = path.resolve('/photos/race.png');
      const basePng = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 2, 2]);
      const updatedDisk = new Uint8Array([
        137, 80, 78, 71, 13, 10, 26, 10, 8, 8,
      ]);
      const disk = new Map<string, Uint8Array>([[file, basePng]]);
      const sent: PaintToWebview[] = [];
      const notices: Notice[] = [];
      let tabs: Tab[] = [];
      let versionTick = 1;
      let holdSave: (() => void) | undefined;
      let shouldHold = false;
      let triggerWatch: (() => void) | undefined;

      const page: Page = {
        disposed: false,
        post: (message: ToWebview) => {
          if (message.type === 'tool' && message.tool === 'paint') {
            sent.push(message.message);
          }
        },
      };
      const tool = new PaintTool({
        realSize: () => false,
        saveRealSize: () => Promise.resolve(),
        saveFolder: () => path.resolve('/downloads'),
        saveFile: async (target, bytes) => {
          if (shouldHold) {
            await new Promise<void>((resolve) => {
              holdSave = resolve;
            });
          }
          disk.set(target, new Uint8Array(bytes));
          versionTick += 1;
        },
        readFile: (target) => {
          const found = disk.get(target);
          return found === undefined
            ? Promise.reject(new Error('ENOENT'))
            : Promise.resolve(Buffer.from(found));
        },
        statFile: (target) => {
          const found = disk.get(target);
          return found === undefined
            ? Promise.reject(new Error('ENOENT'))
            : Promise.resolve({
                isFile: true,
                size: found.byteLength,
                version: `v${versionTick}:${found.byteLength}`,
              });
        },
        watch: (_target, onChange) => {
          triggerWatch = onChange;
          return () => {
            triggerWatch = undefined;
          };
        },
        hiddenParts: () => Promise.resolve([false]),
      });
      tool.attach({
        ...unattachedShell,
        page: () => page,
        pages: () => [page],
        tabs: () => tabs,
        holds: (_on, tabId) => tabs.some((each) => each.id === tabId),
        open: async (_on, openedTool, roots) => {
          const created: Tab = {
            id: 'p1',
            tool: openedTool,
            ...(roots[0] !== undefined && { root: roots[0] }),
          };
          tabs = [created];
          await tool.show(page, created);
        },
        notice: (_on, notice) => notices.push(notice),
      });

      await tool.open(page, [file]);
      const tab = tabs[0];
      assert.ok(tab !== undefined);
      await tool.image(
        new URL(`app://app${paintedImageRoute}?tab=${tab.id}&v=0`),
      );

      tool.hide(page);
      await tool.show(page, tab);
      disk.set(file, updatedDisk);
      versionTick += 1;

      await tool.receive(page, {
        type: 'syncObjects',
        tab: tab.id,
        objects: [box],
        revision: 1,
      });
      const pinnedBeforeUndo = await tool.image(
        new URL(`app://app${paintedImageRoute}?tab=${tab.id}&v=1`),
      );
      assert.deepStrictEqual(
        new Uint8Array(await pinnedBeforeUndo.arrayBuffer()),
        basePng,
      );

      await tool.receive(page, {
        type: 'syncObjects',
        tab: tab.id,
        objects: [],
        revision: 0,
      });
      assert.strictEqual(tool.unsaved.has(tab), false);
      triggerWatch?.();
      await new Promise((resolve) => setTimeout(resolve, 0));
      const afterUndoReload = await tool.image(
        new URL(`app://app${paintedImageRoute}?tab=${tab.id}&v=2`),
      );
      assert.deepStrictEqual(
        new Uint8Array(await afterUndoReload.arrayBuffer()),
        updatedDisk,
      );

      await tool.receive(page, {
        type: 'syncObjects',
        tab: tab.id,
        objects: [box],
        revision: 1,
      });
      await tool.receive(page, {
        type: 'save',
        tab: tab.id,
        bytes: basePng,
        revision: 1,
      });
      await tool.receive(page, {
        type: 'syncObjects',
        tab: tab.id,
        objects: [],
        revision: 2,
      });

      shouldHold = true;
      const inFlight = tool.receive(page, {
        type: 'save',
        tab: tab.id,
        revision: 2,
      });
      await new Promise((resolve) => setTimeout(resolve, 0));
      await tool.receive(page, {
        type: 'syncObjects',
        tab: tab.id,
        objects: [box],
        revision: 3,
      });
      holdSave?.();
      shouldHold = false;
      await inFlight;
      assert.strictEqual(tool.unsaved.has(tab), true);

      disk.delete(file);
      const noticesBefore = notices.length;
      triggerWatch?.();
      await new Promise((resolve) => setTimeout(resolve, 0));
      assert.strictEqual(notices.length, noticesBefore + 1);
      const lastAfterWatch = sent.at(-1);
      assert.strictEqual(
        lastAfterWatch?.type !== 'painting' ||
          lastAfterWatch.error === undefined,
        true,
      );
      await tool.show(page, tab);
      const reshown = sent.at(-1);
      assert.ok(reshown?.type === 'painting' && reshown.error === undefined);
      assert.strictEqual(reshown.objects?.length, 1);
    });
  },
);
