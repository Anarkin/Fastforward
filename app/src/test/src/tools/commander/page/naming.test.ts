import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import {
  baseNameOf,
  copyName,
  newFileProblem,
  newFolderProblem,
  paneEntryOf,
  paneSiblingsOf,
  renameProblem,
  renamedPart,
} from '../../../../../tools/commander/page/naming';
import { strings } from '../../../../../lib/shared/strings';

const entry = (name: string) => ({
  name,
  folder: false,
  link: false,
  hidden: false,
  size: 1,
  modified: 0,
});

suite('Commander naming', () => {
  test('says a name is there already when the side lists it, by case on Windows and macOS as their file systems do', () => {
    const listed = [entry('Photos'), entry('notes.txt')];
    assert.strictEqual(
      newFolderProblem('photos', listed, 'win32'),
      strings.commander.nameThere,
    );
    assert.strictEqual(
      newFolderProblem('PHOTOS', listed, 'darwin'),
      strings.commander.nameThere,
    );
    assert.strictEqual(newFolderProblem('photos', listed, 'linux'), undefined);
    assert.strictEqual(newFolderProblem('new', listed, 'win32'), undefined);
  });

  test('lets a new file be named as a file already there, which opens it, but not as a folder there or with a name the system refuses', () => {
    const listed = [entry('notes.txt'), { ...entry('docs'), folder: true }];
    assert.strictEqual(newFileProblem('notes.txt', listed, 'win32'), undefined);
    assert.strictEqual(
      newFileProblem('DOCS', listed, 'win32'),
      strings.commander.folderThere,
    );
    assert.strictEqual(newFileProblem('DOCS', listed, 'linux'), undefined);
    assert.deepStrictEqual(
      newFileProblem('con', listed, 'win32'),
      strings.commander.reservedName('con'),
    );
  });

  test('says what is wrong with a name before whether it is there', () => {
    assert.deepStrictEqual(
      newFolderProblem('con', [entry('con')], 'win32'),
      strings.commander.reservedName('con'),
    );
    assert.strictEqual(
      newFolderProblem('', [], 'linux'),
      strings.commander.noName,
    );
  });

  test('lets a name be renamed to itself in another case, saying when another file of the folder has the new name, by case on Windows and macOS', () => {
    const listed = [entry('Photos'), entry('notes.txt')];
    assert.strictEqual(
      renameProblem('photos', 'Photos', listed, 'win32'),
      undefined,
    );
    assert.strictEqual(
      renameProblem('NOTES.txt', 'Photos', listed, 'darwin'),
      strings.commander.nameThere,
    );
    assert.strictEqual(
      renameProblem('NOTES.txt', 'Photos', listed, 'linux'),
      undefined,
    );
    assert.deepStrictEqual(
      renameProblem('a/b', 'Photos', undefined, 'linux'),
      strings.commander.nameCantHold('/'),
    );
  });

  test('renames a file listed flat by its own name, after the last folder of its path, the backslash being a folder only on Windows', () => {
    assert.strictEqual(baseNameOf('docs\\deep\\a.txt', 'win32'), 'a.txt');
    assert.strictEqual(baseNameOf('docs/a.txt', 'win32'), 'a.txt');
    assert.strictEqual(
      baseNameOf('docs/back\\slash.txt', 'linux'),
      'back\\slash.txt',
    );
    assert.strictEqual(baseNameOf('a.txt', 'darwin'), 'a.txt');
  });

  test('suggests the name of a copy as the item has it while the target lists none of it, else the first free one Keep Both takes, a folder by its whole name, by case on Windows and macOS', () => {
    const listed = [entry('a.txt'), entry('a (2).txt'), entry('docs.v1')];
    assert.strictEqual(copyName('b.txt', false, listed, 'win32'), 'b.txt');
    assert.strictEqual(copyName('a.txt', false, listed, 'win32'), 'a (3).txt');
    assert.strictEqual(copyName('A.TXT', false, listed, 'win32'), 'A (3).TXT');
    assert.strictEqual(copyName('A.TXT', false, listed, 'linux'), 'A.TXT');
    assert.strictEqual(
      copyName('docs.v1', true, listed, 'win32'),
      'docs.v1 (2)',
    );
    assert.strictEqual(copyName('a.txt', false, undefined, 'win32'), 'a.txt');
  });

  test('selects the name of a file before its extension to rename it, and the whole name of a folder or of a file named by a dot', () => {
    assert.strictEqual(renamedPart('report.final.pdf', false), 16 - 4);
    assert.strictEqual(renamedPart('archive.tar.gz', true), 14);
    assert.strictEqual(renamedPart('.gitignore', false), 10);
    assert.strictEqual(renamedPart('README', false), 6);
  });

  test('resolves folder flags and same-directory siblings from pane.rows when pane.entries is empty in flat or search view', () => {
    const flatPane = {
      entries: [],
      rows: [
        { key: 'sub/docs.v1', entry: { ...entry('docs.v1'), folder: true } },
        { key: 'sub/notes.txt', entry: entry('notes.txt') },
        { key: 'other/notes.txt', entry: entry('notes.txt') },
        { key: 'top.txt', entry: entry('top.txt') },
      ],
    };
    assert.strictEqual(paneEntryOf(flatPane, 'sub/docs.v1')?.folder, true);
    assert.deepStrictEqual(
      paneSiblingsOf(flatPane, 'sub/docs.v1', 'linux')?.map(
        (each) => each.name,
      ),
      ['docs.v1', 'notes.txt'],
    );
    assert.deepStrictEqual(
      paneSiblingsOf(flatPane, undefined, 'linux')?.map((each) => each.name),
      ['top.txt'],
    );
  });
});
