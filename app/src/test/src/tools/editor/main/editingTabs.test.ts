import * as assert from 'node:assert';
import { ChangeSet } from '@codemirror/state';
import { suite, test } from 'vitest';
import type { EditingMessage } from '../../../../../tools/editor/main/editing';
import {
  editorToHostDecoder,
  maxKeptState,
} from '../../../../../tools/editor/shared/protocol';
import { plainOf } from '../../../../../lib/shared/sentences';
import { strings } from '../../../../../lib/shared/strings';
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

  test('keeps the text of a file deleted or moved outside, saying so once, with a copy for the next start, rather than emptying the tab that may hold the last of it', async () => {
    for (const shown of [true, false]) {
      const { recovery, copies } = fakeRecovery();
      const { edits, showing, notices, saved, deleteOnDisk, touched } = editing(
        { 'notes.txt': 'one\ntwo\n' },
        undefined,
        undefined,
        recovery,
      );
      const page = new EditorPage();
      await edits.show(page, '1', 'notes.txt');
      if (shown) {
        showing.push(page);
      }
      await deleteOnDisk('notes.txt');
      await touched('notes.txt');
      if (!shown) {
        assert.deepStrictEqual(notices, []);
        showing.push(page);
        await edits.show(page, '1', 'notes.txt');
      }
      assert.deepStrictEqual(notices, [
        plainOf(strings.editor.goneOutside('notes.txt')),
      ]);
      assert.strictEqual(page.last('editing')?.made, true);
      assert.strictEqual(edits.unsaved('1'), true);
      assert.deepStrictEqual(Object.keys(copies()), ['editor 1']);
      await edits.receive(page, { type: 'reloadEdited', tab: '1' });
      await edits.receive(page, {
        type: 'reopenIn',
        tab: '1',
        encoding: 'windows-1252',
        discard: true,
      });
      await edits.receive(page, { type: 'readEdited', tab: '1' });
      assert.strictEqual(page.last('editedText')?.shown.text, 'one\ntwo\n');
      assert.strictEqual(await edits.save(page, '1'), true);
      assert.deepStrictEqual(
        saved.map(({ bytes }) => bytes),
        ['one\ntwo\n'],
      );
      assert.strictEqual(edits.unsaved('1'), false);
      assert.deepStrictEqual(copies(), {});
    }
  });

  test('goes on with a file deleted and then made again as it was without reading it again, and reads it again once it is another', async () => {
    const { recovery, copies } = fakeRecovery();
    const { edits, showing, deleteOnDisk, changeOnDisk } = editing(
      { 'notes.txt': 'one\n' },
      undefined,
      undefined,
      recovery,
    );
    const page = new EditorPage();
    showing.push(page);
    await edits.show(page, '1', 'notes.txt');
    await deleteOnDisk('notes.txt');
    await changeOnDisk('notes.txt', 'one\n');
    assert.strictEqual(page.last('editedText'), undefined);
    assert.strictEqual(page.last('editing')?.made, undefined);
    assert.strictEqual(edits.unsaved('1'), false);
    assert.deepStrictEqual(copies(), {});
    await deleteOnDisk('notes.txt');
    await changeOnDisk('notes.txt', 'other\n');
    assert.strictEqual(page.last('editedText')?.shown.text, 'other\n');
    assert.strictEqual(edits.unsaved('1'), false);
  });

  test('gives a tab already open the indentation of the settings once they change, as it went on with the one it was opened with', async () => {
    let fallbackIndent = '    ';
    const { edits } = editing({ 'notes.txt': 'one\n' }, () =>
      Promise.resolve({
        ending: 'lf',
        encoding: 'utf-8',
        bom: false,
        fallbackIndent,
        charsets: [],
      }),
    );
    const page = new EditorPage();
    await edits.show(page, '1', 'notes.txt');
    fallbackIndent = '  ';
    await edits.settingsChanged();
    await edits.receive(page, { type: 'readEdited', tab: '1' });
    assert.strictEqual(page.last('editedText')?.shown.fallbackIndent, '  ');
  });

  test('says nothing of a file that went and came back as it was while its tab was hidden, as going to another branch and back told an unedited tab it was changed', async () => {
    const { edits, showing, notices, deleteOnDisk, changeOnDisk } = editing({
      'notes.txt': 'one\n',
    });
    const page = new EditorPage();
    showing.push(page);
    await edits.show(page, '1', 'notes.txt');
    showing.pop();
    await deleteOnDisk('notes.txt');
    await changeOnDisk('notes.txt', 'one\n');
    showing.push(page);
    await edits.show(page, '1', 'notes.txt');
    assert.deepStrictEqual(notices, []);
    assert.strictEqual(edits.unsaved('1'), false);
  });

  test('takes another file for one on disk where an edited one had gone, so it can be viewed, and keeps the text once that one goes too', async () => {
    const { edits, showing, deleteOnDisk, changeOnDisk } = editing({
      'notes.txt': 'one\n',
    });
    const page = new EditorPage();
    showing.push(page);
    await edits.show(page, '1', 'notes.txt');
    await edits.receive(page, { type: 'readEdited', tab: '1' });
    await deleteOnDisk('notes.txt');
    await edits.receive(
      page,
      editFrom(page, '1', { from: 0, insert: 'mine ' }),
    );
    await changeOnDisk('notes.txt', 'other\n');
    assert.strictEqual(page.last('editing')?.made, undefined);
    const viewed = edits.viewedStart('1', 0);
    assert.ok(viewed !== undefined && 'start' in viewed);
    await deleteOnDisk('notes.txt');
    await edits.receive(page, { type: 'reloadEdited', tab: '1' });
    assert.strictEqual(edits.editedContent('1')?.text, 'mine one\n');
  });

  test('keeps how a tab already open is saved as the settings change, as its page goes on with it until the file is read again', async () => {
    let trims = false;
    const { edits } = editing({ 'notes.txt': 'one\n' }, () =>
      Promise.resolve({
        ending: 'lf',
        encoding: 'utf-8',
        bom: false,
        fallbackIndent: trims ? '  ' : '    ',
        charsets: [],
        ...(trims && { trimTrailingWhitespace: true as const }),
      }),
    );
    const page = new EditorPage();
    await edits.show(page, '1', 'notes.txt');
    trims = true;
    await edits.settingsChanged();
    await edits.receive(page, { type: 'readEdited', tab: '1' });
    const shown = page.last('editedText')?.shown;
    assert.deepStrictEqual(
      [shown?.fallbackIndent, shown?.trimTrailingWhitespace],
      ['  ', undefined],
    );
  });

  test('allows editSource for .editorconfig files that only set indentFile or tabSize while rejecting unrelated paths', async () => {
    const indentConfig = 'work/.editorconfig';
    const tabConfig = 'work/sub/.editorconfig';
    const { edits, showing, windows, editedSources } = editing(
      { 'work/sub/a.txt': 'one\n' },
      () =>
        Promise.resolve({
          ending: 'lf',
          encoding: 'utf-8',
          bom: false,
          indent: '  ',
          indentFile: indentConfig,
          fallbackIndent: '    ',
          tabSize: { size: 2, key: 'tab_width', file: tabConfig },
          charsets: [],
        }),
    );
    const page = new EditorPage();
    showing.push(page);
    windows.set('1', page);
    await edits.show(page, '1', 'work/sub/a.txt');
    await edits.receive(page, { type: 'readEdited', tab: '1' });
    await edits.receive(page, {
      type: 'editSource',
      tab: '1',
      file: indentConfig,
    });
    await edits.receive(page, {
      type: 'editSource',
      tab: '1',
      file: tabConfig,
    });
    await edits.receive(page, {
      type: 'editSource',
      tab: '1',
      file: 'other/.editorconfig',
    });
    assert.deepStrictEqual(editedSources, [indentConfig, tabConfig]);
  });

  test('preserves gone state, recovery copy, unsaved prompt, and askChangedOnDisk when a dirty file is deleted externally and edits are undone', async () => {
    const { recovery, copies } = fakeRecovery();
    const { edits, showing, saved, notices, deleteOnDisk, changeOnDisk } =
      editing({ 'notes.txt': 'one\n' }, undefined, undefined, recovery);
    const page = new EditorPage();
    showing.push(page);
    await edits.show(page, '1', 'notes.txt');
    await edits.receive(page, { type: 'readEdited', tab: '1' });
    await edits.receive(page, editFrom(page, '1', { from: 0, insert: 'X' }));
    assert.strictEqual(edits.unsaved('1'), true);

    await deleteOnDisk('notes.txt');
    assert.strictEqual(page.last('editing')?.made, true);
    assert.strictEqual(edits.unsaved('1'), true);
    assert.deepStrictEqual(Object.keys(copies()), ['editor 1']);
    assert.deepStrictEqual(notices, [
      plainOf(strings.editor.goneOutside('notes.txt')),
    ]);

    assert.strictEqual(await edits.save(page, '1'), false);
    assert.strictEqual(page.last('askChangedOnDisk')?.tab, '1');
    assert.deepStrictEqual(saved, []);

    await edits.receive(page, {
      type: 'editText',
      tab: '1',
      update: {
        version: 1,
        changes: ChangeSet.of({ from: 0, to: 1, insert: '' }, 5).toJSON(),
      },
    });
    assert.strictEqual(edits.unsaved('1'), true);
    assert.strictEqual(page.last('editing')?.made, true);
    assert.deepStrictEqual(Object.keys(copies()), ['editor 1']);

    await changeOnDisk('notes.txt', 'one\n');
    assert.strictEqual(edits.unsaved('1'), false);
    assert.strictEqual(page.last('editing')?.made, undefined);
    assert.deepStrictEqual(copies(), {});

    await edits.receive(page, {
      type: 'editText',
      tab: '1',
      update: {
        version: 2,
        changes: ChangeSet.of({ from: 0, insert: 'Y' }, 4).toJSON(),
      },
    });
    assert.strictEqual(await edits.save(page, '1'), true);
    assert.deepStrictEqual(
      saved.map(({ bytes }) => bytes),
      ['Yone\n'],
    );

    const replacedRecovery = fakeRecovery();
    const replaced = editing(
      { 'again.txt': 'one\n' },
      undefined,
      undefined,
      replacedRecovery.recovery,
    );
    const replacedPage = new EditorPage();
    replaced.showing.push(replacedPage);
    await replaced.edits.show(replacedPage, '1', 'again.txt');
    await replaced.edits.receive(replacedPage, {
      type: 'readEdited',
      tab: '1',
    });
    await replaced.edits.receive(
      replacedPage,
      editFrom(replacedPage, '1', { from: 0, insert: 'X' }),
    );
    await replaced.deleteOnDisk('again.txt');
    await replaced.changeOnDisk('again.txt', 'other\n');
    assert.strictEqual(replacedPage.last('editing')?.made, undefined);
    await replaced.deleteOnDisk('again.txt');
    assert.strictEqual(replacedPage.last('editing')?.made, true);
    await replaced.edits.receive(replacedPage, {
      type: 'editText',
      tab: '1',
      update: {
        version: 1,
        changes: ChangeSet.of({ from: 0, to: 1, insert: '' }, 5).toJSON(),
      },
    });
    assert.strictEqual(replaced.edits.unsaved('1'), true);
    assert.deepStrictEqual(Object.keys(replacedRecovery.copies()), [
      'editor 1',
    ]);
  });
});
