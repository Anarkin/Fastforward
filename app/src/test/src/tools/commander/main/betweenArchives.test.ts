import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterEach, beforeEach, suite, test } from 'vitest';
import { copiedBetween } from '../../../../../tools/commander/main/betweenArchives';
import { strings } from '../../../../../lib/shared/strings';
import { ArchiveTree } from '../../../../../tools/commander/main/archiveTree';
import type {
  ArchiveAccess,
  Extracting,
  OpenedArchive,
} from '../../../../../tools/commander/main/archives';
import type {
  ArchiveItem,
  Packing,
} from '../../../../../tools/commander/main/archiveReader';
import { removeFolder, tempFolder } from '../../../../helpers/tempFolders';

const openedAt = (file: string): OpenedArchive => ({
  file,
  version: '1',
  source: file,
  tree: new ArchiveTree([], 'linux'),
});

const source = openedAt(path.join('C:', 'from.zip'));
const target = openedAt(path.join('D:', 'into.7z'));

const item = (itemPath: string): ArchiveItem => ({
  path: itemPath,
  folder: false,
  size: Buffer.byteLength(itemPath),
  modified: 0,
  hiddenAttribute: false,
  link: false,
  encrypted: false,
});

const rootsOf = (
  listed: readonly string[],
  paths: readonly string[],
  platform: NodeJS.Platform,
) => {
  const tree = new ArchiveTree(listed.map(item), platform);
  return paths.flatMap((each) => {
    const parts = each.split('/');
    return tree.branch(parts.slice(0, -1), parts.at(-1) ?? each) ?? [];
  });
};

const copied = (
  archives: ArchiveAccess,
  {
    paths = ['docs', 'top.txt'],
    depth = 0,
    withoutFolders = false,
    move = false,
    listed = ['docs/a.txt', 'docs/deep/b.txt', 'top.txt'],
    platform = 'linux',
  }: {
    readonly paths?: readonly string[];
    readonly depth?: number;
    readonly withoutFolders?: boolean;
    readonly move?: boolean;
    readonly listed?: readonly string[];
    readonly platform?: NodeJS.Platform;
  } = {},
) => {
  const progress: unknown[] = [];
  return {
    progress,
    done: copiedBetween(
      archives,
      {
        archive: source,
        paths,
        depth,
        withoutFolders,
        files: 3,
        bytes: 30,
        roots: rootsOf(listed, paths, platform),
        platform,
      },
      { archive: target, inner: ['into', 'here'] },
      move,
      {
        onTotals: (totals) => progress.push(['totals', totals]),
        onProgress: (each) => progress.push(['progress', each]),
      },
    ),
  };
};

suite('Copying from one archive into another', () => {
  let folder: string;
  let calls: unknown[][];
  let usedPasswords: (string | undefined)[];

  beforeEach(() => {
    folder = tempFolder('between-archives');
    calls = [];
    usedPasswords = [];
  });

  afterEach(() => {
    removeFolder(folder);
  });

  const archivesWith = ({
    staged = ['docs/a.txt', 'docs/deep/b.txt', 'top.txt'],
    extracted,
    added = () => Promise.resolve({ kind: 'packed' }),
    removed = () => Promise.resolve({ kind: 'packed' }),
  }: {
    readonly staged?: readonly string[];
    readonly extracted?: Extracting;
    readonly added?: () => Promise<Packing>;
    readonly removed?: () => Promise<Packing>;
  }): ArchiveAccess & { readonly work: string } => {
    const work = path.join(folder, 'work');
    return {
      work,
      open: () => Promise.reject(new Error('Nothing is opened here.')),
      openInside: () => Promise.reject(new Error('Nothing is opened here.')),
      usePassword: (file, password) => {
        usedPasswords.push(password);
        calls.push(['password', file]);
      },
      hasPassword: () => false,
      unchangeable: () => undefined,
      pack: () => Promise.reject(new Error('Nothing is packed here.')),
      rename: () => Promise.reject(new Error('Nothing is renamed here.')),
      addFolder: () => Promise.reject(new Error('No folder is made here.')),
      test: () => Promise.reject(new Error('Nothing is tested here.')),
      within: () => undefined,
      fileHolding: () => Promise.resolve(undefined),
      extract: (archive, paths, options) => {
        calls.push(['extract', archive.file, paths, options?.withoutFolders]);
        options?.onProgress?.({ percent: 50, files: 1, current: 'docs/a.txt' });
        for (const each of staged) {
          const file = path.join(work, ...each.split('/'));
          fs.mkdirSync(path.dirname(file), { recursive: true });
          fs.writeFileSync(file, each);
        }
        return Promise.resolve(
          extracted ?? { kind: 'extracted', folder: work },
        );
      },
      addItems: (archive, inner, from, items) => {
        calls.push([
          'add',
          archive.file,
          inner,
          path.relative(work, from),
          items,
          fs.existsSync(work),
        ]);
        return added();
      },
      remove: (archive, paths) => {
        calls.push(['remove', archive.file, paths]);
        return removed();
      },
    };
  };

  test('takes the items out of the one archive, telling how far as it goes, then adds them from where they were taken into the folder of the other, removing them once added', async () => {
    const archives = archivesWith({});
    const { done, progress } = copied(archives);

    assert.deepStrictEqual(await done, { kind: 'packed' });
    assert.deepStrictEqual(calls, [
      ['extract', source.file, ['docs', 'top.txt'], false],
      ['add', target.file, ['into', 'here'], '', ['docs', 'top.txt'], true],
    ]);
    assert.deepStrictEqual(progress, [
      ['totals', { files: 3, bytes: 30 }],
      ['progress', { percent: 50, files: 1, current: 'docs/a.txt' }],
    ]);
    assert.ok(!fs.existsSync(archives.work));
  });

  test('adds the items of a folder inside the archive from that folder where they were taken, and files listed flat from where they were taken without their folders', async () => {
    const inFolder = archivesWith({
      staged: ['docs/a.txt', 'docs/deep/b.txt'],
    });
    await copied(inFolder, {
      paths: ['docs/a.txt', 'docs/deep'],
      depth: 1,
    }).done;
    removeFolder(inFolder.work);
    await copied(archivesWith({ staged: ['a.txt', 'b.txt'] }), {
      paths: ['docs/a.txt', 'docs/deep/b.txt'],
      withoutFolders: true,
    }).done;

    assert.deepStrictEqual(
      calls.filter(([kind]) => kind === 'add'),
      [
        ['add', target.file, ['into', 'here'], 'docs', ['a.txt', 'deep'], true],
        ['add', target.file, ['into', 'here'], '', ['a.txt', 'b.txt'], true],
      ],
    );
  });

  test('deletes the items of a move from the one archive only once added to the other without a warning, saying they are kept in it when not', async () => {
    assert.deepStrictEqual(
      await copied(archivesWith({}), { move: true }).done,
      { kind: 'packed' },
    );
    assert.deepStrictEqual(calls.at(-1), [
      'remove',
      source.file,
      ['docs', 'top.txt'],
    ]);

    calls = [];
    removeFolder(path.join(folder, 'work'));
    assert.deepStrictEqual(
      await copied(
        archivesWith({
          added: () => Promise.resolve({ kind: 'refused', reason: 'Full.' }),
        }),
        { move: true },
      ).done,
      { kind: 'refused', reason: 'Full.' },
    );
    removeFolder(path.join(folder, 'work'));
    assert.deepStrictEqual(
      await copied(
        archivesWith({
          added: () =>
            Promise.resolve({ kind: 'packed', warning: 'top.txt: locked' }),
        }),
        { move: true },
      ).done,
      {
        kind: 'packed',
        warning: `top.txt: locked ${strings.commander.originalsKept}`,
      },
    );
    assert.ok(calls.every(([kind]) => kind !== 'remove'));

    removeFolder(path.join(folder, 'work'));
    assert.deepStrictEqual(
      await copied(
        archivesWith({
          removed: () =>
            Promise.resolve({ kind: 'refused', reason: 'It is read-only.' }),
        }),
        { move: true },
      ).done,
      {
        kind: 'packed',
        warning: strings.commander.movedOutKept(
          source.file,
          'It is read-only.',
        ),
      },
    );
  });

  test('deletes nothing of a move from the one archive when what was taken out of it cannot be read once added to the other, saying why it is kept in it too', async () => {
    const work = path.join(folder, 'work');
    let reason = '';
    const done = await copied(
      archivesWith({
        added: async () => {
          fs.rmSync(work, { recursive: true });
          fs.writeFileSync(work, '');
          reason = await fs.promises.readdir(work, { recursive: true }).then(
            () => '',
            (error: unknown) => (error instanceof Error ? error.message : ''),
          );
          return { kind: 'packed' };
        },
      }),
      { move: true },
    ).done;

    assert.notStrictEqual(reason, '');
    assert.deepStrictEqual(done, {
      kind: 'packed',
      warning: strings.commander.movedOutKept(source.file, reason),
    });
    assert.ok(calls.every(([kind]) => kind !== 'remove'));
  });

  test('keeps in the one archive what 7-Zip took out under another name or not at all, saying so, as Makefile and makefile land as one file where names have no case', async () => {
    assert.deepStrictEqual(
      await copied(archivesWith({ staged: ['src/Makefile', 'top.txt'] }), {
        move: true,
        paths: ['src', 'top.txt'],
        listed: ['src/Makefile', 'src/makefile', 'top.txt'],
        platform: 'win32',
      }).done,
      {
        kind: 'packed',
        warning: strings.commander.keptUnmatched(source.file, 2),
      },
    );
    assert.deepStrictEqual(calls.at(-1), ['remove', source.file, ['top.txt']]);
  });

  test('says why nothing was taken out of the one archive, forgetting a password found wrong, and adds nothing', async () => {
    assert.deepStrictEqual(
      await copied(
        archivesWith({
          staged: [],
          extracted: {
            kind: 'refused',
            reason: 'Wrong password',
            needsPassword: true,
          },
        }),
      ).done,
      {
        kind: 'refused',
        reason: strings.commander.couldNotExtract('Wrong password'),
      },
    );
    assert.deepStrictEqual(await copied(archivesWith({ staged: [] })).done, {
      kind: 'refused',
      reason: strings.commander.couldNotExtract(
        strings.commander.nothingTakenOut,
      ),
    });

    assert.deepStrictEqual(usedPasswords, [undefined]);
    assert.ok(calls.every(([kind]) => kind !== 'add'));
  });

  test('forgets cached destination and source passwords when addItems or remove reports needsPassword', async () => {
    assert.deepStrictEqual(
      await copied(
        archivesWith({
          added: () =>
            Promise.resolve({
              kind: 'refused',
              reason: 'Wrong password',
              needsPassword: true,
            }),
        }),
      ).done,
      { kind: 'refused', reason: 'Wrong password', needsPassword: true },
    );
    assert.deepStrictEqual(calls.at(-1), ['password', target.file]);

    const moved = await copied(
      archivesWith({
        removed: () =>
          Promise.resolve({
            kind: 'refused',
            reason: 'Wrong password',
            needsPassword: true,
          }),
      }),
      { move: true },
    ).done;
    assert.strictEqual(moved.kind, 'packed');
    assert.deepStrictEqual(calls.at(-1), ['password', source.file]);
    assert.deepStrictEqual(usedPasswords, [undefined, undefined]);
  });

  test('passes per-parent free lists when copying multi-parent archive search results so earlier groups do not trip takenMeanwhile on later groups', async () => {
    const freeSeen: (readonly string[] | undefined)[] = [];
    const addedGroups: (readonly string[])[] = [];
    const base = archivesWith({
      staged: ['a/sub/inside.txt', 'b/hello.txt'],
    });
    const archives: ArchiveAccess = {
      ...base,
      addItems: (_archive, _inner, _from, items, options) => {
        addedGroups.push(items);
        freeSeen.push(options?.free);
        return Promise.resolve({ kind: 'packed' });
      },
    };
    const result = await copiedBetween(
      archives,
      {
        archive: source,
        paths: ['a/sub', 'b/hello.txt'],
        depth: 0,
        withoutFolders: false,
        extractedPaths: [
          ['a', 'sub'],
          ['b', 'hello.txt'],
        ],
        files: 2,
        bytes: 20,
        roots: rootsOf(
          ['a/sub/inside.txt', 'b/hello.txt'],
          ['a/sub', 'b/hello.txt'],
          'linux',
        ),
        platform: 'linux',
      },
      { archive: target, inner: [] },
      false,
      { free: ['sub', 'hello.txt'] },
    );
    assert.strictEqual(result.kind, 'packed');
    assert.deepStrictEqual(addedGroups, [['sub'], ['hello.txt']]);
    assert.deepStrictEqual(freeSeen, [['sub'], ['hello.txt']]);
  });

  test('does not remove a rejected unsafe directory from the source archive during a partial archive-to-archive move', async () => {
    const outside = path.join(folder, 'outside');
    fs.mkdirSync(outside, { recursive: true });
    const removedPaths: (readonly string[])[] = [];
    const addedItems: (readonly string[])[] = [];
    const base = archivesWith({});
    const archives: ArchiveAccess = {
      ...base,
      extract: () => {
        const work = path.join(folder, 'partial-move');
        fs.mkdirSync(path.join(work, 'docs', 'bad-dir'), { recursive: true });
        fs.writeFileSync(path.join(work, 'docs', 'ok.txt'), 'docs/ok.txt');
        fs.writeFileSync(
          path.join(work, 'docs', 'bad-dir', 'keep.txt'),
          'docs/bad-dir/keep.txt',
        );
        fs.symlinkSync(
          outside,
          path.join(work, 'docs', 'bad-dir', 'escape'),
          'junction',
        );
        return Promise.resolve({ kind: 'extracted', folder: work });
      },
      addItems: (_archive, _inner, _from, items) => {
        addedItems.push(items);
        return Promise.resolve({ kind: 'packed' });
      },
      remove: (_archive, paths) => {
        removedPaths.push(paths);
        return Promise.resolve({ kind: 'packed' });
      },
    };
    const result = await copiedBetween(
      archives,
      {
        archive: source,
        paths: ['docs/ok.txt', 'docs/bad-dir'],
        depth: 1,
        withoutFolders: false,
        files: 2,
        bytes: 6,
        roots: rootsOf(
          ['docs/ok.txt', 'docs/bad-dir/keep.txt'],
          ['docs/ok.txt', 'docs/bad-dir'],
          process.platform,
        ),
        platform: process.platform,
      },
      { archive: target, inner: [] },
      true,
      {},
    );
    assert.strictEqual(result.kind, 'packed');
    assert.deepStrictEqual(addedItems, [['ok.txt']]);
    assert.deepStrictEqual(removedPaths, [['docs/ok.txt']]);
  });

  test('refuses moving a folder onto its ancestor within the same archive opened via a symlink or junction', async () => {
    const real = path.join(folder, 'real');
    const linked = path.join(folder, 'linked');
    fs.mkdirSync(real);
    fs.writeFileSync(path.join(real, 'wrapped.zip'), 'zip');
    fs.symlinkSync(real, linked, 'junction');
    const fromArchive = openedAt(path.join(real, 'wrapped.zip'));
    const intoArchive = openedAt(path.join(linked, 'wrapped.zip'));
    let extractedCalled = false;
    const base = archivesWith({});
    const archives: ArchiveAccess = {
      ...base,
      extract: () => {
        extractedCalled = true;
        return Promise.resolve({ kind: 'extracted', folder: base.work });
      },
    };
    const result = await copiedBetween(
      archives,
      {
        archive: fromArchive,
        paths: ['site/site'],
        depth: 1,
        withoutFolders: false,
        files: 1,
        bytes: 10,
        roots: rootsOf(
          ['site/site/site/settings.py'],
          ['site/site'],
          process.platform,
        ),
        platform: process.platform,
      },
      { archive: intoArchive, inner: [] },
      true,
      {},
    );
    assert.deepStrictEqual(result, {
      kind: 'refused',
      reason: strings.commander.movedOntoItself,
    });
    assert.strictEqual(extractedCalled, false);
  });

  test('refuses overwriting an existing entry in the target archive when extraction auto-renames duplicates or sanitizes names', async () => {
    const targetWithExisting: OpenedArchive = {
      file: path.join('D:', 'into.7z'),
      version: '1',
      source: path.join('D:', 'into.7z'),
      tree: new ArchiveTree([item('dup_1.txt'), item('a_b.txt')], 'linux'),
    };
    let addCalls = 0;
    const makeArchives = (extractedFiles: readonly string[]): ArchiveAccess => {
      const base = archivesWith({});
      return {
        ...base,
        extract: () => {
          const work = fs.mkdtempSync(path.join(folder, 'clash-work-'));
          for (const fileName of extractedFiles) {
            fs.writeFileSync(path.join(work, fileName), fileName);
          }
          return Promise.resolve({ kind: 'extracted', folder: work });
        },
        addItems: () => {
          addCalls += 1;
          return Promise.resolve({ kind: 'packed' });
        },
      };
    };

    const dupResult = await copiedBetween(
      makeArchives(['dup.txt', 'dup_1.txt']),
      {
        archive: source,
        paths: ['dup.txt'],
        depth: 0,
        withoutFolders: false,
        files: 2,
        bytes: 10,
        roots: rootsOf(['dup.txt'], ['dup.txt'], 'linux'),
        platform: 'linux',
      },
      { archive: targetWithExisting, inner: [] },
      false,
      { free: ['dup.txt'] },
    );
    assert.deepStrictEqual(dupResult, {
      kind: 'refused',
      reason: strings.commander.takenMeanwhile(['dup_1.txt']),
    });

    const sanitizedResult = await copiedBetween(
      makeArchives(['a_b.txt']),
      {
        archive: source,
        paths: ['a:b.txt'],
        depth: 0,
        withoutFolders: false,
        files: 1,
        bytes: 5,
        roots: rootsOf(['a:b.txt'], ['a:b.txt'], 'linux'),
        platform: 'linux',
      },
      { archive: targetWithExisting, inner: [] },
      false,
      { free: ['a:b.txt'] },
    );
    assert.deepStrictEqual(sanitizedResult, {
      kind: 'refused',
      reason: strings.commander.takenMeanwhile(['a_b.txt']),
    });
    assert.strictEqual(addCalls, 0);
  });

  test('cleans up read-only staging files and folders after archive-to-archive copy', async () => {
    const work = path.join(folder, 'ro-between');
    fs.mkdirSync(path.join(work, 'ro-dir'), { recursive: true });
    const roFile = path.join(work, 'ro-dir', 'item.txt');
    fs.writeFileSync(roFile, 'readonly');
    fs.chmodSync(roFile, 0o444);
    if (process.platform !== 'win32') {
      fs.chmodSync(path.join(work, 'ro-dir'), 0o555);
    }
    const base = archivesWith({});
    const archives: ArchiveAccess = {
      ...base,
      extract: () => Promise.resolve({ kind: 'extracted', folder: work }),
    };

    const result = await copiedBetween(
      archives,
      {
        archive: source,
        paths: ['ro-dir'],
        depth: 0,
        withoutFolders: false,
        files: 1,
        bytes: 8,
        roots: rootsOf(['ro-dir/item.txt'], ['ro-dir'], process.platform),
        platform: process.platform,
      },
      { archive: target, inner: [] },
      false,
      {},
    );

    assert.strictEqual(result.kind, 'packed');
    assert.strictEqual(fs.existsSync(work), false);
  });
});
