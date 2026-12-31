import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { readBoardFile } from '../../../../../tools/canvas/main/recovery';
import { strings } from '../../../../../lib/shared/strings';
import { plainOf } from '../../../../../lib/shared/sentences';
import { fakeRecovery } from '../../../../helpers/fakeRecovery';
import {
  board,
  canvas,
  file,
  gate,
  node,
  tab,
  tick,
  type Gates,
} from './canvasToolFixtures';

const recoveredBoard = JSON.stringify({
  nodes: [{ ...node, y: 42 }],
  edges: [],
});

suite('Canvas recovery of unshown tabs', () => {
  test('marks an unshown recovered canvas tab unsaved, saves it directly, and supports discarding it', async () => {
    const files = { [file]: JSON.stringify({ nodes: [node], edges: [] }) };
    const seeded = fakeRecovery({
      'canvas 7': { file, text: recoveredBoard },
    });
    const { tool, page, saved } = canvas(
      files,
      {},
      [],
      { saves: 0 },
      seeded.recovery,
    );

    assert.strictEqual(tool.unsaved.has(tab), true);
    assert.strictEqual(tool.names([tab]).get('7')?.unsaved, true);
    assert.strictEqual(await tool.unsaved.save(page, tab), true);
    assert.strictEqual(saved.length, 1);
    assert.deepStrictEqual(JSON.parse(files[file]).nodes, [{ ...node, y: 42 }]);
    assert.strictEqual(tool.unsaved.has(tab), false);

    const discardSeeded = fakeRecovery({
      'canvas 7': { file, text: recoveredBoard },
    });
    const discardCanvas = canvas(
      { [file]: JSON.stringify({ nodes: [node], edges: [] }) },
      {},
      [],
      { saves: 0 },
      discardSeeded.recovery,
    );
    discardCanvas.tabs.push(tab);
    discardCanvas.tool.unsaved.discard(tab);
    assert.ok(discardSeeded.dropped.includes('canvas 7'));
    assert.strictEqual(discardCanvas.tool.unsaved.has(tab), false);
  });

  test('clears unsaved tabs on stale or corrupt recovery copies and keeps recovery intact when disk is unreadable or tab closes mid-read', async () => {
    const same = JSON.stringify({ nodes: [node], edges: [] });
    const stale = fakeRecovery({ 'canvas 7': { file, text: same } });
    const staleRun = canvas(
      { [file]: same },
      {},
      [],
      { saves: 0 },
      stale.recovery,
    );
    assert.strictEqual(staleRun.tool.unsaved.has(tab), true);
    await staleRun.tool.show(staleRun.page, tab);
    assert.strictEqual(staleRun.tool.unsaved.has(tab), false);
    assert.strictEqual(staleRun.tabsPosted.length, 1);

    const corrupt = fakeRecovery({ 'canvas 7': { file, text: '{bad' } });
    const corruptRun = canvas(
      { [file]: same },
      {},
      [],
      { saves: 0 },
      corrupt.recovery,
    );
    assert.strictEqual(
      await corruptRun.tool.unsaved.save(corruptRun.page, tab),
      true,
    );
    assert.strictEqual(corruptRun.tabsPosted.length, 1);
    assert.strictEqual(corruptRun.tool.unsaved.has(tab), false);

    const unreadable = fakeRecovery({
      'canvas 7': { file, text: recoveredBoard },
    });
    const unreadableRun = canvas(
      { [file]: '{not json' },
      {},
      [],
      { saves: 0 },
      unreadable.recovery,
    );
    assert.strictEqual(
      await unreadableRun.tool.unsaved.save(unreadableRun.page, tab),
      false,
    );
    assert.strictEqual(unreadableRun.notices.length, 1);
    assert.strictEqual(unreadableRun.tool.unsaved.has(tab), true);

    const closed = fakeRecovery({
      'canvas 7': { file, text: recoveredBoard },
    });
    const gates: Gates = { saves: 0 };
    const reading = gate();
    gates.reading = reading.closed;
    const closedRun = canvas({ [file]: same }, {}, [], gates, closed.recovery);
    const saving = closedRun.tool.unsaved.save(closedRun.page, tab);
    await tick();
    closedRun.tool.closed(closedRun.page, tab);
    reading.open();
    assert.strictEqual(await saving, false);
    assert.deepStrictEqual(closedRun.saved, []);
  });

  test('serializes concurrent show and saveUnsaved on an unshown recovered tab so stale disk data never overwrites the saved board', async () => {
    const files = { [file]: JSON.stringify({ nodes: [node], edges: [] }) };
    const seeded = fakeRecovery({
      'canvas 7': { file, text: recoveredBoard },
    });
    const gates: Gates = { saves: 0 };
    const reading = gate();
    gates.reading = reading.closed;
    const { tool, page } = canvas(files, {}, [], gates, seeded.recovery);

    const showing = tool.show(page, tab);
    await tick();
    const saving = tool.unsaved.save(page, tab);
    gates.reading = undefined;
    reading.open();
    const [saved] = await Promise.all([saving, showing]);

    assert.strictEqual(saved, true);
    assert.deepStrictEqual(board(page).board?.nodes, [{ ...node, y: 42 }]);
    assert.deepStrictEqual(JSON.parse(files[file]).nodes, [{ ...node, y: 42 }]);
    assert.strictEqual(tool.unsaved.has(tab), false);
  });

  test('ignores a recovery object with invalid board fields and still shows the disk board instead of sticking on loading', async () => {
    const disk = JSON.stringify({ nodes: [node], edges: [] });
    const badBoard = fakeRecovery({
      'canvas 7': { file, text: '{"nodes":"bad"}' },
    });
    const { tool, page } = canvas(
      { [file]: disk },
      {},
      [],
      { saves: 0 },
      badBoard.recovery,
    );

    await tool.show(page, tab);

    assert.deepStrictEqual(board(page).board?.nodes, [node]);
    assert.strictEqual(tool.unsaved.has(tab), false);
  });

  test('keeps a recovered canvas unsaved after undo when the file was deleted or modified externally on disk', async () => {
    const deletedSeed = fakeRecovery({
      'canvas 7': { file, text: recoveredBoard, stamp: 'old-stamp' },
    });
    const deletedRun = canvas({}, {}, [], { saves: 0 }, deletedSeed.recovery);
    await deletedRun.tool.show(deletedRun.page, tab);
    assert.strictEqual(deletedRun.tool.unsaved.has(tab), true);
    await deletedRun.tool.receive(deletedRun.page, { type: 'undo', tab: '7' });
    assert.strictEqual(deletedRun.tool.unsaved.has(tab), true);
    assert.ok(!deletedSeed.dropped.includes('canvas 7'));

    const modifiedDisk = JSON.stringify({
      nodes: [{ ...node, y: 99 }],
      edges: [],
    });
    const modifiedSeed = fakeRecovery({
      'canvas 7': { file, text: recoveredBoard, stamp: 'old-stamp' },
    });
    const modifiedRun = canvas(
      { [file]: modifiedDisk },
      {},
      [],
      { saves: 0 },
      modifiedSeed.recovery,
    );
    await modifiedRun.tool.show(modifiedRun.page, tab);
    await modifiedRun.tool.receive(modifiedRun.page, {
      type: 'undo',
      tab: '7',
    });
    assert.strictEqual(modifiedRun.tool.unsaved.has(tab), true);
    assert.ok(!modifiedSeed.dropped.includes('canvas 7'));
  });

  test('enforces maxBytes after readFile on TOCTOU growth and uses bounded readWithin when available', async () => {
    const grew = await readBoardFile(
      {
        sizeOf: () => Promise.resolve(4),
        readFile: () => Promise.resolve(Buffer.from('{"nodes":[],"edges":[]}')),
      },
      file,
      10,
    );
    assert.ok('error' in grew);
    assert.strictEqual(
      plainOf(grew.error),
      plainOf(strings.canvas.tooLarge(file)),
    );

    let sizeCalls = 0;
    let readCalls = 0;
    const bounded = await readBoardFile(
      {
        sizeOf: () => {
          sizeCalls += 1;
          return Promise.resolve(0);
        },
        readFile: () => {
          readCalls += 1;
          return Promise.resolve(Buffer.from('{}'));
        },
        readWithin: () => Promise.resolve({ tooLarge: 11 }),
      },
      file,
      10,
    );
    assert.strictEqual(sizeCalls, 0);
    assert.strictEqual(readCalls, 0);
    assert.ok('error' in bounded);
    assert.strictEqual(
      plainOf(bounded.error),
      plainOf(strings.canvas.tooLarge(file)),
    );
  });
});
