import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import type { EditingMessage } from '../../../../../tools/editor/main/editing';
import {
  editorToHostDecoder,
  maxKeptState,
} from '../../../../../tools/editor/shared/protocol';
import { fakeRecovery } from '../../../../helpers/fakeRecovery';
import { EditorPage, settled, editing, editFrom } from './editingFixtures';

suite('Editing a file in a tab', () => {
  test('shows a tab opened under the id of a closed one the file it opens, never the one the closed tab had', async () => {
    const { edits } = editing({ 'first.txt': 'first\n', 'second.txt': '' });
    const page = new EditorPage();
    await edits.show(page, '1', 'first.txt');
    await edits.receive(page, { type: 'readEdited', tab: '1' });
    await edits.receive(page, {
      type: 'editState',
      tab: '1',
      version: 0,
      state: '{"selection":3}',
    });
    edits.closed('1');
    await edits.show(page, '1', 'second.txt');
    await edits.receive(page, { type: 'readEdited', tab: '1' });
    assert.strictEqual(page.last('editing')?.file, 'second.txt');
    assert.strictEqual(page.last('editedText')?.shown.text, '');
    assert.strictEqual(page.last('editedText')?.state, undefined);
  });

  test('tells the page nothing of a file still being read for a tab that closed meanwhile, as a tab opened later may take its id', async () => {
    const { edits, held } = editing({
      'first.txt': 'first\n',
      'second.txt': 'second\n',
    });
    const reading = Promise.withResolvers<void>();
    held.set('first.txt', reading.promise);
    const page = new EditorPage();
    const showingFirst = edits.show(page, '1', 'first.txt');
    await settled();
    edits.closed('1');
    await edits.show(page, '1', 'second.txt');
    reading.resolve();
    await showingFirst;
    await settled();
    assert.deepStrictEqual(
      page.messages.flatMap((message) =>
        message.type === 'editing' ? [message.file] : [],
      ),
      ['second.txt'],
    );
    await edits.receive(page, { type: 'readEdited', tab: '1' });
    assert.strictEqual(page.last('editedText')?.shown.text, 'second\n');
  });

  test('reads the file a tab shows rather than one still being read for it, should the tab show another file meanwhile', async () => {
    const { edits, held } = editing({
      'first.txt': 'first\n',
      'second.txt': 'second\n',
    });
    const reading = Promise.withResolvers<void>();
    held.set('first.txt', reading.promise);
    const page = new EditorPage();
    const showingFirst = edits.show(page, '1', 'first.txt');
    await settled();
    const showingSecond = edits.show(page, '1', 'second.txt');
    reading.resolve();
    await Promise.all([showingFirst, showingSecond]);
    await settled();
    assert.strictEqual(page.last('editing')?.file, 'second.txt');
    await edits.receive(page, { type: 'readEdited', tab: '1' });
    assert.strictEqual(page.last('editedText')?.shown.text, 'second\n');
  });

  test('reads, edits, keeps, saves and reads again no tab of another window for its page, nor edits the .editorconfig its line ending comes from, as the page is not trusted', async () => {
    const config = 'work/.editorconfig';
    const { edits, saved, showing, windows, editedSources } = editing(
      { 'a.txt': 'one\n' },
      undefined,
      () =>
        Promise.resolve([{ kind: 'editorConfig', ending: 'lf', file: config }]),
    );
    const page = new EditorPage();
    const stranger = new EditorPage();
    showing.push(page);
    windows.set('1', page);
    await edits.show(page, '1', 'a.txt');
    await edits.receive(page, { type: 'readEdited', tab: '1' });
    await settled();
    const told = page.messages.length;
    const forged: EditingMessage[] = [
      { type: 'readEdited', tab: '1' },
      editFrom(page, '1', { from: 0, insert: 'x' }),
      { type: 'editState', tab: '1', version: 0, state: '{"selection":3}' },
      { type: 'saveText', tab: '1' },
      { type: 'saveIn', tab: '1', encoding: 'utf-16le', bom: true },
      { type: 'reloadEdited', tab: '1' },
      { type: 'reopenIn', tab: '1', encoding: 'windows-1252' },
      { type: 'editSource', tab: '1', file: config },
    ];
    for (const message of forged) {
      await edits.receive(stranger, message);
    }
    await settled();
    assert.deepStrictEqual(stranger.messages, []);
    assert.strictEqual(page.messages.length, told);
    assert.deepStrictEqual(saved, []);
    assert.deepStrictEqual(editedSources, []);
    assert.strictEqual(edits.unsaved('1'), false);
    await edits.receive(page, { type: 'readEdited', tab: '1' });
    assert.strictEqual(page.last('editedText')?.shown.text, 'one\n');
    assert.strictEqual(page.last('editedText')?.state, undefined);
  });

  test('bumps generation when an errored tab recovers via show so stale cached state at generation 0 is never reused', async () => {
    const files: Record<string, string | Uint8Array> = { 'a.txt': 'hello\n' };
    const { edits, changeOnDisk, showing } = editing(files);
    const page = new EditorPage();
    showing.push(page);
    await edits.show(page, '1', 'a.txt');
    await edits.receive(page, { type: 'readEdited', tab: '1' });
    assert.strictEqual(page.last('editing')?.version, 0);
    assert.strictEqual(page.last('editing')?.generation, undefined);

    await changeOnDisk('a.txt', Buffer.from([0x00, 0x01, 0x02]));
    assert.notStrictEqual(page.last('editing')?.error, undefined);

    files['a.txt'] = 'world\n';
    await edits.show(page, '1', 'a.txt');
    assert.strictEqual(page.last('editing')?.error, undefined);
    assert.strictEqual(page.last('editing')?.generation, 1);
    await edits.receive(page, { type: 'readEdited', tab: '1' });
    assert.strictEqual(page.last('editedText')?.shown.text, 'world\n');
    assert.strictEqual(page.last('editedText')?.shown.generation, 1);
  });

  test('does not let an in-flight show open overwrite a tab that already recovered via reloadEdited', async () => {
    const files: Record<string, string | Uint8Array> = {
      'a.txt': Buffer.from([0x00, 0x01]),
    };
    const { edits, access, showing } = editing(files);
    const page = new EditorPage();
    showing.push(page);
    await edits.show(page, '1', 'a.txt');
    assert.notStrictEqual(page.last('editing')?.error, undefined);

    const realRead = access.readFile;
    const firstGate = Promise.withResolvers<void>();
    const firstEntered = Promise.withResolvers<void>();
    let reads = 0;
    Object.assign(access, {
      readFile: async (file: string) => {
        reads += 1;
        if (reads === 1) {
          firstEntered.resolve();
          await firstGate.promise;
          return Buffer.from('stale\n');
        }
        return realRead(file);
      },
    });
    files['a.txt'] = 'fresh\n';
    const showingAgain = edits.show(page, '1', 'a.txt');
    await firstEntered.promise;
    await edits.receive(page, { type: 'reloadEdited', tab: '1' });
    await edits.receive(page, editFrom(page, '1', { from: 0, insert: 'X' }));
    firstGate.resolve();
    await showingAgain;

    await edits.receive(page, { type: 'readEdited', tab: '1' });
    assert.strictEqual(page.last('editedText')?.shown.text, 'Xfresh\n');
  });

  test('resets changed state, drops the recovery copy, and updates tab names when reloadEdited finishes for a hidden tab', async () => {
    const { recovery, copies, dropped } = fakeRecovery();
    const { edits, held, showing, named, windows } = editing(
      { 'a.txt': 'disk\n' },
      undefined,
      undefined,
      recovery,
    );
    const page = new EditorPage();
    showing.push(page);
    windows.set('1', page);
    await edits.show(page, '1', 'a.txt');
    await edits.receive(page, { type: 'readEdited', tab: '1' });
    await edits.receive(page, editFrom(page, '1', { from: 0, insert: 'X' }));
    assert.strictEqual(edits.unsaved('1'), true);
    assert.ok('editor 1' in copies());

    const gate = Promise.withResolvers<void>();
    held.set('a.txt', gate.promise);
    const namedBefore = named.length;
    const reloading = edits.receive(page, { type: 'reloadEdited', tab: '1' });
    showing.length = 0;
    gate.resolve();
    await reloading;

    assert.strictEqual(edits.unsaved('1'), false);
    assert.deepStrictEqual(copies(), {});
    assert.ok(dropped.includes('editor 1'));
    assert.strictEqual(named.length, namedBefore + 1);
  });

  test('tells the window holding a tab, shown or not, that its name changed once its file is made or deleted outside, as the tab kept the mark it had while the path row changed', async () => {
    const { edits, showing, windows, named, changeOnDisk, deleteOnDisk } =
      editing();
    const page = new EditorPage();
    showing.push(page);
    windows.set('1', page);
    await edits.show(page, '1', 'new.txt');
    assert.strictEqual(edits.unsaved('1'), true);

    for (const shown of [[page], []]) {
      showing.splice(0, showing.length, ...shown);
      named.length = 0;
      await changeOnDisk('new.txt', 'one\n');
      assert.strictEqual(edits.unsaved('1'), false);
      assert.deepStrictEqual(named, [page]);
      await changeOnDisk('new.txt', 'two\n');
      assert.deepStrictEqual(named, [page]);
      await deleteOnDisk('new.txt');
      assert.strictEqual(edits.unsaved('1'), true);
      assert.deepStrictEqual(named, [page, page]);
    }
  });

  test('takes no file that is read-only and not there for unsaved, as saving it is refused, so closing its tab or quitting asked forever', async () => {
    const { edits, saved } = editing();
    const page = new EditorPage();
    await edits.show(page, '1', 'gone.defaults.json');
    assert.strictEqual(page.last('editing')?.made, true);
    assert.strictEqual(page.last('editing')?.readOnly, true);
    assert.strictEqual(edits.unsaved('1'), false);
    assert.deepStrictEqual(saved, []);
  });

  test('rejects malformed editor IPC messages and accepts valid boundary payloads', () => {
    for (const invalid of [
      { type: 'editText', tab: '1' },
      { type: 'editText', tab: '1', update: undefined },
      { type: 'saveText', tab: '1', overwriteReadOnly: false },
      { type: 'saveText', tab: '1', overwriteChanged: false },
      { type: 'viewEdited', tab: '1', at: -1 },
      { type: 'viewEdited', tab: '1', at: 1.5 },
      {
        type: 'editState',
        tab: '1',
        version: 0,
        state: 'x'.repeat(maxKeptState + 1),
      },
      { type: 'reopenIn', tab: '1', encoding: 'utf-8', discard: false },
    ]) {
      assert.strictEqual(editorToHostDecoder.decode(invalid), undefined);
    }
    assert.deepStrictEqual(
      editorToHostDecoder.decode({
        type: 'editText',
        tab: '1',
        update: { changes: [] },
      }),
      { type: 'editText', tab: '1', update: { changes: [] } },
    );
    assert.deepStrictEqual(
      editorToHostDecoder.decode({
        type: 'saveText',
        tab: '1',
        overwriteReadOnly: true,
      }),
      { type: 'saveText', tab: '1', overwriteReadOnly: true },
    );
    assert.deepStrictEqual(
      editorToHostDecoder.decode({ type: 'viewEdited', tab: '1', at: 0 }),
      { type: 'viewEdited', tab: '1', at: 0 },
    );
  });
});
