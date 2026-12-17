import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { fakeRecovery } from '../../../../helpers/fakeRecovery';
import {
  board,
  canvas,
  CanvasPage,
  file,
  gate,
  node,
  tab,
  tick,
  type Gates,
} from './canvasToolFixtures';
import { farthestPlace } from '../../../../../tools/canvas/shared/board';
import { boardOf } from '../../../../../tools/canvas/main/reading';

suite(
  'Canvas tool edge cases: drop bounds, gone reload, and cross-window pages',
  () => {
    test('clamps stacked dropped file coordinates within farthestPlace so every dropped node stays visible', async () => {
      const vaultFile = '/boards/a.md';
      const vaultFile2 = '/boards/b.md';
      const files: Record<string, string> = {
        [file]: JSON.stringify({ nodes: [], edges: [] }),
        [vaultFile]: 'one',
        [vaultFile2]: 'two',
      };
      const { tool, page } = canvas(files);
      await tool.show(page, tab);
      await tool.dropped(page, [vaultFile, vaultFile2], {
        tab: tab.id,
        box: { x: 0, y: farthestPlace - 50, width: 210, height: 144 },
      });
      const shown = board(page).board;
      assert.ok(shown !== undefined);
      assert.strictEqual(shown.nodes.length, 2);
      assert.ok(
        shown.nodes.every((each) => Math.abs(each.y) <= farthestPlace),
        `expected all nodes within ${farthestPlace}`,
      );
      await tool.receive(page, { type: 'save', tab: tab.id });
      const reread = boardOf(files[file] ?? '');
      assert.ok(reread.kind === 'board');
      assert.strictEqual(reread.skipped, 0);
      assert.strictEqual(reread.board.nodes.length, 2);
    });

    test('reloading a missing recovered or externally-deleted new canvas clears outside conflict so saving succeeds', async () => {
      const recoveredBoard = JSON.stringify({
        nodes: [{ ...node, y: 42 }],
        edges: [],
      });
      const seeded = fakeRecovery({
        'canvas 7': { file, text: recoveredBoard, stamp: 'old-stamp' },
      });
      const run = canvas({}, {}, [], { saves: 0 }, seeded.recovery);
      await run.tool.show(run.page, tab);
      await run.tool.receive(run.page, { type: 'save', tab: tab.id });
      assert.ok(
        run.page.messages.some(
          (message) => message.type === 'askChangedOnDisk',
        ),
      );

      const noticesBefore = run.notices.length;
      await run.tool.receive(run.page, { type: 'reload', tab: tab.id });
      assert.strictEqual(run.notices.length, noticesBefore + 1);

      const asksBefore = run.page.messages.filter(
        (message) => message.type === 'askChangedOnDisk',
      ).length;
      await run.tool.receive(run.page, { type: 'save', tab: tab.id });
      assert.strictEqual(
        run.page.messages.filter(
          (message) => message.type === 'askChangedOnDisk',
        ).length,
        asksBefore,
      );
      assert.strictEqual(run.saved.length, 1);

      const files: Record<string, string> = {};
      const fresh = canvas(files);
      await fresh.tool.show(fresh.page, tab);
      files[file] = JSON.stringify({ nodes: [], edges: [] });
      await fresh.tool.receive(fresh.page, { type: 'save', tab: tab.id });
      assert.ok(
        fresh.page.messages.some(
          (message) => message.type === 'askChangedOnDisk',
        ),
      );
      delete files[file];
      await fresh.tool.receive(fresh.page, { type: 'reload', tab: tab.id });
      await fresh.tool.receive(fresh.page, { type: 'save', tab: tab.id });
      assert.strictEqual(fresh.saved.length, 1);
    });

    test('does not cancel a new window postFiles read when an old window typedNodes timer fires, and routes dropped results to the active window', async () => {
      const timers: (() => void)[] = [];
      const gates: Gates = { saves: 0 };
      const readGate = gate();
      let holdNodeRead = false;
      gates.readNodeFile = () => (holdNodeRead ? readGate.closed : undefined);

      const files: Record<string, string> = {
        [file]: JSON.stringify({
          nodes: [
            {
              id: 'f1',
              type: 'file',
              file: 'a.md',
              x: 0,
              y: 0,
              width: 140,
              height: 72,
            },
          ],
          edges: [],
        }),
        '/boards/a.md': 'hello',
        '/boards/b.md': 'world',
      };
      const run = canvas(files, {}, [], gates, undefined, (callback) => {
        timers.push(callback);
        return () => {
          const at = timers.indexOf(callback);
          if (at >= 0) {
            timers.splice(at, 1);
          }
        };
      });
      const page2 = new CanvasPage();
      const pages = [run.page, page2];
      let ownerPage: CanvasPage = run.page;
      run.tool.attach({
        ...run.shell,
        pages: () => pages,
        holds: (candidate, id) => candidate === ownerPage && id === tab.id,
        postTabs: (target) => {
          run.tabsPosted.push(target);
        },
      });

      await run.tool.show(run.page, tab);
      await run.tool.receive(run.page, {
        type: 'edit',
        tab: tab.id,
        edit: { kind: 'text', id: 'f1', text: 'b.md', session: 1 },
      });
      assert.strictEqual(timers.length, 1);
      const staleTimer = timers[0];
      assert.ok(staleTimer !== undefined);

      holdNodeRead = true;
      ownerPage = page2;
      await run.tool.show(page2, tab);
      assert.strictEqual(timers.length, 0);
      staleTimer();
      readGate.open();
      await tick();
      await tick();

      assert.ok(
        page2.messages.some(
          (message) => message.type === 'files' && 'b.md' in message.files,
        ),
        'expected page2 to receive files preview after tab move',
      );

      const dropGate = gate();
      const dropFiles: Record<string, string> = {
        [file]: JSON.stringify({ nodes: [], edges: [] }),
        '/boards/a.md': 'alpha',
      };
      const { CanvasTool } =
        await import('../../../../../tools/canvas/main/tool');
      const gatedTool = new CanvasTool({
        files: {
          realPath: (name) => Promise.resolve(name),
          isFolder: async () => {
            await dropGate.closed;
            return false;
          },
          readHead: async (name) => Buffer.from(dropFiles[name] ?? ''),
          codePage: () => Promise.resolve('utf-8'),
        },
        sizeOf: (name) => Promise.resolve(dropFiles[name]?.length ?? 0),
        readFile: (name) => Promise.resolve(Buffer.from(dropFiles[name] ?? '')),
        saveFile: () => Promise.resolve(),
        saveFolder: () => '/saves',
        ensureFolder: () => Promise.resolve(),
        exists: () => Promise.resolve(false),
      });
      const gatedNotices: CanvasPage[] = [];
      const gatedTabs: CanvasPage[] = [];
      const p1 = new CanvasPage();
      const p2 = new CanvasPage();
      let gatedOwner: CanvasPage = p1;
      gatedTool.attach({
        ...run.shell,
        pages: () => [p1, p2],
        holds: (candidate, id) => candidate === gatedOwner && id === tab.id,
        notice: (target) => {
          if (target instanceof CanvasPage) {
            gatedNotices.push(target);
          }
        },
        postTabs: (target) => {
          if (target instanceof CanvasPage) {
            gatedTabs.push(target);
          }
        },
      });
      await gatedTool.show(p1, tab);
      const dropping = gatedTool.dropped(
        p1,
        ['/boards/a.md', '/outside/x.md'],
        {
          tab: tab.id,
          box: { x: 0, y: 0, width: 140, height: 72 },
        },
      );
      await tick();
      gatedOwner = p2;
      const showing2 = gatedTool.show(p2, tab);
      dropGate.open();
      await Promise.all([dropping, showing2]);

      assert.ok(gatedNotices.includes(p2));
      assert.ok(
        p2.messages.some(
          (message) =>
            message.type === 'board' &&
            'board' in message &&
            message.board.nodes.length === 1,
        ),
      );
      assert.ok(gatedTabs.includes(p2));
    });
  },
);
