import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { changeMeaning } from '../../../../../lib/page/fileStatus';
import { namedFile, namedFolder } from '../../../../../lib/shared/sentences';
import type { FileHit } from '../../../../../tools/git/page/fileHits';
import type { FileRowLook } from '../../../../../tools/git/page/fileRowLooks';
import { fileTipAt } from '../../../../../tools/git/page/filesTips';
import { fileChange } from '../../../../helpers/gitValues';

const listBox = { left: 10, top: 20 };

const fileHit = (overrides?: Partial<FileHit>): FileHit => ({
  index: 0,
  top: 0,
  height: 18,
  width: 180,
  pinned: false,
  nameLeft: 32,
  nameWidth: 140,
  nameCut: true,
  mark: { left: 8, width: 14 },
  parts: [
    {
      text: 'very-long-file-name.ts',
      left: 32,
      width: 140,
      whole: '/repo/src/very-long-file-name.ts',
      file: true,
    },
  ],
  ...overrides,
});

const fileLook: FileRowLook = {
  kind: 'file',
  key: 'unstaged:file:src/very-long-file-name.ts',
  area: 'unstaged',
  selected: false,
  name: 'very-long-file-name.ts',
  path: 'src/very-long-file-name.ts',
  root: '/repo/src',
  depth: 1,
  change: fileChange('src/very-long-file-name.ts'),
};

const folderLook: FileRowLook = {
  kind: 'folder',
  key: 'unstaged:folder:src/deeply/nested/folder',
  area: 'unstaged',
  selected: false,
  name: 'deeply/nested/folder',
  path: 'src/deeply/nested/folder',
  root: '/repo/src',
  depth: 1,
  open: true,
  changed: true,
  dimmed: false,
};

const headerLook: FileRowLook = {
  kind: 'header',
  key: 'header:unstaged',
  area: 'unstaged',
  selected: false,
  text: 'Unstaged',
};

suite('Git files tooltips', () => {
  test('tips the change mark over its letter, the full name over a cut file or folder name, and nothing over fitting names, twisties, or headers', () => {
    const hits = [
      fileHit({ index: 0, top: 0 }),
      fileHit({
        index: 1,
        top: 18,
        mark: undefined,
        twisty: { left: 0, width: 32 },
        nameCut: true,
      }),
      fileHit({ index: 2, top: 36, nameCut: false }),
      fileHit({ index: 3, top: 54, mark: undefined, nameCut: true }),
    ];
    const looks: readonly FileRowLook[] = [
      fileLook,
      folderLook,
      fileLook,
      headerLook,
    ];
    const at = (localX: number, localY: number) =>
      fileTipAt({
        box: listBox,
        clientLeft: 2,
        clientTop: 3,
        x: listBox.left + 2 + localX,
        y: listBox.top + 3 + localY,
        hits,
        lookOf: (index) => looks[index],
      });

    assert.deepStrictEqual(at(12, 9), {
      place: '0:false:mark',
      said: changeMeaning(fileLook.change!),
      box: { left: 20, top: 23, width: 14, height: 18 },
    });

    assert.deepStrictEqual(at(80, 9), {
      place: '0:false:name',
      said: [namedFile('very-long-file-name.ts', '/repo/src')],
      box: { left: 44, top: 23, width: 140, height: 18 },
    });

    assert.strictEqual(at(10, 27), undefined);
    assert.deepStrictEqual(at(80, 27), {
      place: '1:false:name',
      said: [namedFolder('deeply/nested/folder', '/repo/src')],
      box: { left: 44, top: 41, width: 140, height: 18 },
    });

    assert.strictEqual(at(80, 45), undefined);
    assert.strictEqual(at(80, 63), undefined);
  });

  test('tips a pinned cut folder header over rows scrolled beneath it', () => {
    const hits = [
      fileHit({ index: 0, top: 0, nameCut: true }),
      fileHit({
        index: 1,
        top: 0,
        pinned: true,
        mark: undefined,
        twisty: { left: 0, width: 32 },
        nameCut: true,
      }),
    ];
    const looks: readonly FileRowLook[] = [fileLook, folderLook];
    assert.deepStrictEqual(
      fileTipAt({
        box: listBox,
        clientLeft: 0,
        clientTop: 0,
        x: listBox.left + 50,
        y: listBox.top + 9,
        hits,
        lookOf: (index) => looks[index],
      }),
      {
        place: '1:true:name',
        said: [namedFolder('deeply/nested/folder', '/repo/src')],
        box: { left: 42, top: 20, width: 140, height: 18 },
      },
    );
  });
});
