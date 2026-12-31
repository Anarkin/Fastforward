import * as assert from 'node:assert';
import { ChangeSet } from '@codemirror/state';
import { suite, test } from 'vitest';
import { NotPutBack } from '../../../../../lib/main/fileSaving';
import { bytesVersion } from '../../../../../lib/main/fileVersions';
import { ownPropertyOf } from '../../../../../lib/shared/objects';
import { plainOf } from '../../../../../lib/shared/sentences';
import { strings } from '../../../../../lib/shared/strings';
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

suite('Saving a file edited', () => {
  test('tells the page the size of the file once saved, as the status of the editor tells the size the file has on disk', async () => {
    const files = { 'a.txt': 'one\n' };
    const { edits, showing } = editing(files);
    const page = new EditorPage();
    showing.push(page);
    await edits.show(page, '1', 'a.txt');
    await edits.receive(page, { type: 'readEdited', tab: '1' });
    assert.strictEqual(page.last('editing')?.size, 4);
    await edits.receive(page, typed(0, 'AB', 4));
    assert.strictEqual(await edits.save(page, '1'), true);
    assert.strictEqual(page.last('editing')?.size, 6);
  });

  test('saves a read-only file changed on disk once told to save over the change and then to overwrite it, asking each once, as each answer dropped the other and the two questions alternated for ever', async () => {
    const files = { 'read-only.txt': 'one\n' };
    const { edits, showing, changeOnDisk } = editing(files);
    const page = new EditorPage();
    showing.push(page);
    await edits.show(page, '1', 'read-only.txt');
    await edits.receive(page, { type: 'readEdited', tab: '1' });
    await edits.receive(page, typed(0, 'A', 4));
    await changeOnDisk('read-only.txt', 'theirs\n');
    const asked = () =>
      page.messages.flatMap((each) =>
        each.type === 'askChangedOnDisk' || each.type === 'askOverwrite'
          ? [each.type]
          : [],
      );

    assert.strictEqual(await edits.save(page, '1'), false);
    assert.strictEqual(await edits.save(page, '1', { changed: true }), false);
    assert.strictEqual(await edits.save(page, '1', { readOnly: true }), true);

    assert.deepStrictEqual(asked(), ['askChangedOnDisk', 'askOverwrite']);
    assert.strictEqual(
      Buffer.from(files['read-only.txt']).toString('latin1'),
      'Aone\n',
    );
  });

  test('saves a file one save at a time, a save asked for while one runs waiting for it, as two saves writing at once cut the file short or left a stale end', async () => {
    const files = { 'a.txt': 'one\n' };
    const { edits, saving, showing } = editing(files);
    const page = new EditorPage();
    showing.push(page);
    await edits.show(page, '1', 'a.txt');
    await edits.receive(page, { type: 'readEdited', tab: '1' });
    const held = Promise.withResolvers<void>();
    saving.until = held.promise;

    await edits.receive(page, typed(0, 'A', 4));
    const first = edits.save(page, '1');
    await edits.receive(page, typed(1, 'B', 5));
    const second = edits.save(page, '1');
    held.resolve();
    assert.deepStrictEqual(await Promise.all([first, second]), [true, true]);

    assert.strictEqual(saving.most, 1);
    assert.strictEqual(
      Buffer.from(files['a.txt']).toString('latin1'),
      'BAone\n',
    );
    assert.strictEqual(edits.unsaved('1'), false);
  });

  test('reads the file again only once a save running has written it, as a reload read the bytes from before the save and showed them over the text saved, taking them for what is on disk', async () => {
    const files = { 'a.txt': 'one\n' };
    const { edits, saving, showing } = editing(files);
    const page = new EditorPage();
    showing.push(page);
    await edits.show(page, '1', 'a.txt');
    await edits.receive(page, { type: 'readEdited', tab: '1' });
    const held = Promise.withResolvers<void>();
    saving.until = held.promise;

    await edits.receive(page, typed(0, 'A', 4));
    const saved = edits.save(page, '1');
    const reloaded = edits.receive(page, { type: 'reloadEdited', tab: '1' });
    await settled();
    held.resolve();
    await Promise.all([saved, reloaded]);

    assert.strictEqual(page.last('editedText')?.shown.text, 'Aone\n');
    assert.strictEqual(edits.unsaved('1'), false);
  });

  test('follows the file on disk again after a save that failed once the file was written, as a save that threw there kept the file taken for saving and no change on disk was seen again', async () => {
    const files: Record<string, string | Uint8Array> = { 'a.txt': 'one\n' };
    const { edits, showing, access, changeOnDisk, notices } = editing(files);
    const page = new EditorPage();
    showing.push(page);
    await edits.show(page, '1', 'a.txt');
    await edits.receive(page, { type: 'readEdited', tab: '1' });
    Object.assign(access, {
      codePage: () => Promise.reject(new Error('The code page is gone.')),
    });

    await edits.receive(page, typed(0, 'A', 4));
    await assert.rejects(edits.save(page, '1'));
    await changeOnDisk('a.txt', 'theirs\n');

    assert.deepStrictEqual(notices, [
      plainOf(strings.editor.changedOutside('a.txt')),
    ]);
  });

  test('takes a change another program makes right after a save for a change on disk, reading it again, rather than for its own save', async () => {
    const files: Record<string, string | Uint8Array> = { 'a.txt': 'one\n' };
    const { edits, saving, showing } = editing(files);
    const page = new EditorPage();
    showing.push(page);
    await edits.show(page, '1', 'a.txt');
    await edits.receive(page, { type: 'readEdited', tab: '1' });
    saving.after = (file) => {
      files[file] = 'theirs\n';
    };

    await edits.receive(
      page,
      editFrom(page, '1', { from: 0, insert: 'mine ' }),
    );
    await edits.receive(page, { type: 'saveText', tab: '1' });

    assert.strictEqual(page.last('editedText')?.shown.text, 'theirs\n');
  });

  test('asks before saving over a read-only file, and saves over it once told to', async () => {
    const { edits, saved, showing } = editing({ 'read-only.txt': 'a\n' });
    const page = new EditorPage();
    showing.push(page);
    await edits.show(page, '1', 'read-only.txt');
    await edits.receive(page, { type: 'readEdited', tab: '1' });
    await edits.receive(page, editFrom(page, '1', { from: 0, insert: 'b' }));
    await edits.receive(page, { type: 'saveText', tab: '1' });
    assert.deepStrictEqual(page.last('askOverwrite'), {
      type: 'askOverwrite',
      tab: '1',
    });
    assert.deepStrictEqual(saved, []);
    await edits.receive(page, {
      type: 'saveText',
      tab: '1',
      overwriteReadOnly: true,
    });
    assert.deepStrictEqual(saved, [
      { file: 'read-only.txt', bytes: 'ba\n', overwrite: true },
    ]);
  });

  test('names the characters the encoding of the file cannot hold rather than saving it', async () => {
    const { edits, saved, notices } = editing({ 'a.txt': 'caf\xe9\n' });
    const page = new EditorPage();
    await edits.show(page, '1', 'a.txt');
    await edits.receive(page, { type: 'readEdited', tab: '1' });
    await edits.receive(page, editFrom(page, '1', { from: 0, insert: '中' }));
    await edits.receive(page, { type: 'saveText', tab: '1' });
    assert.deepStrictEqual(saved, []);
    assert.deepStrictEqual(notices, [
      'Couldn\'t save "a.txt", as windows-1252 has no "中".',
    ]);
    assert.strictEqual(edits.unsaved('1'), true);
  });

  test('says where what was saved is kept once it could not take the place of the file, keeping the text unsaved', async () => {
    const { edits, saved, notices } = editing({ 'kept-beside.txt': 'a\n' });
    const page = new EditorPage();
    await edits.show(page, '1', 'kept-beside.txt');
    await edits.receive(page, { type: 'readEdited', tab: '1' });
    await edits.receive(page, editFrom(page, '1', { from: 0, insert: 'b' }));
    await edits.receive(page, { type: 'saveText', tab: '1' });
    assert.deepStrictEqual(saved, []);
    assert.deepStrictEqual(notices, [
      'Couldn\'t save "kept-beside.txt" in its place, so what was saved is kept beside it in ".kept-beside.txt.saving-1".',
    ]);
    assert.strictEqual(edits.unsaved('1'), true);
  });

  test('saves the text in the encoding asked for, with or without a byte order mark, as a change until saved, and names the characters it cannot hold rather than taking it', async () => {
    const text = 'café 中\n';
    const { edits, saved, notices, showing } = editing({
      'a.txt': Buffer.from(text, 'utf8'),
    });
    const page = new EditorPage();
    showing.push(page);
    await edits.show(page, '1', 'a.txt');
    await edits.receive(page, { type: 'readEdited', tab: '1' });
    assert.strictEqual(page.last('editing')?.encoding, 'utf-8');
    await edits.receive(page, {
      type: 'saveIn',
      tab: '1',
      encoding: 'windows-1252',
      bom: false,
    });
    assert.deepStrictEqual(notices, [
      'Couldn\'t save "a.txt", as windows-1252 has no "中".',
    ]);
    await edits.receive(page, {
      type: 'saveIn',
      tab: '1',
      encoding: 'utf-8',
      bom: true,
    });
    assert.strictEqual(page.last('editing')?.bom, true);
    assert.strictEqual(edits.unsaved('1'), true);
    await edits.receive(page, { type: 'saveText', tab: '1' });
    assert.deepStrictEqual(
      saved.map(({ bytes }) => bytes),
      [
        Buffer.concat([
          Buffer.from([0xef, 0xbb, 0xbf]),
          Buffer.from(text, 'utf8'),
        ]).toString('latin1'),
      ],
    );
    assert.strictEqual(edits.unsaved('1'), false);
  });

  test("keeps the encoding of a text holding bytes it couldn't read rather than writing them into another, saying why", async () => {
    const { edits, notices, showing } = editing({
      'a.txt': Buffer.from('caf\xe9\n', 'latin1'),
    });
    const page = new EditorPage();
    showing.push(page);
    await edits.show(page, '1', 'a.txt');
    await edits.receive(page, {
      type: 'reopenIn',
      tab: '1',
      encoding: 'utf-8',
    });
    await edits.receive(page, {
      type: 'saveIn',
      tab: '1',
      encoding: 'windows-1252',
      bom: false,
    });
    assert.deepStrictEqual(notices, [
      'Couldn\'t save "a.txt" in windows-1252, as it holds bytes utf-8 couldn\'t read, which are kept as they were only in utf-8.',
    ]);
    assert.strictEqual(page.last('editedText')?.shown.encoding, 'utf-8');
    assert.strictEqual(edits.unsaved('1'), false);
  });

  test('saves the text in the encoding and byte order mark the file has on disk once Auto is asked for, telling the page what it has on disk only while it is to be saved otherwise', async () => {
    const { edits, showing } = editing({
      'a.txt': Buffer.from('\xef\xbb\xbfcaf\xc3\xa9\n', 'latin1'),
    });
    const page = new EditorPage();
    showing.push(page);
    await edits.show(page, '1', 'a.txt');
    await edits.receive(page, { type: 'readEdited', tab: '1' });
    assert.strictEqual(page.last('editing')?.onDisk, undefined);

    await edits.receive(page, {
      type: 'saveIn',
      tab: '1',
      encoding: 'windows-1252',
      bom: false,
    });
    assert.deepStrictEqual(page.last('editing')?.onDisk, {
      encoding: 'utf-8',
      bom: true,
    });
    assert.strictEqual(edits.unsaved('1'), true);

    await edits.receive(page, {
      type: 'saveIn',
      tab: '1',
      encoding: 'auto',
      bom: false,
    });
    assert.strictEqual(page.last('editing')?.encoding, 'utf-8');
    assert.strictEqual(page.last('editing')?.bom, true);
    assert.strictEqual(page.last('editing')?.onDisk, undefined);
    assert.strictEqual(edits.unsaved('1'), false);
  });

  test('takes a file saved in another encoding as read in it, listing where its encoding comes from as reading it again would', async () => {
    const { edits, showing } = editing({
      'a.txt': Buffer.from('caf\xe9\n', 'latin1'),
    });
    const page = new EditorPage();
    showing.push(page);
    await edits.show(page, '1', 'a.txt');
    await edits.receive(page, { type: 'readEdited', tab: '1' });
    assert.strictEqual(page.last('editing')?.encoding, 'windows-1252');

    await edits.receive(page, {
      type: 'saveIn',
      tab: '1',
      encoding: 'utf-8',
      bom: false,
    });
    await edits.receive(page, { type: 'saveText', tab: '1' });
    assert.strictEqual(page.last('editing')?.encoding, 'utf-8');
    assert.strictEqual(page.last('editing')?.onDisk, undefined);
    assert.deepStrictEqual(page.last('editing')?.encodingSources, [
      { kind: 'chosen' },
      { kind: 'bom' },
      { kind: 'utf16' },
      { kind: 'utf8', encoding: 'utf-8' },
      { kind: 'codePage', encoding: 'windows-1252' },
    ]);

    await edits.receive(page, {
      type: 'saveIn',
      tab: '1',
      encoding: 'windows-1250',
      bom: false,
    });
    await edits.receive(page, { type: 'saveText', tab: '1' });
    assert.deepStrictEqual(page.last('editing')?.encodingSources?.[0], {
      kind: 'chosen',
      encoding: 'windows-1250',
    });
  });

  test('tells the page to trim the lines edited and end the file with a line break as saved where the .editorconfig says so', async () => {
    const { edits } = editing({ 'a.txt': 'one' }, () =>
      Promise.resolve({
        ending: 'lf',
        encoding: 'utf-8',
        bom: false,
        fallbackIndent: '    ',
        charsets: [],
        trimTrailingWhitespace: true,
        insertFinalNewline: true,
      }),
    );
    const page = new EditorPage();
    await edits.show(page, '1', 'a.txt');
    await edits.receive(page, { type: 'readEdited', tab: '1' });
    const shown = page.last('editedText')?.shown;
    assert.strictEqual(shown?.trimTrailingWhitespace, true);
    assert.strictEqual(shown?.insertFinalNewline, true);
  });

  test('applies trimTrailingWhitespace and insertFinalNewline on direct main saves like saveUnsaved without touching unedited lines', async () => {
    const { edits, saved, showing } = editing(
      { 'a.txt': 'untouched  \ntwo  \nthree' },
      () =>
        Promise.resolve({
          ending: 'lf',
          encoding: 'utf-8',
          bom: false,
          fallbackIndent: '    ',
          charsets: [],
          trimTrailingWhitespace: true,
          insertFinalNewline: true,
        }),
    );
    const page = new EditorPage();
    showing.push(page);
    await edits.show(page, '1', 'a.txt');
    await edits.receive(page, { type: 'readEdited', tab: '1' });
    await edits.receive(
      page,
      editFrom(page, '1', [
        { from: 12, insert: 'X' },
        { from: 23, insert: '  ' },
      ]),
    );
    assert.strictEqual(await edits.save(page, '1'), true);
    assert.deepStrictEqual(saved, [
      {
        file: 'a.txt',
        bytes: 'untouched  \nXtwo\nthree\n',
        overwrite: false,
      },
    ]);
  });

  test('does not apply saving fixes or broadcast reloaded when encoding or saving fails, and preserves concurrent edits made during an in-flight save', async () => {
    const unencodable = editing({ 'a.txt': 'caf\xe9\n' }, trimRules);
    const unencodablePage = new EditorPage();
    unencodable.showing.push(unencodablePage);
    await unencodable.edits.show(unencodablePage, '1', 'a.txt');
    await unencodable.edits.receive(unencodablePage, {
      type: 'readEdited',
      tab: '1',
    });
    await unencodable.edits.receive(
      unencodablePage,
      editFrom(unencodablePage, '1', { from: 5, insert: '中  ' }),
    );
    const reloadedBeforeUnencodable = unencodablePage.messages.filter(
      (each) => each.type === 'editedText' && each.reloaded === true,
    ).length;
    assert.strictEqual(
      await unencodable.edits.save(unencodablePage, '1'),
      false,
    );
    assert.strictEqual(unencodable.edits.unsaved('1'), true);
    assert.strictEqual(
      unencodablePage.messages.filter(
        (each) => each.type === 'editedText' && each.reloaded === true,
      ).length,
      reloadedBeforeUnencodable,
    );
    await unencodable.edits.receive(unencodablePage, {
      type: 'readEdited',
      tab: '1',
    });
    assert.strictEqual(
      unencodablePage.last('editedText')?.shown.text,
      'café\n中  ',
    );
    assert.strictEqual(unencodablePage.last('editedText')?.shown.version, 1);

    const readOnlyRecovery = fakeRecovery();
    const readOnlyCase = editing(
      { 'read-only.txt': 'one\n' },
      trimRules,
      undefined,
      readOnlyRecovery.recovery,
    );
    const readOnlyPage = new EditorPage();
    readOnlyCase.showing.push(readOnlyPage);
    await readOnlyCase.edits.show(readOnlyPage, '1', 'read-only.txt');
    await readOnlyCase.edits.receive(readOnlyPage, {
      type: 'readEdited',
      tab: '1',
    });
    await readOnlyCase.edits.receive(
      readOnlyPage,
      editFrom(readOnlyPage, '1', { from: 4, insert: '  ' }),
    );
    assert.strictEqual(readOnlyCase.edits.unsaved('1'), true);
    assert.ok('editor 1' in readOnlyRecovery.copies());
    const reloadedBeforeReadOnly = readOnlyPage.messages.filter(
      (each) => each.type === 'editedText' && each.reloaded === true,
    ).length;
    assert.strictEqual(await readOnlyCase.edits.save(readOnlyPage, '1'), false);
    assert.strictEqual(readOnlyPage.last('askOverwrite')?.tab, '1');
    assert.strictEqual(readOnlyCase.edits.unsaved('1'), true);
    assert.ok('editor 1' in readOnlyRecovery.copies());
    assert.strictEqual(
      readOnlyPage.messages.filter(
        (each) => each.type === 'editedText' && each.reloaded === true,
      ).length,
      reloadedBeforeReadOnly,
    );
    await readOnlyCase.edits.receive(readOnlyPage, {
      type: 'readEdited',
      tab: '1',
    });
    assert.strictEqual(readOnlyPage.last('editedText')?.shown.text, 'one\n  ');
    assert.strictEqual(readOnlyPage.last('editedText')?.shown.version, 1);
    assert.strictEqual(
      await readOnlyCase.edits.save(readOnlyPage, '1', { readOnly: true }),
      true,
    );
    assert.strictEqual(readOnlyCase.edits.unsaved('1'), false);
    assert.deepStrictEqual(readOnlyRecovery.copies(), {});
    assert.strictEqual(readOnlyPage.last('textSaved')?.version, 2);
    assert.notStrictEqual(readOnlyPage.last('textSaved')?.changes, undefined);
    assert.strictEqual(readOnlyPage.last('editing')?.version, 2);
    await readOnlyCase.edits.receive(readOnlyPage, {
      type: 'readEdited',
      tab: '1',
    });
    assert.strictEqual(readOnlyPage.last('editedText')?.shown.text, 'one\n');

    const keptBeside = editing({ 'kept-beside.txt': 'one\n' }, trimRules);
    const keptBesidePage = new EditorPage();
    keptBeside.showing.push(keptBesidePage);
    await keptBeside.edits.show(keptBesidePage, '1', 'kept-beside.txt');
    await keptBeside.edits.receive(keptBesidePage, {
      type: 'readEdited',
      tab: '1',
    });
    await keptBeside.edits.receive(
      keptBesidePage,
      editFrom(keptBesidePage, '1', { from: 4, insert: 'X  ' }),
    );
    const reloadedBeforeKept = keptBesidePage.messages.filter(
      (each) => each.type === 'editedText' && each.reloaded === true,
    ).length;
    assert.strictEqual(await keptBeside.edits.save(keptBesidePage, '1'), false);
    assert.strictEqual(keptBeside.edits.unsaved('1'), true);
    assert.strictEqual(
      keptBesidePage.messages.filter(
        (each) => each.type === 'editedText' && each.reloaded === true,
      ).length,
      reloadedBeforeKept,
    );
    await keptBeside.edits.receive(keptBesidePage, {
      type: 'readEdited',
      tab: '1',
    });
    assert.strictEqual(
      keptBesidePage.last('editedText')?.shown.text,
      'one\nX  ',
    );
    assert.strictEqual(keptBesidePage.last('editedText')?.shown.version, 1);

    const concurrentRecovery = fakeRecovery();
    const concurrent = editing(
      { 'a.txt': 'one\n' },
      trimRules,
      undefined,
      concurrentRecovery.recovery,
    );
    const concurrentPage = new EditorPage();
    concurrent.showing.push(concurrentPage);
    await concurrent.edits.show(concurrentPage, '1', 'a.txt');
    await concurrent.edits.receive(concurrentPage, {
      type: 'readEdited',
      tab: '1',
    });
    await concurrent.edits.receive(
      concurrentPage,
      editFrom(concurrentPage, '1', { from: 4, insert: 'A  ' }),
    );
    const gate = Promise.withResolvers<void>();
    concurrent.saving.until = gate.promise;
    const reloadedBeforeConcurrent = concurrentPage.messages.filter(
      (each) => each.type === 'editedText' && each.reloaded === true,
    ).length;
    const savedBeforeConcurrent = concurrentPage.messages.filter(
      (each) => each.type === 'textSaved',
    ).length;
    const firstSave = concurrent.edits.save(concurrentPage, '1');
    await settled();
    await concurrent.edits.receive(concurrentPage, typed(1, 'B', 7));
    gate.resolve();
    assert.strictEqual(await firstSave, true);
    assert.strictEqual(concurrent.saved[0]?.bytes, 'one\nA');
    assert.strictEqual(concurrent.edits.unsaved('1'), true);
    assert.strictEqual(
      concurrentPage.messages.filter((each) => each.type === 'textSaved')
        .length,
      savedBeforeConcurrent,
    );
    assert.strictEqual(
      ownPropertyOf(concurrentRecovery.copies()['editor 1'], 'stamp'),
      bytesVersion(Buffer.from('one\nA')),
    );
    assert.strictEqual(
      concurrentPage.messages.filter(
        (each) => each.type === 'editedText' && each.reloaded === true,
      ).length,
      reloadedBeforeConcurrent,
    );
    concurrent.saving.until = undefined;
    assert.strictEqual(await concurrent.edits.save(concurrentPage, '1'), true);
    assert.strictEqual(concurrent.saved[1]?.bytes, 'Bone\nA');
    assert.strictEqual(concurrent.edits.unsaved('1'), false);

    const cleanReadOnlyRecovery = fakeRecovery();
    const cleanReadOnly = editing(
      { 'read-only.txt': 'one  \n' },
      trimRules,
      undefined,
      cleanReadOnlyRecovery.recovery,
    );
    const cleanReadOnlyPage = new EditorPage();
    cleanReadOnly.showing.push(cleanReadOnlyPage);
    await cleanReadOnly.edits.show(cleanReadOnlyPage, '1', 'read-only.txt');
    await cleanReadOnly.edits.receive(cleanReadOnlyPage, {
      type: 'readEdited',
      tab: '1',
    });
    await cleanReadOnly.edits.receive(
      cleanReadOnlyPage,
      editFrom(cleanReadOnlyPage, '1', { from: 2, to: 3, insert: 'e' }),
    );
    assert.strictEqual(cleanReadOnly.edits.unsaved('1'), false);
    assert.strictEqual(
      await cleanReadOnly.edits.save(cleanReadOnlyPage, '1'),
      false,
    );
    assert.strictEqual(cleanReadOnly.edits.unsaved('1'), false);
    assert.deepStrictEqual(cleanReadOnlyRecovery.copies(), {});
    assert.strictEqual(
      await cleanReadOnly.edits.save(cleanReadOnlyPage, '1', {
        readOnly: true,
      }),
      true,
    );
    assert.strictEqual(cleanReadOnly.saved[0]?.bytes, 'one\n');
    assert.notStrictEqual(
      cleanReadOnlyPage.last('textSaved')?.changes,
      undefined,
    );
    await cleanReadOnly.edits.receive(cleanReadOnlyPage, {
      type: 'readEdited',
      tab: '1',
    });
    assert.strictEqual(
      cleanReadOnlyPage.last('editedText')?.shown.text,
      'one\n',
    );
  });

  test('bumps generation when saving fixes commit via textSaved and keeps state consistent on NotPutBack and savedReadOf failures', async () => {
    const genCase = editing({ 'a.txt': 'one' }, () =>
      Promise.resolve({
        ending: 'lf' as const,
        encoding: 'utf-8' as const,
        bom: false,
        fallbackIndent: '    ',
        charsets: [],
        insertFinalNewline: true as const,
      }),
    );
    const genPage = new EditorPage();
    genCase.showing.push(genPage);
    await genCase.edits.show(genPage, '1', 'a.txt');
    await genCase.edits.receive(genPage, { type: 'readEdited', tab: '1' });
    const initialGen = genPage.last('editedText')?.shown.generation ?? 0;
    await genCase.edits.receive(
      genPage,
      editFrom(genPage, '1', { from: 0, insert: 'a' }),
    );
    assert.strictEqual(await genCase.edits.save(genPage, '1'), true);
    const saved = genPage.last('textSaved');
    assert.strictEqual(saved?.version, 2);
    assert.strictEqual(saved?.fromGeneration, initialGen);
    assert.notStrictEqual(saved?.generation ?? 0, initialGen);
    assert.notStrictEqual(saved?.changes, undefined);
    assert.strictEqual(genPage.last('editing')?.version, 2);
    assert.strictEqual(genPage.last('editing')?.generation, saved?.generation);
    await genCase.edits.receive(genPage, {
      type: 'editText',
      tab: '1',
      update: {
        version: 2,
        generation: initialGen,
        changes: ChangeSet.of({ from: 0, insert: 'c' }, 5).toJSON(),
      },
    });
    assert.strictEqual(genCase.edits.unsaved('1'), false);
    assert.strictEqual(genPage.last('editedText')?.shown.text, 'aone\n');
    await genCase.edits.receive(genPage, {
      type: 'editState',
      tab: '1',
      version: 2,
      generation: initialGen,
      state: '{"stale":true}',
    });
    await genCase.edits.receive(genPage, { type: 'readEdited', tab: '1' });
    assert.strictEqual(genPage.last('editedText')?.state, undefined);

    const notPutBack = editing({ 'a.txt': 'one\n' }, trimRules);
    const notPutBackPage = new EditorPage();
    notPutBack.showing.push(notPutBackPage);
    await notPutBack.edits.show(notPutBackPage, '1', 'a.txt');
    await notPutBack.edits.receive(notPutBackPage, {
      type: 'readEdited',
      tab: '1',
    });
    await notPutBack.edits.receive(
      notPutBackPage,
      editFrom(notPutBackPage, '1', { from: 4, insert: 'A  ' }),
    );
    Object.assign(notPutBack.access, {
      saveFile: () => Promise.reject(new NotPutBack()),
    });
    const reloadedBeforeNotPutBack = notPutBackPage.messages.filter(
      (each) => each.type === 'editedText' && each.reloaded === true,
    ).length;
    assert.strictEqual(await notPutBack.edits.save(notPutBackPage, '1'), false);
    assert.strictEqual(notPutBack.edits.unsaved('1'), true);
    assert.strictEqual(
      notPutBackPage.messages.filter(
        (each) => each.type === 'editedText' && each.reloaded === true,
      ).length,
      reloadedBeforeNotPutBack,
    );

    const failedReadRecovery = fakeRecovery();
    const failedRead = editing(
      { 'a.txt': 'one\n' },
      trimRules,
      undefined,
      failedReadRecovery.recovery,
    );
    const failedReadPage = new EditorPage();
    failedRead.showing.push(failedReadPage);
    await failedRead.edits.show(failedReadPage, '1', 'a.txt');
    await failedRead.edits.receive(failedReadPage, {
      type: 'readEdited',
      tab: '1',
    });
    await failedRead.edits.receive(
      failedReadPage,
      editFrom(failedReadPage, '1', { from: 4, insert: 'A  ' }),
    );
    Object.assign(failedRead.access, {
      codePage: () => Promise.reject(new Error('code page failed')),
    });
    const reloadedBeforeFailedRead = failedReadPage.messages.filter(
      (each) => each.type === 'editedText' && each.reloaded === true,
    ).length;
    await assert.rejects(failedRead.edits.save(failedReadPage, '1'));
    assert.strictEqual(failedRead.edits.unsaved('1'), true);
    assert.ok('editor 1' in failedReadRecovery.copies());
    assert.strictEqual(
      failedReadPage.messages.filter(
        (each) => each.type === 'editedText' && each.reloaded === true,
      ).length,
      reloadedBeforeFailedRead,
    );
    await failedRead.edits.receive(failedReadPage, {
      type: 'readEdited',
      tab: '1',
    });
    assert.strictEqual(
      failedReadPage.last('editedText')?.shown.text,
      'one\nA  ',
    );
    assert.strictEqual(failedReadPage.last('editedText')?.shown.version, 1);
  });
});
