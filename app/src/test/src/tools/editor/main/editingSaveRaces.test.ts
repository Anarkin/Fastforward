import * as assert from 'node:assert';
import { ChangeSet } from '@codemirror/state';
import { suite, test, vi } from 'vitest';
import { fakeRecovery } from '../../../../helpers/fakeRecovery';
import { EditorPage, editing, editFrom, settled } from './editingFixtures';

const trimRules = () =>
  Promise.resolve({
    ending: 'lf' as const,
    encoding: 'utf-8' as const,
    bom: false,
    fallbackIndent: '    ',
    charsets: [],
    trimTrailingWhitespace: true as const,
  });

const typed = (version: number, insert: string, length: number) => ({
  type: 'editText' as const,
  tab: '1',
  update: {
    version,
    changes: ChangeSet.of({ from: 0, insert }, length).toJSON(),
  },
});

suite('Editor save lifecycle and encoding races', () => {
  test('does not resurrect recovery copies, write disk, or post messages when a tab closes mid-save (during stampOf, saveFile, or savedReadOf)', async () => {
    const stampRecovery = fakeRecovery();
    const stampCase = editing(
      { 'a.txt': 'one\n' },
      trimRules,
      undefined,
      stampRecovery.recovery,
    );
    const stampPage = new EditorPage();
    stampCase.showing.push(stampPage);
    await stampCase.edits.show(stampPage, '1', 'a.txt');
    await stampCase.edits.receive(stampPage, { type: 'readEdited', tab: '1' });
    await stampCase.edits.receive(
      stampPage,
      editFrom(stampPage, '1', { from: 4, insert: 'A  ' }),
    );
    const stampGate = Promise.withResolvers<void>();
    const realStamp = stampCase.access.stampOf;
    vi.spyOn(stampCase.access, 'stampOf').mockImplementation(async (file) => {
      await stampGate.promise;
      return realStamp(file);
    });
    const stampSaving = stampCase.edits.save(stampPage, '1');
    await settled();
    const beforeStampClose = stampPage.messages.length;
    stampCase.edits.closed('1');
    assert.deepStrictEqual(stampRecovery.copies(), {});
    stampGate.resolve();
    assert.strictEqual(await stampSaving, false);
    assert.deepStrictEqual(stampRecovery.copies(), {});
    assert.deepStrictEqual(stampCase.saved, []);
    assert.strictEqual(stampPage.messages.length, beforeStampClose);
    assert.deepStrictEqual(stampCase.notices, []);

    const saveRecovery = fakeRecovery();
    const saveCase = editing(
      { 'a.txt': 'one\n' },
      undefined,
      undefined,
      saveRecovery.recovery,
    );
    const savePage = new EditorPage();
    saveCase.showing.push(savePage);
    await saveCase.edits.show(savePage, '1', 'a.txt');
    await saveCase.edits.receive(savePage, { type: 'readEdited', tab: '1' });
    await saveCase.edits.receive(savePage, typed(0, 'A', 4));
    const saveGate = Promise.withResolvers<void>();
    saveCase.saving.until = saveGate.promise;
    const midSave = saveCase.edits.save(savePage, '1');
    await settled();
    await saveCase.edits.receive(savePage, typed(1, 'B', 5));
    const beforeSaveClose = savePage.messages.length;
    saveCase.edits.closed('1');
    assert.deepStrictEqual(saveRecovery.copies(), {});
    saveGate.resolve();
    assert.strictEqual(await midSave, false);
    assert.deepStrictEqual(saveRecovery.copies(), {});
    assert.strictEqual(savePage.messages.length, beforeSaveClose);
    assert.deepStrictEqual(saveCase.notices, []);

    const failCase = editing({ 'read-only.txt': 'one\n' });
    const failPage = new EditorPage();
    failCase.showing.push(failPage);
    await failCase.edits.show(failPage, '1', 'read-only.txt');
    await failCase.edits.receive(failPage, { type: 'readEdited', tab: '1' });
    await failCase.edits.receive(failPage, typed(0, 'A', 4));
    const failGate = Promise.withResolvers<void>();
    failCase.saving.until = failGate.promise;
    const failSaving = failCase.edits.save(failPage, '1');
    await settled();
    const beforeFailClose = failPage.messages.length;
    failCase.edits.closed('1');
    failGate.resolve();
    assert.strictEqual(await failSaving, false);
    assert.strictEqual(failPage.messages.length, beforeFailClose);
    assert.deepStrictEqual(failCase.notices, []);

    const readRecovery = fakeRecovery();
    const readCase = editing(
      { 'a.txt': 'one\n' },
      undefined,
      undefined,
      readRecovery.recovery,
    );
    const readPage = new EditorPage();
    readCase.showing.push(readPage);
    await readCase.edits.show(readPage, '1', 'a.txt');
    await readCase.edits.receive(readPage, { type: 'readEdited', tab: '1' });
    await readCase.edits.receive(readPage, typed(0, 'A', 4));
    const codePageGate = Promise.withResolvers<void>();
    const realCodePage = readCase.access.codePage;
    vi.spyOn(readCase.access, 'codePage').mockImplementation(async () => {
      await codePageGate.promise;
      return realCodePage();
    });
    const readSaving = readCase.edits.save(readPage, '1');
    await settled();
    await readCase.edits.receive(readPage, typed(1, 'B', 5));
    const beforeReadClose = readPage.messages.length;
    readCase.edits.closed('1');
    assert.deepStrictEqual(readRecovery.copies(), {});
    codePageGate.resolve();
    assert.strictEqual(await readSaving, false);
    assert.deepStrictEqual(readRecovery.copies(), {});
    assert.strictEqual(readPage.messages.length, beforeReadClose);
  });

  test('serializes saveIn behind an in-flight save and records the snapshotted written encoding so disk reloads stay accurate', async () => {
    const files: Record<string, string | Uint8Array> = { 'a.txt': 'hello\n' };
    const { edits, saving, showing } = editing(files);
    const page = new EditorPage();
    showing.push(page);
    await edits.show(page, '1', 'a.txt');
    await edits.receive(page, { type: 'readEdited', tab: '1' });
    await edits.receive(page, typed(0, 'é', 6));
    const held = Promise.withResolvers<void>();
    saving.until = held.promise;

    const firstSave = edits.save(page, '1');
    await settled();
    const switchEncoding = edits.receive(page, {
      type: 'saveIn',
      tab: '1',
      encoding: 'windows-1252',
      bom: false,
    });
    await settled();
    assert.strictEqual(page.last('editing')?.encoding, 'utf-8');
    held.resolve();
    await Promise.all([firstSave, switchEncoding]);

    assert.strictEqual(edits.unsaved('1'), true);
    assert.strictEqual(page.last('editing')?.encoding, 'windows-1252');
    assert.deepStrictEqual(page.last('editing')?.onDisk, {
      encoding: 'utf-8',
      bom: false,
    });

    await edits.receive(page, { type: 'reloadEdited', tab: '1' });
    assert.strictEqual(page.last('editedText')?.shown.text, 'éhello\n');
    assert.strictEqual(page.last('editing')?.encoding, 'utf-8');
    assert.strictEqual(page.last('editing')?.onDisk, undefined);

    const closedRecovery = fakeRecovery();
    const closedCase = editing(
      { 'b.txt': 'hello\n' },
      undefined,
      undefined,
      closedRecovery.recovery,
    );
    const closedPage = new EditorPage();
    closedCase.showing.push(closedPage);
    await closedCase.edits.show(closedPage, '1', 'b.txt');
    await closedCase.edits.receive(closedPage, {
      type: 'readEdited',
      tab: '1',
    });
    await closedCase.edits.receive(closedPage, typed(0, 'X', 6));
    const closeGate = Promise.withResolvers<void>();
    closedCase.saving.until = closeGate.promise;
    const pendingSave = closedCase.edits.save(closedPage, '1');
    await settled();
    const pendingSaveIn = closedCase.edits.receive(closedPage, {
      type: 'saveIn',
      tab: '1',
      encoding: 'windows-1252',
      bom: false,
    });
    const beforeClose = closedPage.messages.length;
    closedCase.edits.closed('1');
    closeGate.resolve();
    await Promise.all([pendingSave, pendingSaveIn]);
    assert.deepStrictEqual(closedRecovery.copies(), {});
    assert.strictEqual(closedPage.messages.length, beforeClose);
  });

  test('detaches tabs on discardTab and discardUnsaved so mid-save and queued work cannot resurrect recovery or write disk', async () => {
    const recovery = fakeRecovery();
    const made = editing(
      { 'a.txt': 'one\n' },
      trimRules,
      undefined,
      recovery.recovery,
    );
    const page = new EditorPage();
    made.showing.push(page);
    await made.edits.show(page, '1', 'a.txt');
    await made.edits.receive(page, { type: 'readEdited', tab: '1' });
    await made.edits.receive(
      page,
      editFrom(page, '1', { from: 4, insert: 'A  ' }),
    );
    const stampGate = Promise.withResolvers<void>();
    const realStamp = made.access.stampOf;
    vi.spyOn(made.access, 'stampOf').mockImplementation(async (file) => {
      await stampGate.promise;
      return realStamp(file);
    });
    const saving = made.edits.save(page, '1');
    await settled();
    const queuedSaveIn = made.edits.receive(page, {
      type: 'saveIn',
      tab: '1',
      encoding: 'windows-1252',
      bom: false,
    });
    made.edits.discardTab('1');
    assert.strictEqual(made.edits.unsaved('1'), false);
    assert.deepStrictEqual(recovery.copies(), {});
    stampGate.resolve();
    assert.strictEqual(await saving, false);
    await queuedSaveIn;
    assert.deepStrictEqual(recovery.copies(), {});
    assert.deepStrictEqual(made.saved, []);

    const allRecovery = fakeRecovery();
    const allCase = editing(
      { 'b.txt': 'one\n' },
      undefined,
      undefined,
      allRecovery.recovery,
    );
    const allPage = new EditorPage();
    allCase.showing.push(allPage);
    await allCase.edits.show(allPage, '2', 'b.txt');
    await allCase.edits.receive(allPage, { type: 'readEdited', tab: '2' });
    await allCase.edits.receive(allPage, {
      type: 'editText',
      tab: '2',
      update: {
        version: 0,
        changes: ChangeSet.of({ from: 0, insert: 'A' }, 4).toJSON(),
      },
    });
    const saveGate = Promise.withResolvers<void>();
    allCase.saving.until = saveGate.promise;
    const midSave = allCase.edits.save(allPage, '2');
    await settled();
    await allCase.edits.receive(allPage, {
      type: 'editText',
      tab: '2',
      update: {
        version: 1,
        changes: ChangeSet.of({ from: 0, insert: 'B' }, 5).toJSON(),
      },
    });
    allCase.edits.discardUnsaved();
    assert.strictEqual(allCase.edits.unsaved('2'), false);
    assert.deepStrictEqual(allRecovery.copies(), {});
    saveGate.resolve();
    assert.strictEqual(await midSave, false);
    assert.deepStrictEqual(allRecovery.copies(), {});
  });

  test('orders reopenIn with saveIn, save, reloadEdited, concurrent edits, and close', async () => {
    const made = editing({ 'a.txt': 'hello\n' });
    const page = new EditorPage();
    made.showing.push(page);
    await made.edits.show(page, '1', 'a.txt');
    await made.edits.receive(page, { type: 'readEdited', tab: '1' });

    const switching = made.edits.receive(page, {
      type: 'saveIn',
      tab: '1',
      encoding: 'windows-1252',
      bom: false,
    });
    const reopening = made.edits.receive(page, {
      type: 'reopenIn',
      tab: '1',
      encoding: 'utf-8',
    });
    await Promise.all([switching, reopening]);
    assert.strictEqual(page.last('askReopen')?.encoding, 'utf-8');
    assert.strictEqual(made.edits.unsaved('1'), true);

    const saveGate = Promise.withResolvers<void>();
    made.saving.until = saveGate.promise;
    const saving = made.edits.save(page, '1');
    await settled();
    const asksBefore = page.messages.filter(
      (each) => each.type === 'askReopen',
    ).length;
    const reopenAfterSave = made.edits.receive(page, {
      type: 'reopenIn',
      tab: '1',
      encoding: 'windows-1250',
    });
    saveGate.resolve();
    await Promise.all([saving, reopenAfterSave]);
    assert.strictEqual(
      page.messages.filter((each) => each.type === 'askReopen').length,
      asksBefore,
    );
    assert.strictEqual(page.last('editing')?.encoding, 'windows-1250');

    const editRecovery = fakeRecovery();
    const readCase = editing(
      { 'c.txt': 'hello\n' },
      undefined,
      undefined,
      editRecovery.recovery,
    );
    const readPage = new EditorPage();
    readCase.showing.push(readPage);
    await readCase.edits.show(readPage, '1', 'c.txt');
    await readCase.edits.receive(readPage, { type: 'readEdited', tab: '1' });
    const concurrentReadGate = Promise.withResolvers<void>();
    const realReadC = readCase.access.readFile;
    vi.spyOn(readCase.access, 'readFile').mockImplementation(async (file) => {
      await concurrentReadGate.promise;
      return realReadC(file);
    });
    const reopenWhileEditing = readCase.edits.receive(readPage, {
      type: 'reopenIn',
      tab: '1',
      encoding: 'windows-1252',
    });
    await settled();
    await readCase.edits.receive(readPage, typed(0, 'X', 6));
    concurrentReadGate.resolve();
    await reopenWhileEditing;
    assert.strictEqual(readPage.last('askReopen')?.encoding, 'windows-1252');
    assert.strictEqual(readCase.edits.unsaved('1'), true);
    assert.ok('editor 1' in editRecovery.copies());

    const reloadCase = editing({ 'd.txt': 'hello\n' });
    const reloadPage = new EditorPage();
    reloadCase.showing.push(reloadPage);
    await reloadCase.edits.show(reloadPage, '1', 'd.txt');
    await reloadCase.edits.receive(reloadPage, {
      type: 'readEdited',
      tab: '1',
    });
    const reloadGate = Promise.withResolvers<void>();
    const realReadD = reloadCase.access.readFile;
    vi.spyOn(reloadCase.access, 'readFile').mockImplementation(async (file) => {
      await reloadGate.promise;
      return realReadD(file);
    });
    const reloading = reloadCase.edits.receive(reloadPage, {
      type: 'reloadEdited',
      tab: '1',
    });
    const staleSaveIn = reloadCase.edits.receive(reloadPage, {
      type: 'saveIn',
      tab: '1',
      encoding: 'windows-1252',
      bom: false,
    });
    reloadGate.resolve();
    await Promise.all([reloading, staleSaveIn]);
    assert.strictEqual(reloadPage.last('editing')?.encoding, 'utf-8');
    assert.strictEqual(reloadCase.edits.unsaved('1'), false);

    const closeCase = editing({ 'e.txt': 'hello\n' });
    const closePage = new EditorPage();
    closeCase.showing.push(closePage);
    await closeCase.edits.show(closePage, '1', 'e.txt');
    await closeCase.edits.receive(closePage, { type: 'readEdited', tab: '1' });
    await closeCase.edits.receive(closePage, typed(0, 'A', 6));
    const closeSaveGate = Promise.withResolvers<void>();
    closeCase.saving.until = closeSaveGate.promise;
    const closeReadSpy = vi.spyOn(closeCase.access, 'readFile');
    const pendingCloseSave = closeCase.edits.save(closePage, '1');
    await settled();
    const pendingCloseReopen = closeCase.edits.receive(closePage, {
      type: 'reopenIn',
      tab: '1',
      encoding: 'windows-1252',
      discard: true,
    });
    closeCase.edits.closed('1');
    closeSaveGate.resolve();
    await Promise.all([pendingCloseSave, pendingCloseReopen]);
    assert.strictEqual(closeReadSpy.mock.calls.length, 0);
  });
});
