import * as assert from 'node:assert';
import { ChangeSet } from '@codemirror/state';
import { suite, test } from 'vitest';
import { plainOf } from '../../../../../lib/shared/sentences';
import { strings } from '../../../../../lib/shared/strings';
import { fakeRecovery } from '../../../../helpers/fakeRecovery';
import { EditorPage, editing } from './editingFixtures';

const typed = (version: number, insert: string, length: number) => ({
  type: 'editText' as const,
  tab: '1',
  update: {
    version,
    changes: ChangeSet.of({ from: 0, insert }, length).toJSON(),
  },
});

const copyOf = (file: string, text: string) => ({
  file,
  text,
  encoding: 'utf-8',
  bom: false,
  ending: 'lf',
  strayEndings: [],
  keptBytes: [],
});

suite('Recovering the text edited', () => {
  test('keeps a copy of the text of a tab while it differs from its file, as the text lived in memory alone and a shutdown or a crash lost it, and drops the copy once saved or closed', async () => {
    const { recovery, copies } = fakeRecovery();
    const files = { 'a.txt': 'one\n' };
    const { edits } = editing(files, undefined, undefined, recovery);
    const page = new EditorPage();
    await edits.show(page, '1', 'a.txt');
    assert.deepStrictEqual(copies(), {});

    await edits.receive(page, typed(0, 'A', 4));
    assert.deepStrictEqual(Object.keys(copies()), ['editor 1']);
    assert.strictEqual(
      Reflect.get(Object(copies()['editor 1']), 'text'),
      'Aone\n',
    );
    await edits.save(page, '1');
    assert.deepStrictEqual(copies(), {});

    await edits.receive(page, typed(1, 'B', 5));
    assert.deepStrictEqual(Object.keys(copies()), ['editor 1']);
    edits.closed('1');
    assert.deepStrictEqual(copies(), {});
  });

  test('shows the copy a run left of a tab of its file as its text not saved, line endings and all, telling so once, and saves it as edited, but leaves alone a copy of another file or one it cannot read', async () => {
    const { recovery, copies } = fakeRecovery({
      'editor 1': copyOf('a.txt', 'recovered\nline'),
      'editor 2': copyOf('other.txt', 'not this file'),
      'editor 3': { file: 'c.txt', text: 7 },
    });
    const files = { 'a.txt': 'one\r\n', 'b.txt': 'b\n', 'c.txt': 'c\n' };
    const { edits, notices } = editing(files, undefined, undefined, recovery);
    const page = new EditorPage();

    await edits.show(page, '1', 'a.txt');
    await edits.show(page, '2', 'b.txt');
    await edits.show(page, '3', 'c.txt');
    await edits.receive(page, { type: 'readEdited', tab: '1' });

    assert.strictEqual(page.last('editedText')?.shown.text, 'recovered\nline');
    assert.deepStrictEqual(
      [edits.unsaved('1'), edits.unsaved('2'), edits.unsaved('3')],
      [true, false, false],
    );
    assert.deepStrictEqual(notices, [
      plainOf(strings.editor.recovered('a.txt')),
    ]);
    assert.deepStrictEqual(Object.keys(copies()), ['editor 1']);
    await edits.show(page, '1', 'a.txt');
    assert.strictEqual(notices.length, 1);

    await edits.save(page, '1');
    assert.strictEqual(
      Buffer.from(files['a.txt']).toString('latin1'),
      'recovered\nline',
    );
  });

  test('records the pre-crash file stamp in recovery copies so post-crash disk changes trigger askChangedOnDisk on save instead of silently overwriting', async () => {
    const first = fakeRecovery();
    const files: Record<string, string> = { 'a.txt': 'one\n' };
    const before = editing(files, undefined, undefined, first.recovery);
    const page1 = new EditorPage();
    await before.edits.show(page1, '1', 'a.txt');
    await before.edits.receive(page1, typed(0, 'mine ', 4));
    const savedCopy = first.copies()['editor 1'];
    assert.ok(typeof savedCopy === 'object' && savedCopy !== null);
    assert.strictEqual(typeof Reflect.get(savedCopy, 'stamp'), 'string');

    files['a.txt'] = 'changed externally\n';
    const second = fakeRecovery({ 'editor 1': savedCopy });
    const after = editing(files, undefined, undefined, second.recovery);
    const page2 = new EditorPage();
    after.showing.push(page2);
    await after.edits.show(page2, '1', 'a.txt');

    assert.strictEqual(await after.edits.save(page2, '1'), false);
    assert.strictEqual(
      Buffer.from(files['a.txt']).toString('latin1'),
      'changed externally\n',
    );
    assert.deepStrictEqual(page2.last('askChangedOnDisk'), {
      type: 'askChangedOnDisk',
      tab: '1',
    });

    assert.strictEqual(
      await after.edits.save(page2, '1', { changed: true }),
      true,
    );
    assert.strictEqual(
      Buffer.from(files['a.txt']).toString('latin1'),
      'mine one\n',
    );
  });

  test('records a missing pre-crash file stamp so an externally created file triggers askChangedOnDisk on save, while an unchanged disk file saves cleanly', async () => {
    const first = fakeRecovery();
    const files: Record<string, string> = { 'same.txt': 'keep\n' };
    const before = editing(files, undefined, undefined, first.recovery);
    const page1 = new EditorPage();
    await before.edits.show(page1, '1', 'new.txt');
    await before.edits.receive(page1, typed(0, 'draft', 0));
    await before.edits.show(page1, '2', 'same.txt');
    await before.edits.receive(page1, {
      ...typed(0, 'ok ', 5),
      tab: '2',
    });

    files['new.txt'] = 'created outside\n';
    const second = fakeRecovery(first.copies());
    const after = editing(files, undefined, undefined, second.recovery);
    const page2 = new EditorPage();
    after.showing.push(page2);
    await after.edits.show(page2, '1', 'new.txt');
    await after.edits.show(page2, '2', 'same.txt');

    assert.strictEqual(await after.edits.save(page2, '1'), false);
    assert.strictEqual(
      Buffer.from(files['new.txt']).toString('latin1'),
      'created outside\n',
    );
    assert.deepStrictEqual(page2.last('askChangedOnDisk'), {
      type: 'askChangedOnDisk',
      tab: '1',
    });

    assert.strictEqual(await after.edits.save(page2, '2'), true);
    assert.strictEqual(
      Buffer.from(files['same.txt']).toString('latin1'),
      'ok keep\n',
    );
  });

  test('triggers askChangedOnDisk when a pre-crash existing file is deleted externally before recovery save', async () => {
    const first = fakeRecovery();
    const files: Record<string, string | Uint8Array> = {
      'gone.txt': 'before\n',
    };
    const before = editing(files, undefined, undefined, first.recovery);
    const page1 = new EditorPage();
    await before.edits.show(page1, '1', 'gone.txt');
    await before.edits.receive(page1, typed(0, 'draft ', 7));

    delete files['gone.txt'];
    const second = fakeRecovery(first.copies());
    const after = editing(files, undefined, undefined, second.recovery);
    const page2 = new EditorPage();
    after.showing.push(page2);
    await after.edits.show(page2, '1', 'gone.txt');

    assert.strictEqual(await after.edits.save(page2, '1'), false);
    assert.strictEqual(files['gone.txt'], undefined);
    assert.deepStrictEqual(page2.last('askChangedOnDisk'), {
      type: 'askChangedOnDisk',
      tab: '1',
    });

    assert.strictEqual(
      await after.edits.save(page2, '1', { changed: true }),
      true,
    );
    assert.strictEqual(
      Buffer.from(files['gone.txt']).toString('latin1'),
      'draft before\n',
    );
  });

  test('recovers a preserved copy when an initially unreadable file later becomes readable via its watcher', async () => {
    const first = fakeRecovery();
    const files: Record<string, string | Uint8Array> = { 'a.txt': 'base\n' };
    const before = editing(files, undefined, undefined, first.recovery);
    const page1 = new EditorPage();
    await before.edits.show(page1, '1', 'a.txt');
    await before.edits.receive(page1, typed(0, 'edit ', 5));
    const savedCopy = first.copies()['editor 1'];

    const second = fakeRecovery({ 'editor 1': savedCopy });
    const after = editing(
      { 'a.txt': Buffer.from([0, 1, 2, 3]) },
      undefined,
      undefined,
      second.recovery,
    );
    const page2 = new EditorPage();
    after.showing.push(page2);
    await after.edits.show(page2, '1', 'a.txt');
    assert.strictEqual(after.edits.unsaved('1', 'a.txt'), true);
    assert.notStrictEqual(second.recovery.peek('editor 1'), undefined);

    await after.changeOnDisk('a.txt', 'base\n');
    await after.edits.receive(page2, { type: 'readEdited', tab: '1' });
    assert.strictEqual(page2.last('editedText')?.shown.text, 'edit base\n');
    assert.strictEqual(after.edits.unsaved('1', 'a.txt'), true);
    assert.strictEqual(await after.edits.save(page2, '1'), true);
  });

  test('clears unsaved indicator on stale recovery copy matching disk, preserves stamp across further edits, and ignores closed in-flight opens', async () => {
    const stale = fakeRecovery({
      'editor 1': copyOf('same.txt', 'same\n'),
    });
    const staleHost = editing(
      { 'same.txt': 'same\n' },
      undefined,
      undefined,
      stale.recovery,
    );
    const stalePage = new EditorPage();
    assert.strictEqual(staleHost.edits.unsaved('1', 'same.txt'), true);
    await staleHost.edits.show(stalePage, '1', 'same.txt');
    assert.strictEqual(staleHost.edits.unsaved('1', 'same.txt'), false);
    assert.deepStrictEqual(staleHost.named, [stalePage]);

    const first = fakeRecovery();
    const files: Record<string, string | Uint8Array> = { 'a.txt': 'one\n' };
    const run1 = editing(files, undefined, undefined, first.recovery);
    const p1 = new EditorPage();
    await run1.edits.show(p1, '1', 'a.txt');
    await run1.edits.receive(p1, typed(0, 'v1 ', 4));
    const copy1 = first.copies()['editor 1'];
    const preStamp = Reflect.get(Object(copy1), 'stamp');

    files['a.txt'] = 'disk2\n';
    const second = fakeRecovery({ 'editor 1': copy1 });
    const run2 = editing(files, undefined, undefined, second.recovery);
    const p2 = new EditorPage();
    await run2.edits.show(p2, '1', 'a.txt');
    await run2.edits.receive(p2, typed(0, 'v2 ', 7));
    assert.strictEqual(
      Reflect.get(Object(second.copies()['editor 1']), 'stamp'),
      preStamp,
    );

    const closing = fakeRecovery({ 'editor 1': copyOf('slow.txt', 'kept\n') });
    const slow = editing(
      { 'slow.txt': 'disk\n' },
      undefined,
      undefined,
      closing.recovery,
    );
    const gate = Promise.withResolvers<void>();
    slow.held.set('slow.txt', gate.promise);
    const p3 = new EditorPage();
    const opening = slow.edits.show(p3, '1', 'slow.txt');
    slow.edits.closed('1');
    gate.resolve();
    await opening;
    assert.strictEqual(slow.edits.unsaved('1', 'slow.txt'), false);
  });

  test('applies trimTrailingWhitespace and insertFinalNewline to edited lines when saving a crash-recovered file', async () => {
    const { recovery } = fakeRecovery({
      'editor 1': copyOf('a.txt', 'untouched  \nedited   '),
    });
    const files: Record<string, string | Uint8Array> = {
      'a.txt': 'untouched  \noriginal',
    };
    const { edits } = editing(
      files,
      () =>
        Promise.resolve({
          ending: 'lf',
          encoding: 'utf-8',
          bom: false,
          fallbackIndent: '  ',
          charsets: [],
          trimTrailingWhitespace: true,
          insertFinalNewline: true,
        }),
      undefined,
      recovery,
    );
    const page = new EditorPage();
    await edits.show(page, '1', 'a.txt');

    assert.strictEqual(await edits.save(page, '1'), true);
    assert.strictEqual(
      Buffer.from(files['a.txt']).toString('utf8'),
      'untouched  \nedited\n',
    );
  });
});
