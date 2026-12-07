import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterEach, beforeEach, suite, test, vi } from 'vitest';
import { waitFor } from '../../../../helpers/fixtures';
import { item, notPacked, readerOf } from './archivesFixtures';
import { Archives } from '../../../../../tools/commander/main/archives';
import { strings } from '../../../../../lib/shared/strings';
import type {
  ArchiveListing,
  ArchiveReader,
} from '../../../../../tools/commander/main/archiveReader';
import { removeFolder, tempFolder } from '../../../../helpers/tempFolders';

suite('Archives', () => {
  let folder: string;
  let works: number;
  const workFolder = () => {
    const work = path.join(folder, `work-${++works}`);
    fs.mkdirSync(work);
    return Promise.resolve(work);
  };

  beforeEach(() => {
    folder = tempFolder('archives');
    works = 0;
  });

  afterEach(() => {
    removeFolder(folder);
  });

  const workLeft = () =>
    fs
      .readdirSync(folder)
      .filter((name) => name.startsWith('work-'))
      .toSorted();

  test('refuses to delete or rename an entry whose name goes through a folder of a dot, as a tar made of ./ keeps, saying why, as 7-Zip matches no such name, changes nothing and says it succeeded', async () => {
    const tar = path.join(folder, 'dots.tar');
    fs.writeFileSync(tar, 'tar');
    const { reader } = readerOf({
      'dots.tar': {
        kind: 'listed',
        items: [item('./a.txt'), item('b.txt')],
      },
    });
    const archives = new Archives(reader, 'linux', workFolder);
    const opened = await archives.open(tar);
    assert.ok(opened.kind === 'opened');
    const refused = {
      kind: 'refused',
      reason: strings.commander.dotEntries(tar),
    };

    assert.deepStrictEqual(
      await archives.remove(opened.archive, ['./a.txt', 'b.txt']),
      refused,
    );
    assert.deepStrictEqual(
      await archives.rename(opened.archive, './a.txt', './c.txt'),
      refused,
    );
  });

  test('opens a file the reader lists, keeping it opened while the file is unchanged, and opens it again once it changes', async () => {
    const zip = path.join(folder, 'a.zip');
    fs.writeFileSync(zip, 'first');
    const { reader, asked } = readerOf({
      'a.zip': { kind: 'listed', items: [item('docs/readme.md')] },
    });
    const archives = new Archives(reader, 'linux', workFolder);
    const first = await archives.open(zip);
    const again = await archives.open(zip);
    assert.ok(
      first.kind === 'opened' &&
        again.kind === 'opened' &&
        first.archive === again.archive,
    );
    assert.strictEqual(first.archive.source, zip);
    assert.deepStrictEqual(asked, ['list a.zip']);

    fs.writeFileSync(zip, 'changed, and longer');
    const changed = await archives.open(zip);
    assert.ok(changed.kind === 'opened' && changed.archive !== first.archive);
    assert.deepStrictEqual(asked, ['list a.zip', 'list a.zip']);
  });

  test('opens the one tar a compressed file holds as the archive, listing the files of the tar it unpacked', async () => {
    const gzip = path.join(folder, 'a.tar.gz');
    fs.writeFileSync(gzip, 'compressed');
    const { reader, asked } = readerOf({
      'a.tar.gz': { kind: 'listed', items: [item('a.tar')] },
      'a.tar': { kind: 'listed', items: [item('pkg/index.js')] },
    });
    const opened = await new Archives(reader, 'linux', workFolder).open(gzip);
    assert.ok(opened.kind === 'opened');
    assert.strictEqual(opened.archive.file, gzip);
    assert.strictEqual(
      opened.archive.source,
      path.join(folder, 'work-1', 'a.tar'),
    );
    assert.deepStrictEqual(
      opened.archive.tree.entries([])?.map((entry) => entry.name),
      ['pkg'],
    );
    assert.deepStrictEqual(asked, [
      'list a.tar.gz',
      'extract a.tar.gz a.tar',
      'list a.tar',
    ]);
  });

  test('takes the one tar an encrypted archive holds out with the password of the archive, so it opens once the password is given', async () => {
    const archive = path.join(folder, 'docs.tar.7z');
    fs.writeFileSync(archive, 'encrypted');
    const given: (string | undefined)[] = [];
    const reader: ArchiveReader = {
      ...readerOf({}).reader,
      list: (file) =>
        Promise.resolve(
          path.basename(file) === 'docs.tar'
            ? { kind: 'listed', items: [item('docs/readme.md')] }
            : {
                kind: 'listed',
                items: [item('docs.tar', { encrypted: true })],
              },
        ),
      extract: async (_file, paths, into, options) => {
        given.push(options?.password);
        if (options?.password !== 'secret') {
          return { reason: 'Wrong password', needsPassword: true };
        }
        for (const each of paths) {
          await fs.promises.writeFile(path.join(into, each), each);
        }
        return undefined;
      },
    };
    const archives = new Archives(reader, 'linux', workFolder);

    assert.deepStrictEqual(await archives.open(archive), {
      kind: 'refused',
      reason: 'Wrong password',
      needsPassword: true,
      passwordOf: archive,
    });
    archives.usePassword(archive, 'secret');
    const opened = await archives.open(archive);

    assert.ok(opened.kind === 'opened');
    assert.deepStrictEqual(
      opened.archive.tree.entries([])?.map((entry) => entry.name),
      ['docs'],
    );
    assert.deepStrictEqual(given, [undefined, 'secret']);
  });

  test('refuses what the reader refuses, a folder and a file that is gone, saying why', async () => {
    const text = path.join(folder, 'plain.txt');
    fs.writeFileSync(text, 'text');
    const { reader } = readerOf({
      'plain.txt': { kind: 'refused', reason: 'Not an archive' },
    });
    const archives = new Archives(reader, 'linux', workFolder);
    assert.deepStrictEqual(await archives.open(text), {
      kind: 'refused',
      reason: 'Not an archive',
    });
    assert.deepStrictEqual(await archives.open(folder), {
      kind: 'refused',
      reason: 'It is not a file.',
      noArchive: true,
    });
    assert.strictEqual(
      (await archives.open(path.join(folder, 'gone.zip'))).kind,
      'refused',
    );
    assert.deepStrictEqual(
      await new Archives(undefined, 'linux', workFolder).open(text),
      {
        kind: 'refused',
        reason: 'The app has no 7-Zip to open archives with.',
        noArchive: true,
      },
    );
  });

  test('opens an archive inside another from a copy taken out of it, by a path through both, the innermost archive having a folder inside it, as long as the outer archive is unchanged', async () => {
    const zip = path.join(folder, 'outer.zip');
    fs.writeFileSync(zip, 'outer');
    const { reader } = readerOf({
      'outer.zip': {
        kind: 'listed',
        items: [item('inner.zip'), item('docs/readme.md')],
      },
      'inner.zip': { kind: 'listed', items: [item('src/main.ts')] },
    });
    const archives = new Archives(reader, 'linux', workFolder);
    const outer = await archives.open(zip);
    assert.ok(outer.kind === 'opened');
    const nested = path.join(zip, 'inner.zip');

    const inner = await archives.openInside(nested, outer.archive, 'inner.zip');
    assert.ok(inner.kind === 'opened');
    assert.strictEqual(inner.archive.file, nested);
    assert.strictEqual(path.basename(inner.archive.source), 'inner.zip');
    assert.deepStrictEqual(
      inner.archive.tree.entries([])?.map((entry) => entry.name),
      ['src'],
    );
    assert.strictEqual(
      archives.within(path.join(nested, 'src'))?.archive,
      inner.archive,
    );
    assert.deepStrictEqual(archives.within(path.join(nested, 'src'))?.inner, [
      'src',
    ]);
    assert.deepStrictEqual(archives.within(path.join(zip, 'docs'))?.inner, [
      'docs',
    ]);
    const again = await archives.open(nested);
    assert.ok(again.kind === 'opened' && again.archive === inner.archive);

    fs.writeFileSync(zip, 'outer, changed since');
    assert.strictEqual((await archives.open(nested)).kind, 'refused');
    assert.strictEqual(
      archives.within(path.join(nested, 'src'))?.archive.file,
      zip,
    );
  });

  test('removes the tar it unpacked from a compressed file once the file is opened again or can be no longer, but only once no extraction from it runs, extracting from the tar unpacked since for one asked of the tar before', async () => {
    const gzip = path.join(folder, 'a.tar.gz');
    fs.writeFileSync(gzip, 'compressed');
    const listings: Record<string, ArchiveListing> = {
      'a.tar.gz': { kind: 'listed', items: [item('a.tar')] },
      'a.tar': { kind: 'listed', items: [item('index.js')] },
    };
    const extracted: string[] = [];
    const holding = Promise.withResolvers<void>();
    const reader: ArchiveReader = {
      ...readerOf(listings).reader,
      extract: async (file, paths, into) => {
        extracted.push(path.relative(folder, file));
        if (paths.includes('index.js') && extracted.length === 2) {
          await holding.promise;
        }
        for (const each of paths) {
          await fs.promises.writeFile(path.join(into, each), each);
        }
        return undefined;
      },
    };
    const archives = new Archives(reader, 'linux', workFolder);
    const first = await archives.open(gzip);
    assert.ok(first.kind === 'opened');
    const reading = archives.extract(first.archive, ['index.js']);
    await waitFor(() => extracted.length === 2, 'the extraction to start');

    fs.writeFileSync(gzip, 'compressed, changed since');
    assert.strictEqual((await archives.open(gzip)).kind, 'opened');
    assert.deepStrictEqual(workLeft(), ['work-1', 'work-2', 'work-3']);
    holding.resolve();
    assert.deepStrictEqual(await reading, {
      kind: 'extracted',
      folder: path.join(folder, 'work-2'),
    });
    assert.deepStrictEqual(workLeft(), ['work-2', 'work-3']);

    const out = path.join(folder, 'out');
    fs.mkdirSync(out);
    await archives.extract(first.archive, ['index.js'], { into: out });
    assert.strictEqual(extracted.at(-1), path.join('work-3', 'a.tar'));

    listings['a.tar.gz'] = { kind: 'refused', reason: 'Damaged' };
    fs.writeFileSync(gzip, 'compressed, and damaged since');
    assert.strictEqual((await archives.open(gzip)).kind, 'refused');
    assert.deepStrictEqual(workLeft(), ['work-2']);
  });

  test('removes the copy of an archive inside another and the tar it unpacked from it once it is opened again from the outer archive changed, or the outer archive changed drops it', async () => {
    const zip = path.join(folder, 'outer.zip');
    fs.writeFileSync(zip, 'outer');
    const { reader } = readerOf({
      'outer.zip': { kind: 'listed', items: [item('inner.tgz')] },
      'inner.tgz': { kind: 'listed', items: [item('inner.tar')] },
      'inner.tar': { kind: 'listed', items: [item('index.js')] },
    });
    const archives = new Archives(reader, 'linux', workFolder);
    const nested = path.join(zip, 'inner.tgz');
    const openedInside = async () => {
      const outer = await archives.open(zip);
      assert.ok(outer.kind === 'opened');
      return archives.openInside(nested, outer.archive, 'inner.tgz');
    };

    assert.strictEqual((await openedInside()).kind, 'opened');
    assert.deepStrictEqual(workLeft(), ['work-1', 'work-2']);
    fs.writeFileSync(zip, 'outer, changed since');
    assert.strictEqual((await openedInside()).kind, 'opened');
    assert.deepStrictEqual(workLeft(), ['work-3', 'work-4']);
    fs.writeFileSync(zip, 'outer, changed again');
    assert.strictEqual((await archives.open(nested)).kind, 'refused');
    assert.deepStrictEqual(workLeft(), []);
  });

  test('lists and extracts an archive with the password it was given until told to forget it, saying whose password is missing, the outer archive for the extraction of one inside it', async () => {
    const zip = path.join(folder, 'secret.zip');
    fs.writeFileSync(zip, 'zip');
    const seen: (string | undefined)[] = [];
    const reader: ArchiveReader = {
      pack: notPacked,
      test: notPacked,
      rename: notPacked,
      add: notPacked,
      remove: notPacked,
      list: (_file, _signal, password) => {
        seen.push(password);
        return Promise.resolve(
          password === 'right'
            ? { kind: 'listed', items: [item('inner.zip')] }
            : {
                kind: 'refused',
                reason: 'Wrong password',
                needsPassword: true,
              },
        );
      },
      extract: (_file, _paths, _into, options) => {
        seen.push(options?.password);
        return Promise.resolve({
          reason: 'Wrong password',
          needsPassword: true,
        });
      },
    };
    const archives = new Archives(reader, 'linux', workFolder);

    assert.deepStrictEqual(await archives.open(zip), {
      kind: 'refused',
      reason: 'Wrong password',
      needsPassword: true,
      passwordOf: zip,
    });
    archives.usePassword(zip, 'right');
    assert.ok(archives.hasPassword(zip));
    const opened = await archives.open(zip);
    assert.ok(opened.kind === 'opened');
    assert.deepStrictEqual(
      await archives.openInside(
        path.join(zip, 'inner.zip'),
        opened.archive,
        'inner.zip',
      ),
      {
        kind: 'refused',
        reason: 'Wrong password',
        needsPassword: true,
        passwordOf: zip,
      },
    );
    archives.usePassword(zip, undefined);
    assert.ok(!archives.hasPassword(zip));
    assert.deepStrictEqual(seen, [undefined, 'right', 'right']);
  });

  test('removes the work folder it made for an extraction the reader refused, with what was taken out into it, but not a folder it was given', async () => {
    const zip = path.join(folder, 'a.zip');
    fs.writeFileSync(zip, 'zip');
    const reader: ArchiveReader = {
      pack: notPacked,
      test: notPacked,
      rename: notPacked,
      add: notPacked,
      remove: notPacked,
      list: () => Promise.resolve({ kind: 'listed', items: [item('a.txt')] }),
      extract: async (_file, _paths, into) => {
        await fs.promises.writeFile(path.join(into, 'half.txt'), 'half');
        return { reason: 'Data Error' };
      },
    };
    const archives = new Archives(reader, 'linux', workFolder);
    const opened = await archives.open(zip);
    assert.ok(opened.kind === 'opened');
    assert.deepStrictEqual(await archives.extract(opened.archive, ['a.txt']), {
      kind: 'refused',
      reason: 'Data Error',
    });
    assert.ok(!fs.existsSync(path.join(folder, 'work-1')));
    const given = path.join(folder, 'given');
    fs.mkdirSync(given);
    await archives.extract(opened.archive, ['a.txt'], { into: given });
    assert.ok(fs.existsSync(path.join(given, 'half.txt')));
  });

  test('removes the work folder of an extraction that was stopped, with what was taken out into it, for a copy out, an archive inside an archive and the tar of a compressed file', async () => {
    const zip = path.join(folder, 'a.zip');
    const tgz = path.join(folder, 'a.tgz');
    fs.writeFileSync(zip, 'zip');
    fs.writeFileSync(tgz, 'tgz');
    const reader: ArchiveReader = {
      pack: notPacked,
      test: notPacked,
      rename: notPacked,
      add: notPacked,
      remove: notPacked,
      list: (file) =>
        Promise.resolve({
          kind: 'listed',
          items: [item(file === tgz ? 'a.tar' : 'inner.zip')],
        }),
      extract: async (_file, _paths, into) => {
        await fs.promises.writeFile(path.join(into, 'half.txt'), 'half');
        throw new Error('The operation was aborted');
      },
    };
    const archives = new Archives(reader, 'linux', workFolder);
    const worksLeft = () =>
      fs.readdirSync(folder).filter((name) => name.startsWith('work-'));

    await assert.rejects(archives.open(tgz), /aborted/);
    const opened = await archives.open(zip);
    assert.ok(opened.kind === 'opened');
    await assert.rejects(
      archives.openInside(
        path.join(zip, 'inner.zip'),
        opened.archive,
        'inner.zip',
      ),
      /aborted/,
    );
    await assert.rejects(
      archives.extract(opened.archive, ['inner.zip']),
      /aborted/,
    );
    assert.strictEqual(works, 3);
    assert.deepStrictEqual(worksLeft(), []);
  });

  test('finds the opened archive a folder is inside of, and the file a path inside an archive runs through', async () => {
    const zip = path.join(folder, 'a.zip');
    fs.writeFileSync(zip, 'zip');
    const { reader } = readerOf({
      'a.zip': { kind: 'listed', items: [item('src/app/main.ts')] },
    });
    const archives = new Archives(reader, process.platform, workFolder);
    assert.strictEqual(archives.within(zip), undefined);
    await archives.open(zip);
    assert.deepStrictEqual(
      archives.within(path.join(zip, 'src', 'app'))?.inner,
      ['src', 'app'],
    );
    assert.deepStrictEqual(archives.within(zip)?.inner, []);
    assert.strictEqual(archives.within(`${zip}x`), undefined);
    assert.strictEqual(archives.within(folder), undefined);

    assert.strictEqual(
      await archives.fileHolding(path.join(zip, 'src', 'app')),
      zip,
    );
    assert.strictEqual(await archives.fileHolding(zip), zip);
    assert.strictEqual(
      await archives.fileHolding(path.join(folder, 'gone', 'deeper')),
      undefined,
    );
  });

  test('evicts extracted work folders for released archives that are no longer kept while preserving kept archives and their outer chain', async () => {
    const tgz = path.join(folder, 'outer.tar.gz');
    fs.writeFileSync(tgz, 'compressed');
    const { reader } = readerOf({
      'outer.tar.gz': { kind: 'listed', items: [item('outer.tar')] },
      'outer.tar': { kind: 'listed', items: [item('inner.zip')] },
      'inner.zip': { kind: 'listed', items: [item('readme.md')] },
    });
    const archives = new Archives(reader, 'linux', workFolder);
    const outer = await archives.open(tgz);
    assert.ok(outer.kind === 'opened');
    const nested = path.join(tgz, 'inner.zip');
    const inner = await archives.openInside(nested, outer.archive, 'inner.zip');
    assert.ok(inner.kind === 'opened');
    assert.deepStrictEqual(workLeft(), ['work-1', 'work-2']);

    await archives.release([nested], [nested]);
    assert.deepStrictEqual(workLeft(), ['work-1', 'work-2']);

    await archives.release([nested], [tgz]);
    assert.deepStrictEqual(workLeft(), ['work-1']);
    assert.strictEqual(archives.within(nested)?.archive.file, tgz);

    await archives.release([tgz], [folder]);
    assert.deepStrictEqual(workLeft(), []);
    assert.strictEqual(archives.within(tgz), undefined);
  });

  test('does not evict an archive re-opened while another archive work folder is still being removed by release', async () => {
    const first = path.join(folder, 'first.tar.gz');
    const second = path.join(folder, 'second.tar.gz');
    fs.writeFileSync(first, 'one');
    fs.writeFileSync(second, 'two');
    const { reader } = readerOf({
      'first.tar.gz': { kind: 'listed', items: [item('first.tar')] },
      'first.tar': { kind: 'listed', items: [item('a.txt')] },
      'second.tar.gz': { kind: 'listed', items: [item('second.tar')] },
      'second.tar': { kind: 'listed', items: [item('b.txt')] },
    });
    const archives = new Archives(reader, 'linux', workFolder);
    assert.strictEqual((await archives.open(first)).kind, 'opened');
    assert.strictEqual((await archives.open(second)).kind, 'opened');
    assert.deepStrictEqual(workLeft(), ['work-1', 'work-2']);

    const realRmdir = fs.promises.rmdir.bind(fs.promises);
    const hold = Promise.withResolvers<void>();
    let paused = false;
    vi.spyOn(fs.promises, 'rmdir').mockImplementation(async (dir) => {
      if (!paused && String(dir).endsWith('work-1')) {
        paused = true;
        await hold.promise;
      }
      return realRmdir(dir);
    });
    try {
      const releasing = archives.release([first, second], []);
      await waitFor(() => paused, 'first work removal to pause');
      const reopened = await archives.open(second);
      assert.ok(reopened.kind === 'opened');
      hold.resolve();
      await releasing;
      assert.strictEqual(archives.within(second)?.archive, reopened.archive);
      assert.ok(fs.existsSync(reopened.archive.source));
    } finally {
      vi.restoreAllMocks();
    }
  });
});
