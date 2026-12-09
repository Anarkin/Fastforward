import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterEach, beforeEach, suite, test, vi } from 'vitest';
import { brand } from '../../../../../lib/shared/brand';
import { strings } from '../../../../../lib/shared/strings';
import { waitFor } from '../../../../helpers/fixtures';
import { removeFolder, tempFolder } from '../../../../helpers/tempFolders';
import { commander, tab } from './commanderFixtures';
import { at, file, root } from './entryFixtures';
import { archiveItem, zipped } from './fakeArchives';

suite('Commander archive copy cleanup and leak prevention', () => {
  let copiesFolder: string;

  beforeEach(() => {
    copiesFolder = tempFolder('archive-copy-leaks');
  });

  afterEach(() => {
    vi.restoreAllMocks();
    removeFolder(copiesFolder);
  });

  const viewedEntries = () => {
    const viewedDir = path.join(copiesFolder, 'viewed');
    return fs.existsSync(viewedDir) ? fs.readdirSync(viewedDir) : [];
  };

  const workEntries = () =>
    fs
      .readdirSync(copiesFolder)
      .filter((name) => name !== 'viewed')
      .toSorted();

  test('removes extracted copy folder in viewedCopies when editRefusal refuses or throws', async () => {
    const made = commander({ [root]: [file('a.zip')] });
    made.archived.set(at('a.zip'), [...zipped]);
    made.copies.folder = copiesFolder;
    await made.tool.show(made.page, tab);
    await made.send({
      type: 'enterArchive',
      tab: '1',
      side: 'right',
      name: 'a.zip',
    });

    made.editRefusal.check = () => Promise.resolve('File is binary');
    await made.send({
      type: 'editFile',
      tab: '1',
      side: 'right',
      name: 'top.txt',
    });
    await made.settled();

    assert.deepStrictEqual(made.edited, []);
    assert.deepStrictEqual(made.notices, [
      { level: 'error', message: 'File is binary' },
    ]);
    assert.deepStrictEqual(viewedEntries(), []);

    made.editRefusal.check = () => Promise.reject(new Error('stat failed'));
    await assert.rejects(
      made.send({
        type: 'editFile',
        tab: '1',
        side: 'right',
        name: 'top.txt',
      }),
      /stat failed/,
    );
    assert.deepStrictEqual(viewedEntries(), []);
  });

  test('removes the first extracted compare copy and forgets takenEntries when the second extraction is cancelled, refused, or throws', async () => {
    const made = commander({ [root]: [file('a.zip'), file('b.zip')] });
    made.archived.set(at('a.zip'), [archiveItem('first.txt')]);
    made.archived.set(at('b.zip'), [
      { ...archiveItem('second.txt'), encrypted: true },
    ]);
    made.secrets.set(at('b.zip'), 'pw');
    made.copies.folder = copiesFolder;
    await made.tool.show(made.page, tab);
    await made.send({
      type: 'enterArchive',
      tab: '1',
      side: 'left',
      name: 'a.zip',
    });
    await made.send({
      type: 'enterArchive',
      tab: '1',
      side: 'right',
      name: 'b.zip',
    });

    const extractedFolders: string[] = [];
    const originalExtract = made.archives.extract.bind(made.archives);
    made.archives.extract = async (archive, paths, options) => {
      const result = await originalExtract(archive, paths, options);
      if (result.kind === 'extracted') {
        extractedFolders.push(result.folder);
      }
      return result;
    };

    const comparing = made.send({
      type: 'compare',
      tab: '1',
      files: [
        { side: 'left', folder: at('a.zip'), name: 'first.txt' },
        { side: 'right', folder: at('b.zip'), name: 'second.txt' },
      ],
    });
    await waitFor(
      () => made.page.of('askPassword').length === 1,
      'password prompt for second compare file',
    );
    await made.send({
      type: 'password',
      ask: made.page.of('askPassword')[0]?.ask ?? 0,
    });
    await comparing;
    await made.settled();

    assert.deepStrictEqual(made.compared, []);
    assert.deepStrictEqual(viewedEntries(), []);
    const cancelledFirstCopy = path.join(
      extractedFolders[0] ?? '',
      'first.txt',
    );
    made.tabs.push({ id: '9', tool: 'viewer', root: cancelledFirstCopy });
    await made.send({
      type: 'view',
      tab: '1',
      side: 'left',
      name: 'first.txt',
    });
    assert.strictEqual(made.tabs[0]?.root, cancelledFirstCopy);
    made.tabs.splice(0);
    for (const viewed of made.viewed) {
      made.tool.viewClosed(viewed);
    }
    await made.settled();
    assert.deepStrictEqual(viewedEntries(), []);

    made.archives.usePassword(at('b.zip'), 'pw');
    made.archives.extract = async (archive, paths, options) => {
      if (archive.file === at('b.zip')) {
        return { kind: 'refused', reason: 'CRC error' };
      }
      return originalExtract(archive, paths, options);
    };
    await made.send({
      type: 'compare',
      tab: '1',
      files: [
        { side: 'left', folder: at('a.zip'), name: 'first.txt' },
        { side: 'right', folder: at('b.zip'), name: 'second.txt' },
      ],
    });
    assert.deepStrictEqual(made.compared, []);
    assert.deepStrictEqual(viewedEntries(), []);

    made.archives.extract = async (archive, paths, options) => {
      if (archive.file === at('b.zip')) {
        throw new Error('extract boom');
      }
      return originalExtract(archive, paths, options);
    };
    await assert.rejects(
      made.send({
        type: 'compare',
        tab: '1',
        files: [
          { side: 'left', folder: at('a.zip'), name: 'first.txt' },
          { side: 'right', folder: at('b.zip'), name: 'second.txt' },
        ],
      }),
      /extract boom/,
    );
    assert.deepStrictEqual(viewedEntries(), []);
  });

  test('removes partial viewedCopies folder when extraction refuses without needsPassword, throws, or itemsAt throws', async () => {
    const made = commander({ [root]: [file('a.zip')] });
    made.archived.set(at('a.zip'), [...zipped]);
    made.copies.folder = copiesFolder;
    await made.tool.show(made.page, tab);
    await made.send({
      type: 'enterArchive',
      tab: '1',
      side: 'right',
      name: 'a.zip',
    });

    const originalExtract = made.archives.extract.bind(made.archives);
    made.archives.extract = async (_archive, _paths, options) => {
      if (options?.into !== undefined) {
        fs.mkdirSync(options.into, { recursive: true });
        fs.writeFileSync(path.join(options.into, 'partial.txt'), 'corrupt');
      }
      return { kind: 'refused', reason: 'CRC error' };
    };
    await made.send({
      type: 'view',
      tab: '1',
      side: 'right',
      name: 'top.txt',
    });
    await made.settled();

    assert.deepStrictEqual(made.viewed, []);
    assert.deepStrictEqual(made.notices, [
      {
        level: 'error',
        message: strings.commander.couldNotExtract('CRC error'),
      },
    ]);
    assert.deepStrictEqual(viewedEntries(), []);

    made.archives.extract = async (_archive, _paths, options) => {
      if (options?.into !== undefined) {
        fs.mkdirSync(options.into, { recursive: true });
        fs.writeFileSync(path.join(options.into, 'partial.txt'), 'boom');
      }
      throw new Error('7z crashed');
    };
    await assert.rejects(
      made.send({
        type: 'view',
        tab: '1',
        side: 'right',
        name: 'top.txt',
      }),
      /7z crashed/,
    );
    assert.deepStrictEqual(viewedEntries(), []);

    made.archives.extract = originalExtract;
    made.notices.length = 0;
    vi.spyOn(fs.promises, 'readdir').mockRejectedValueOnce(
      new Error('readdir boom'),
    );
    await made.send({
      type: 'view',
      tab: '1',
      side: 'right',
      name: 'top.txt',
    });
    assert.deepStrictEqual(made.notices, [
      {
        level: 'error',
        message: strings.commander.couldNotExtract(
          strings.commander.nothingTakenOut,
        ),
      },
    ]);
    assert.deepStrictEqual(viewedEntries(), []);
  });

  test('cleans up copies and releases archives when openView, openEdit, or openCompare rejects without a holding tab, and preserves them if a tab already holds them', async () => {
    const made = commander({ [root]: [file('a.zip'), file('disk.txt')] });
    made.archived.set(at('a.zip'), [...zipped]);
    made.copies.folder = copiesFolder;
    await made.tool.show(made.page, tab);
    await made.send({
      type: 'enterArchive',
      tab: '1',
      side: 'right',
      name: 'a.zip',
    });

    made.tool.attach({
      ...made.shell,
      openView: () => Promise.reject(new Error('view failed')),
      openEdit: async () => {
        await made.send({ type: 'open', tab: '1', side: 'right', name: '..' });
        throw new Error('edit failed');
      },
      openCompare: () => Promise.reject(new Error('compare failed')),
    });

    await assert.rejects(
      made.send({ type: 'view', tab: '1', side: 'right', name: 'top.txt' }),
      /view failed/,
    );
    assert.deepStrictEqual(viewedEntries(), []);

    await assert.rejects(
      made.send({
        type: 'compare',
        tab: '1',
        files: [
          { side: 'right', folder: at('a.zip'), name: 'top.txt' },
          { side: 'left', folder: root, name: 'disk.txt' },
        ],
      }),
      /compare failed/,
    );
    assert.deepStrictEqual(viewedEntries(), []);

    made.releasedArchives.length = 0;
    await assert.rejects(
      made.send({
        type: 'editFile',
        tab: '1',
        side: 'right',
        name: 'top.txt',
      }),
      /edit failed/,
    );
    assert.deepStrictEqual(viewedEntries(), []);
    assert.ok(
      made.releasedArchives.some(
        (each) =>
          each.candidates.includes(at('a.zip')) &&
          !each.kept.includes(at('a.zip')),
      ),
    );

    await made.send({
      type: 'enterArchive',
      tab: '1',
      side: 'right',
      name: 'a.zip',
    });
    made.releasedArchives.length = 0;
    await assert.rejects(
      made.send({
        type: 'newFile',
        tab: '1',
        side: 'right',
        name: 'fresh.txt',
      }),
      /edit failed/,
    );
    assert.deepStrictEqual(viewedEntries(), []);
    assert.ok(
      made.releasedArchives.some(
        (each) =>
          each.candidates.includes(at('a.zip')) &&
          !each.kept.includes(at('a.zip')),
      ),
    );

    await made.send({
      type: 'enterArchive',
      tab: '1',
      side: 'right',
      name: 'a.zip',
    });
    let heldEditCopy: string | undefined;
    let heldViewCopy: string | undefined;
    let heldCompareCopy: string | undefined;
    made.tool.attach({
      ...made.shell,
      openEdit: (_page, fileEdited) => {
        heldEditCopy = fileEdited;
        made.tabs.push({ id: 'e1', tool: 'editor', root: fileEdited });
        return Promise.reject(new Error('show edit failed'));
      },
      openView: (_page, fileViewed) => {
        heldViewCopy = fileViewed;
        made.tabs.push({ id: 'v1', tool: 'viewer', root: fileViewed });
        return Promise.reject(new Error('show view failed'));
      },
      openCompare: (_page, files) => {
        heldCompareCopy = files.old;
        made.tabs.push({ id: 'c1', tool: 'diff', compare: files });
        return Promise.reject(new Error('show compare failed'));
      },
    });

    await assert.rejects(
      made.send({
        type: 'editFile',
        tab: '1',
        side: 'right',
        name: 'top.txt',
      }),
      /show edit failed/,
    );
    assert.ok(heldEditCopy !== undefined && fs.existsSync(heldEditCopy));
    assert.strictEqual(made.tool.readOnlyCopy(heldEditCopy), false);

    await assert.rejects(
      made.send({ type: 'view', tab: '1', side: 'right', name: 'top.txt' }),
      /show view failed/,
    );
    assert.ok(heldViewCopy !== undefined && fs.existsSync(heldViewCopy));

    await assert.rejects(
      made.send({
        type: 'compare',
        tab: '1',
        files: [
          { side: 'right', folder: at('a.zip'), name: 'top.txt' },
          { side: 'left', folder: root, name: 'disk.txt' },
        ],
      }),
      /show compare failed/,
    );
    assert.ok(heldCompareCopy !== undefined && fs.existsSync(heldCompareCopy));
  });

  test('writes copy mark beside work folder on nested archive open and rolls back watcher, mark, archive pin, and work folder when openFile fails', async () => {
    const made = commander({ [root]: [file('a.zip')] });
    made.archived.set(at('a.zip'), [
      archiveItem('docs/readme.md'),
      archiveItem('unknown.xyz'),
    ]);
    made.copies.folder = copiesFolder;
    await made.tool.show(made.page, tab);
    await made.send({
      type: 'enterArchive',
      tab: '1',
      side: 'right',
      name: 'a.zip',
    });

    made.releasedArchives.length = 0;
    await made.send({
      type: 'open',
      tab: '1',
      side: 'right',
      name: 'unknown.xyz',
    });
    assert.strictEqual(made.notices.length, 1);
    assert.deepStrictEqual(workEntries(), []);
    assert.ok(
      made.watched().every((folder) => !folder.startsWith(copiesFolder)),
    );
    assert.ok(
      made.releasedArchives.some((each) =>
        each.candidates.includes(at('a.zip')),
      ),
    );

    vi.spyOn(fs.promises, 'chmod').mockRejectedValueOnce(
      new Error('chmod boom'),
    );
    const readonlyCase = commander({ [root]: [file('readonly.rar')] });
    readonlyCase.archives.unchangeable = () => 'Read-only archive';
    readonlyCase.archived.set(at('readonly.rar'), [archiveItem('only.txt')]);
    readonlyCase.copies.folder = copiesFolder;
    await readonlyCase.tool.show(readonlyCase.page, tab);
    await readonlyCase.send({
      type: 'enterArchive',
      tab: '1',
      side: 'right',
      name: 'readonly.rar',
    });
    await assert.rejects(
      readonlyCase.send({
        type: 'open',
        tab: '1',
        side: 'right',
        name: 'only.txt',
      }),
      /chmod boom/,
    );
    assert.deepStrictEqual(workEntries(), []);

    await made.send({
      type: 'open',
      tab: '1',
      side: 'right',
      name: 'docs',
    });
    await made.send({
      type: 'open',
      tab: '1',
      side: 'right',
      name: 'readme.md',
    });
    const copy = made.opened.at(-1);
    assert.ok(copy !== undefined);
    const workDir = path.dirname(path.dirname(copy));
    const siblingMark = `${workDir}.${brand.slug}-copy.json`;
    assert.ok(fs.existsSync(siblingMark));
    assert.deepStrictEqual(
      JSON.parse(fs.readFileSync(siblingMark, 'utf8')).name,
      'docs/readme.md',
    );
  });

  test('forgets takenEntries metadata when a viewed archive copy is closed', async () => {
    const made = commander({ [root]: [file('a.zip')] });
    made.archived.set(at('a.zip'), [...zipped]);
    made.copies.folder = copiesFolder;
    await made.tool.show(made.page, tab);
    await made.send({
      type: 'enterArchive',
      tab: '1',
      side: 'right',
      name: 'a.zip',
    });

    await made.send({
      type: 'view',
      tab: '1',
      side: 'right',
      name: 'top.txt',
    });
    const [firstCopy] = made.viewed;
    assert.ok(firstCopy !== undefined);
    made.tool.viewClosed(firstCopy);
    await made.settled();
    assert.deepStrictEqual(viewedEntries(), []);

    made.tabs.push({ id: '9', tool: 'viewer', root: firstCopy });
    await made.send({
      type: 'view',
      tab: '1',
      side: 'right',
      name: 'top.txt',
    });
    assert.strictEqual(made.tabs[0]?.root, firstCopy);
    assert.strictEqual(made.viewed.length, 2);
  });
});
