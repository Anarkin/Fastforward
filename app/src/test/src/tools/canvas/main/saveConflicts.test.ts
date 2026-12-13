import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { strings } from '../../../../../lib/shared/strings';
import { fakeRecovery } from '../../../../helpers/fakeRecovery';
import { board, canvas, file, node, tab, tick } from './canvasToolFixtures';

const nodesOf = (page: Parameters<typeof board>[0]) =>
  board(page).board.nodes.map((each) => [each.id, each.y]);

suite('Canvas save conflict and stale recovery protection', () => {
  test('asks before overwriting when a file changes externally while hidden or shown, and supports save-over and reload', async () => {
    const initial = JSON.stringify({ nodes: [node], edges: [] });
    const external = JSON.stringify({
      nodes: [{ ...node, x: 700, text: 'External' }],
      edges: [],
    });
    const files = { [file]: initial };
    const { tool, page, saved, notices } = canvas(files);

    await tool.show(page, tab);
    await tool.receive(page, {
      type: 'edit',
      tab: '7',
      edit: { kind: 'place', boxes: [{ ...node, y: 42 }] },
    });
    tool.hide(page);
    files[file] = external;

    assert.strictEqual(await tool.unsaved.save(page, tab), false);
    assert.deepStrictEqual(saved, []);
    assert.strictEqual(files[file], external);
    assert.deepStrictEqual(
      notices.map((each) => each.message),
      [strings.editor.askedInTab(file)],
    );

    await tool.show(page, tab);
    await tool.receive(page, { type: 'save', tab: '7' });
    assert.deepStrictEqual(saved, []);
    assert.deepStrictEqual(page.messages.at(-1), {
      type: 'askChangedOnDisk',
      tab: '7',
    });

    await tool.receive(page, {
      type: 'save',
      tab: '7',
      overwriteChanged: true,
    });
    assert.strictEqual(saved.length, 1);
    assert.deepStrictEqual(JSON.parse(files[file]).nodes, [{ ...node, y: 42 }]);
    assert.strictEqual(tool.unsaved.has(tab), false);

    await tool.receive(page, {
      type: 'edit',
      tab: '7',
      edit: { kind: 'place', boxes: [{ ...node, y: 99 }] },
    });
    files[file] = external;
    await tool.receive(page, { type: 'save', tab: '7' });
    assert.strictEqual(saved.length, 1);
    assert.deepStrictEqual(page.messages.at(-1), {
      type: 'askChangedOnDisk',
      tab: '7',
    });

    await tool.receive(page, { type: 'reload', tab: '7' });
    assert.strictEqual(board(page).reloaded, true);
    assert.deepStrictEqual(board(page).board?.nodes, [
      { ...node, x: 700, text: 'External' },
    ]);
    assert.strictEqual(tool.unsaved.has(tab), false);
  });

  test('protects a newly created external file when saving a brand-new canvas and keeps edits if reload sees corrupt disk JSON', async () => {
    const made = '/boards/new.canvas';
    const madeTab = { id: '9', tool: 'canvas' as const, root: made };
    const files: Record<string, string> = {};
    const { tool, page, saved, notices } = canvas(files);

    await tool.show(page, madeTab);
    files[made] = JSON.stringify({ nodes: [node], edges: [] });
    await tool.receive(page, { type: 'save', tab: '9' });
    assert.deepStrictEqual(saved, []);
    assert.deepStrictEqual(page.messages.at(-1), {
      type: 'askChangedOnDisk',
      tab: '9',
    });

    files[made] = '{not valid json';
    await tool.receive(page, { type: 'reload', tab: '9' });
    assert.strictEqual(notices.at(-1)?.level, 'error');
    await tool.receive(page, {
      type: 'save',
      tab: '9',
      overwriteChanged: true,
    });
    assert.deepStrictEqual(saved, [[made, '{}']]);
  });

  test('records pre-crash file stamps in recovery copies so external disk edits, creations, or deletions after crash ask before overwriting', async () => {
    const original = JSON.stringify({ nodes: [node], edges: [] });
    const modifiedExternally = JSON.stringify({
      nodes: [{ ...node, x: 500 }],
      edges: [],
    });
    const firstFiles = { [file]: original };
    const firstRecovery = fakeRecovery();
    const firstRun = canvas(
      firstFiles,
      {},
      [],
      { saves: 0 },
      firstRecovery.recovery,
    );
    await firstRun.tool.show(firstRun.page, tab);
    await firstRun.tool.receive(firstRun.page, {
      type: 'edit',
      tab: '7',
      edit: { kind: 'place', boxes: [{ ...node, y: 42 }] },
    });
    const captured = firstRecovery.copies();

    const unchangedRun = canvas(
      { [file]: original },
      {},
      [],
      { saves: 0 },
      fakeRecovery(captured).recovery,
    );
    await unchangedRun.tool.show(unchangedRun.page, tab);
    await unchangedRun.tool.receive(unchangedRun.page, {
      type: 'save',
      tab: '7',
    });
    assert.strictEqual(unchangedRun.saved.length, 1);

    const divergedFiles = { [file]: modifiedExternally };
    const divergedRun = canvas(
      divergedFiles,
      {},
      [],
      { saves: 0 },
      fakeRecovery(captured).recovery,
    );
    await divergedRun.tool.show(divergedRun.page, tab);
    assert.deepStrictEqual(
      divergedRun.notices.map((each) => each.message),
      [strings.editor.recovered(file), strings.editor.changedOutside(file)],
    );
    await divergedRun.tool.receive(divergedRun.page, {
      type: 'save',
      tab: '7',
    });
    assert.deepStrictEqual(divergedRun.saved, []);
    assert.strictEqual(divergedFiles[file], modifiedExternally);
    assert.deepStrictEqual(divergedRun.page.messages.at(-1), {
      type: 'askChangedOnDisk',
      tab: '7',
    });

    const unshownDivergedFiles = { [file]: modifiedExternally };
    const unshownRun = canvas(
      unshownDivergedFiles,
      {},
      [],
      { saves: 0 },
      fakeRecovery(captured).recovery,
    );
    assert.strictEqual(
      await unshownRun.tool.unsaved.save(unshownRun.page, tab),
      false,
    );
    assert.deepStrictEqual(unshownRun.saved, []);
    assert.strictEqual(unshownDivergedFiles[file], modifiedExternally);
    assert.deepStrictEqual(
      unshownRun.notices.map((each) => each.message),
      [strings.editor.askedInTab(file)],
    );

    const deletedRun = canvas(
      {},
      {},
      [],
      { saves: 0 },
      fakeRecovery(captured).recovery,
    );
    await deletedRun.tool.show(deletedRun.page, tab);
    await deletedRun.tool.receive(deletedRun.page, { type: 'save', tab: '7' });
    assert.deepStrictEqual(deletedRun.saved, []);
    assert.deepStrictEqual(deletedRun.page.messages.at(-1), {
      type: 'askChangedOnDisk',
      tab: '7',
    });

    const newFile = '/boards/fresh.canvas';
    const newTab = { id: '8', tool: 'canvas' as const, root: newFile };
    const createdRecovery = fakeRecovery();
    const beforeCrash = canvas(
      {},
      {},
      [],
      { saves: 0 },
      createdRecovery.recovery,
    );
    await beforeCrash.tool.show(beforeCrash.page, newTab);
    await beforeCrash.tool.receive(beforeCrash.page, {
      type: 'edit',
      tab: '8',
      edit: {
        kind: 'add',
        node: { type: 'text', x: 0, y: 0, width: 70, height: 36 },
      },
    });
    const afterExternalCreate = canvas(
      { [newFile]: modifiedExternally },
      {},
      [],
      { saves: 0 },
      fakeRecovery(createdRecovery.copies()).recovery,
    );
    await afterExternalCreate.tool.show(afterExternalCreate.page, newTab);
    await afterExternalCreate.tool.receive(afterExternalCreate.page, {
      type: 'save',
      tab: '8',
    });
    assert.deepStrictEqual(afterExternalCreate.saved, []);
    assert.deepStrictEqual(afterExternalCreate.page.messages.at(-1), {
      type: 'askChangedOnDisk',
      tab: '8',
    });
  });

  test('detects external deletion and formatting changes on empty canvases, avoids sticky outside on transient errors, deduplicates unreadable notices, and delivers recovery notices once shown', async () => {
    const emptyFiles: Record<string, string> = { [file]: '{}' };
    const deletedEmpty = canvas(emptyFiles);
    await deletedEmpty.tool.show(deletedEmpty.page, tab);
    await deletedEmpty.tool.receive(deletedEmpty.page, {
      type: 'edit',
      tab: '7',
      edit: {
        kind: 'add',
        node: { type: 'text', x: 0, y: 0, width: 70, height: 36 },
      },
    });
    delete emptyFiles[file];
    await deletedEmpty.changed(file);
    assert.deepStrictEqual(
      deletedEmpty.notices.map((each) => each.message),
      [strings.editor.changedOutside(file)],
    );
    await deletedEmpty.tool.receive(deletedEmpty.page, {
      type: 'save',
      tab: '7',
    });
    assert.deepStrictEqual(deletedEmpty.saved, []);
    assert.deepStrictEqual(deletedEmpty.page.messages.at(-1), {
      type: 'askChangedOnDisk',
      tab: '7',
    });

    const formattedFiles: Record<string, string> = { [file]: '{}' };
    const formatted = canvas(formattedFiles);
    await formatted.tool.show(formatted.page, tab);
    formattedFiles[file] = '{ }';
    await formatted.changed(file);
    await formatted.tool.receive(formatted.page, {
      type: 'edit',
      tab: '7',
      edit: {
        kind: 'add',
        node: { type: 'text', x: 0, y: 0, width: 70, height: 36 },
      },
    });
    await formatted.tool.receive(formatted.page, { type: 'save', tab: '7' });
    assert.strictEqual(formatted.saved.length, 1);

    const transientFiles: Record<string, string> = {
      [file]: JSON.stringify({ nodes: [node], edges: [] }),
    };
    const transient = canvas(transientFiles);
    await transient.tool.show(transient.page, tab);
    transientFiles[file] = '{half-written';
    await transient.changed(file);
    transientFiles[file] = JSON.stringify({ nodes: [node], edges: [] });
    await transient.changed(file);
    await transient.tool.receive(transient.page, {
      type: 'edit',
      tab: '7',
      edit: { kind: 'place', boxes: [{ ...node, y: 42 }] },
    });
    await transient.tool.receive(transient.page, { type: 'save', tab: '7' });
    assert.strictEqual(transient.saved.length, 1);

    const unreadableSizes: Record<string, number> = {};
    const unreadableFiles: Record<string, string> = {
      [file]: JSON.stringify({ nodes: [node], edges: [] }),
    };
    const unreadable = canvas(unreadableFiles, unreadableSizes);
    await unreadable.tool.show(unreadable.page, tab);
    await unreadable.tool.receive(unreadable.page, {
      type: 'edit',
      tab: '7',
      edit: { kind: 'place', boxes: [{ ...node, y: 42 }] },
    });
    unreadableSizes[file] = Number.NaN;
    delete unreadableFiles[file];
    Object.defineProperty(unreadableFiles, file, {
      configurable: true,
      enumerable: true,
      get() {
        throw Object.assign(new Error('locked'), { code: 'EACCES' });
      },
    });
    await unreadable.changed(file);
    await unreadable.changed(file);
    await unreadable.tool.show(unreadable.page, tab);
    assert.deepStrictEqual(
      unreadable.notices.map((each) => each.message),
      [strings.editor.changedOutside(file)],
    );

    const original = JSON.stringify({ nodes: [node], edges: [] });
    const external = JSON.stringify({
      nodes: [{ ...node, x: 500 }],
      edges: [],
    });
    const sourceRecovery = fakeRecovery();
    const sourceRun = canvas(
      { [file]: original },
      {},
      [],
      { saves: 0 },
      sourceRecovery.recovery,
    );
    await sourceRun.tool.show(sourceRun.page, tab);
    await sourceRun.tool.receive(sourceRun.page, {
      type: 'edit',
      tab: '7',
      edit: { kind: 'place', boxes: [{ ...node, y: 42 }] },
    });

    const deferredRun = canvas(
      { [file]: external },
      {},
      [],
      { saves: 0 },
      fakeRecovery(sourceRecovery.copies()).recovery,
    );
    assert.strictEqual(
      await deferredRun.tool.unsaved.save(deferredRun.page, tab),
      false,
    );
    assert.deepStrictEqual(
      deferredRun.notices.map((each) => each.message),
      [strings.editor.askedInTab(file)],
    );
    await deferredRun.tool.show(deferredRun.page, tab);
    await deferredRun.tool.show(deferredRun.page, tab);
    assert.deepStrictEqual(
      deferredRun.notices.map((each) => each.message),
      [
        strings.editor.askedInTab(file),
        strings.editor.recovered(file),
        strings.editor.changedOutside(file),
      ],
    );
  });

  test('follows the file again once the last change made here is undone, as the old canvas stayed and passed for saved', async () => {
    const files = { [file]: JSON.stringify({ nodes: [node], edges: [] }) };
    const { tool, page, changed } = canvas(files);
    await tool.show(page, tab);
    await tool.receive(page, {
      type: 'edit',
      tab: '7',
      edit: { kind: 'place', boxes: [{ ...node, y: 42 }] },
    });
    files[file] = JSON.stringify({
      nodes: [{ ...node, x: 700, text: 'Theirs' }],
      edges: [],
    });
    await changed(file);
    await tool.receive(page, { type: 'undo', tab: '7' });
    await tick();
    await tick();
    const shown = page.messages.findLast((each) => each.type === 'board');
    assert.ok(shown !== undefined && 'board' in shown);
    assert.deepStrictEqual(
      shown.board.nodes.map((each) => each.type === 'text' && each.text),
      ['Theirs'],
    );
    assert.strictEqual(tool.unsaved.has(tab), false);
  });

  test('opens no canvas that is not in UTF-8, as saving it wrote its accented letters over in every node', async () => {
    const text = JSON.stringify({
      nodes: [{ ...node, text: 'café' }],
      edges: [],
    });
    const made = canvas({ [file]: text });
    const access: unknown = Reflect.get(made.tool, 'access');
    Reflect.set(Object(access), 'readFile', () =>
      Promise.resolve(Buffer.from(text, 'latin1')),
    );
    await made.tool.show(made.page, tab);
    const shown = made.page.messages.findLast((each) => each.type === 'board');
    assert.ok(shown !== undefined && 'error' in shown);
    assert.deepStrictEqual(shown.error, strings.canvas.notUtf8(file));
  });

  test('keeps a canvas whose file was deleted, shown or hidden, edited before or not, so undo blanked none of it for good and redo still works', async () => {
    const text = JSON.stringify({ nodes: [node], edges: [] });
    const move = {
      type: 'edit',
      tab: '7',
      edit: { kind: 'place', boxes: [{ ...node, y: 42 }] },
    } as const;

    const undoneFiles: Record<string, string> = { [file]: text };
    const undone = canvas(undoneFiles);
    await undone.tool.show(undone.page, tab);
    await undone.tool.receive(undone.page, move);
    delete undoneFiles[file];
    await undone.changed(file);
    await undone.tool.receive(undone.page, { type: 'undo', tab: '7' });
    await tick();
    await tick();
    assert.deepStrictEqual(nodesOf(undone.page), [['a', 0]]);
    assert.strictEqual(undone.tool.unsaved.has(tab), true);
    await undone.tool.receive(undone.page, { type: 'redo', tab: '7' });
    assert.deepStrictEqual(nodesOf(undone.page), [['a', 42]]);

    for (const hidden of [false, true]) {
      const files: Record<string, string> = { [file]: text };
      const recovery = fakeRecovery();
      const clean = canvas(files, {}, [], { saves: 0 }, recovery.recovery);
      await clean.tool.show(clean.page, tab);
      if (hidden) {
        clean.tool.hide(clean.page);
        delete files[file];
        await clean.changed(file);
        assert.deepStrictEqual(clean.notices, []);
        await clean.tool.show(clean.page, tab);
      } else {
        delete files[file];
        await clean.changed(file);
      }
      assert.deepStrictEqual(nodesOf(clean.page), [['a', 0]]);
      assert.strictEqual(clean.tool.unsaved.has(tab), true);
      assert.strictEqual(Object.keys(recovery.copies()).length, 1);
      assert.deepStrictEqual(
        clean.notices.map((each) => each.message),
        [strings.canvas.goneOutside(file)],
      );
      await clean.tool.receive(clean.page, { type: 'save', tab: '7' });
      assert.deepStrictEqual(JSON.parse(files[file] ?? '').nodes, [node]);
      assert.strictEqual(clean.tool.unsaved.has(tab), false);
    }
  });

  test('keeps no copy of a canvas whose file was deleted once it is there again, as the next start brought the old one back as unsaved edits', async () => {
    const files: Record<string, string> = {
      [file]: JSON.stringify({ nodes: [node], edges: [] }),
    };
    const { recovery, copies } = fakeRecovery();
    const made = canvas(files, {}, [], { saves: 0 }, recovery);
    await made.tool.show(made.page, tab);
    delete files[file];
    await made.changed(file);
    assert.strictEqual(Object.keys(copies()).length, 1);
    files[file] = JSON.stringify({ nodes: [{ ...node, y: 99 }], edges: [] });
    await made.changed(file);
    assert.deepStrictEqual(nodesOf(made.page), [['a', 99]]);
    assert.strictEqual(made.tool.unsaved.has(tab), false);
    assert.deepStrictEqual(copies(), {});
  });
});
