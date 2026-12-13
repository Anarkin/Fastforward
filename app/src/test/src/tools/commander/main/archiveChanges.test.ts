import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterEach, beforeEach, suite, test, vi } from 'vitest';
import { sentencesOf } from '../../../../../lib/shared/sentences';
import { strings } from '../../../../../lib/shared/strings';
import { waitFor } from '../../../../helpers/fixtures';
import { item, notPacked, readerOf } from './archivesFixtures';
import { Archives } from '../../../../../tools/commander/main/archives';
import type {
  ArchiveReader,
  Packing,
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

  test('deletes items from an archive that is a file of its own, with its password, removing the temporary archive 7-Zip left once stopped but nothing there before, and refuses one inside an archive or the tar of a compressed file', async () => {
    const zip = path.join(folder, 'a.zip');
    const tgz = path.join(folder, 'b.tgz');
    fs.writeFileSync(zip, 'zip');
    fs.writeFileSync(tgz, 'tgz');
    fs.writeFileSync(`${zip}.tmp.kept`, 'there before');
    const asked: unknown[] = [];
    let stopped = false;
    const reader: ArchiveReader = {
      pack: notPacked,
      test: notPacked,
      rename: notPacked,
      add: notPacked,
      list: (file) =>
        Promise.resolve({
          kind: 'listed',
          items: [item(file.endsWith('.tgz') ? 'b.tar' : 'inner.zip')],
        }),
      extract: async (_file, paths, into) => {
        for (const each of paths) {
          await fs.promises.writeFile(path.join(into, each), each);
        }
        return undefined;
      },
      remove: async (file, paths, options) => {
        asked.push([
          path.basename(file),
          paths,
          options.password,
          fs.readdirSync(options.listIn),
        ]);
        if (stopped) {
          fs.writeFileSync(`${file}.tmp`, 'half');
          throw new Error('The operation was aborted');
        }
        return { kind: 'packed' };
      },
    };
    const archives = new Archives(reader, 'linux', workFolder);
    const opened = await archives.open(zip);
    assert.ok(opened.kind === 'opened');
    archives.usePassword(zip, 'secret');

    assert.deepStrictEqual(await archives.remove(opened.archive, ['docs']), {
      kind: 'packed',
    });
    stopped = true;
    await assert.rejects(archives.remove(opened.archive, ['docs']), /aborted/);
    assert.deepStrictEqual(
      fs.readdirSync(folder).filter((name) => name.startsWith('a.zip')),
      ['a.zip', 'a.zip.tmp.kept'],
    );

    const inner = await archives.openInside(
      path.join(zip, 'inner.zip'),
      opened.archive,
      'inner.zip',
    );
    const tar = await archives.open(tgz);
    assert.ok(inner.kind === 'opened' && tar.kind === 'opened');
    for (const unchangeable of [inner.archive, tar.archive]) {
      assert.deepStrictEqual(await archives.remove(unchangeable, ['x']), {
        kind: 'refused',
        reason: strings.commander.archiveUnchangeable(unchangeable.file),
      });
    }
    assert.deepStrictEqual(asked, [
      ['a.zip', ['docs'], 'secret', []],
      ['a.zip', ['docs'], 'secret', []],
    ]);
  });

  test('renames an item of an archive by its path, and makes a folder in it from a folder of its own removed after, with its password', async () => {
    const zip = path.join(folder, 'a.zip');
    fs.writeFileSync(zip, 'zip');
    const asked: unknown[] = [];
    const reader: ArchiveReader = {
      pack: notPacked,
      test: notPacked,
      remove: notPacked,
      list: () =>
        Promise.resolve({ kind: 'listed', items: [item('docs/a.txt')] }),
      extract: () => Promise.resolve(undefined),
      rename: (file, from, to, options) => {
        asked.push(['rename', path.basename(file), from, to, options.password]);
        return Promise.resolve({ kind: 'packed' });
      },
      add: (file, staged, items, options) => {
        asked.push([
          'add',
          path.basename(file),
          items,
          options.password,
          items.every((each) =>
            fs.statSync(path.join(staged, ...each.split('/'))).isDirectory(),
          ),
        ]);
        return Promise.resolve({ kind: 'packed' });
      },
    };
    const archives = new Archives(reader, 'linux', workFolder);
    const opened = await archives.open(zip);
    assert.ok(opened.kind === 'opened');
    archives.usePassword(zip, 'secret');

    await archives.rename(opened.archive, 'docs/a.txt', 'docs/b.txt');
    await archives.addFolder(opened.archive, ['docs'], 'fresh');

    assert.deepStrictEqual(asked, [
      ['rename', 'a.zip', 'docs/a.txt', 'docs/b.txt', 'secret'],
      ['add', 'a.zip', ['docs/fresh'], 'secret', true],
    ]);
    assert.deepStrictEqual(
      fs.readdirSync(folder).filter((name) => name.startsWith('work-')),
      [],
    );
  });

  test('adds items to the root of an archive from the folder they are in, and into a folder of it, or files listed flat, from a folder of its own mirroring that folder, with their dates, removed after', async () => {
    const zip = path.join(folder, 'a.zip');
    const source = path.join(folder, 'source');
    fs.writeFileSync(zip, 'zip');
    fs.mkdirSync(path.join(source, 'sub', 'deep'), { recursive: true });
    fs.writeFileSync(path.join(source, 'a.txt'), 'a');
    fs.writeFileSync(path.join(source, 'sub', 'deep', 'b.txt'), 'b');
    const old = new Date(Date.UTC(2020, 0, 2));
    fs.utimesSync(path.join(source, 'a.txt'), old, old);
    const asked: unknown[] = [];
    const reader: ArchiveReader = {
      pack: notPacked,
      test: notPacked,
      remove: notPacked,
      rename: notPacked,
      list: () => Promise.resolve({ kind: 'listed', items: [item('docs/x')] }),
      extract: () => Promise.resolve(undefined),
      add: (_file, from, items) => {
        asked.push([
          from === source ? 'source' : 'staged',
          items,
          items.map((each) => {
            const staged = path.join(from, ...each.split('/'));
            const stats = fs.statSync(staged);
            return stats.isDirectory()
              ? fs
                  .readdirSync(staged, { recursive: true, encoding: 'utf8' })
                  .toSorted((one, other) => one.localeCompare(other))
              : [
                  fs.readFileSync(staged, 'utf8'),
                  stats.mtimeMs === old.getTime(),
                ];
          }),
        ]);
        return Promise.resolve({ kind: 'packed' });
      },
    };
    const archives = new Archives(reader, 'linux', workFolder);
    const opened = await archives.open(zip);
    assert.ok(opened.kind === 'opened');

    await archives.addItems(opened.archive, [], source, ['a.txt', 'sub']);
    await archives.addItems(opened.archive, ['docs'], source, ['a.txt', 'sub']);
    await archives.addItems(opened.archive, [], source, [
      path.join('sub', 'deep', 'b.txt'),
    ]);

    assert.deepStrictEqual(asked, [
      [
        'source',
        ['a.txt', 'sub'],
        [
          ['a', true],
          ['deep', path.join('deep', 'b.txt')],
        ],
      ],
      [
        'staged',
        ['docs/a.txt', 'docs/sub'],
        [
          ['a', true],
          ['deep', path.join('deep', 'b.txt')],
        ],
      ],
      ['staged', ['b.txt'], [['b', false]]],
    ]);
    assert.deepStrictEqual(
      fs.readdirSync(folder).filter((name) => name.startsWith('work-')),
      [],
    );
  });

  test('never stages a file over another of its name, so two files listed flat leave both originals as they were', async () => {
    const zip = path.join(folder, 'a.zip');
    const source = path.join(folder, 'source');
    fs.writeFileSync(zip, 'zip');
    for (const name of ['one', 'two']) {
      fs.mkdirSync(path.join(source, name), { recursive: true });
      fs.writeFileSync(path.join(source, name, 'same.txt'), name);
    }
    const reader: ArchiveReader = {
      ...readerOf({}).reader,
      list: () => Promise.resolve({ kind: 'listed', items: [item('x.txt')] }),
      add: () => Promise.resolve({ kind: 'packed' }),
    };
    const archives = new Archives(reader, 'linux', workFolder);
    const opened = await archives.open(zip);
    assert.ok(opened.kind === 'opened');

    await assert.rejects(
      archives.addItems(opened.archive, [], source, [
        path.join('one', 'same.txt'),
        path.join('two', 'same.txt'),
      ]),
    );

    assert.deepStrictEqual(
      ['one', 'two'].map((name) =>
        fs.readFileSync(path.join(source, name, 'same.txt'), 'utf8'),
      ),
      ['one', 'two'],
    );
    assert.deepStrictEqual(
      fs.readdirSync(folder).filter((name) => name.startsWith('work-')),
      [],
    );
  });

  test('changes an archive one change at a time, each once the one before it ended, failed or not, while another archive changes alongside', async () => {
    const zip = path.join(folder, 'a.zip');
    const other = path.join(folder, 'b.zip');
    fs.writeFileSync(zip, 'a');
    fs.writeFileSync(other, 'b');
    fs.writeFileSync(path.join(folder, 'new.txt'), 'new');
    const started: string[] = [];
    const ends = new Map<string, (end: Packing | Error) => void>();
    const change = (what: string) =>
      new Promise<Packing>((resolve, reject) => {
        started.push(what);
        ends.set(what, (end) => {
          if (end instanceof Error) {
            reject(end);
          } else {
            resolve(end);
          }
        });
      });
    const reader: ArchiveReader = {
      ...readerOf({}).reader,
      list: () => Promise.resolve({ kind: 'listed', items: [item('x.txt')] }),
      add: (file, _from, items) =>
        change(`add ${path.basename(file)} ${items.join(' ')}`),
      remove: (file, paths) =>
        change(`remove ${path.basename(file)} ${paths.join(' ')}`),
      rename: (file, from, to) =>
        change(`rename ${path.basename(file)} ${from} ${to}`),
    };
    const archives = new Archives(reader, 'linux', workFolder);
    const first = await archives.open(zip);
    const second = await archives.open(other);
    assert.ok(first.kind === 'opened' && second.kind === 'opened');
    const end = async (what: string, outcome: Packing | Error) => {
      await waitFor(() => ends.has(what), what);
      ends.get(what)?.(outcome);
    };

    const added = archives.addItems(first.archive, [], folder, ['new.txt']);
    const removed = archives.remove(first.archive, ['x.txt']);
    const renamed = archives.rename(first.archive, 'x.txt', 'y.txt');
    const elsewhere = archives.remove(second.archive, ['x.txt']);
    await waitFor(() => started.length >= 2, 'the first two changes');
    await new Promise((resolve) => setTimeout(resolve, 100));

    assert.deepStrictEqual(started.toSorted(), [
      'add a.zip new.txt',
      'remove b.zip x.txt',
    ]);
    await end('add a.zip new.txt', new Error('7-Zip failed.'));
    await assert.rejects(added, /7-Zip failed./);
    await end('remove a.zip x.txt', { kind: 'packed' });
    assert.deepStrictEqual(await removed, { kind: 'packed' });
    await end('rename a.zip x.txt y.txt', { kind: 'packed' });
    await end('remove b.zip x.txt', { kind: 'packed' });
    assert.deepStrictEqual(await Promise.all([renamed, elsewhere]), [
      { kind: 'packed' },
      { kind: 'packed' },
    ]);
    assert.deepStrictEqual(started.slice(2), [
      'remove a.zip x.txt',
      'rename a.zip x.txt y.txt',
    ]);
  });

  test('changes an archive one change at a time also through another path to it, as a junction, and packs over it only once the change before ended, as two changes of one archive at once lost the files of one', async () => {
    const real = path.join(folder, 'real');
    fs.mkdirSync(real);
    const zip = path.join(real, 'a.zip');
    fs.writeFileSync(zip, 'a');
    const linked = path.join(folder, 'linked');
    fs.symlinkSync(real, linked, 'junction');
    const started: string[] = [];
    const ends = new Map<string, () => void>();
    const change = (what: string) =>
      new Promise<Packing>((resolve) => {
        started.push(what);
        ends.set(what, () => resolve({ kind: 'packed' }));
      });
    const reader: ArchiveReader = {
      ...readerOf({}).reader,
      list: () => Promise.resolve({ kind: 'listed', items: [item('x.txt')] }),
      remove: (file) => change(`remove ${file}`),
      pack: async (_plan, into) => {
        const packed = await change('pack');
        await fs.promises.writeFile(into, 'packed');
        return packed;
      },
    };
    const archives = new Archives(reader, process.platform, workFolder);
    const direct = await archives.open(zip);
    const through = await archives.open(path.join(linked, 'a.zip'));
    assert.ok(direct.kind === 'opened' && through.kind === 'opened');

    const first = archives.remove(direct.archive, ['x.txt']);
    const second = archives.remove(through.archive, ['x.txt']);
    const packed = archives.pack({
      folder,
      items: ['x.txt'],
      archive: zip,
      format: 'zip',
      level: 'normal',
    });
    await waitFor(() => started.length >= 1, 'the first change');
    await new Promise((resolve) => setTimeout(resolve, 100));
    assert.deepStrictEqual(started, [`remove ${zip}`]);
    ends.get(`remove ${zip}`)?.();
    await first;
    await waitFor(() => started.length >= 2, 'the second change');
    await new Promise((resolve) => setTimeout(resolve, 100));
    assert.strictEqual(started.length, 2);
    ends.get(started[1] ?? '')?.();
    await second;
    await waitFor(() => started.length >= 3, 'the pack');
    ends.get('pack')?.();
    await packed;
    assert.deepStrictEqual(started.slice(1), [
      `remove ${path.join(linked, 'a.zip')}`,
      'pack',
    ]);
  });

  test('puts back the archive 7-Zip wrote anew once a change is stopped after it deleted the old one, rather than deleting the only copy left', async () => {
    const zip = path.join(folder, 'a.zip');
    fs.writeFileSync(zip, 'old');
    const reader: ArchiveReader = {
      ...readerOf({}).reader,
      list: () => Promise.resolve({ kind: 'listed', items: [item('x.txt')] }),
      remove: async (file) => {
        await fs.promises.writeFile(`${file}.tmp`, 'new');
        await fs.promises.rm(file);
        throw new Error('The operation was aborted');
      },
    };
    const archives = new Archives(reader, 'linux', workFolder);
    const opened = await archives.open(zip);
    assert.ok(opened.kind === 'opened');

    await assert.rejects(archives.remove(opened.archive, ['x.txt']));

    assert.strictEqual(fs.readFileSync(zip, 'utf8'), 'new');
    assert.deepStrictEqual(
      fs.readdirSync(folder).filter((name) => name.startsWith('a.zip')),
      ['a.zip'],
    );
  });

  test('puts back the archive 7-Zip wrote under another name than its own .tmp, as it does while a .tmp left by a crash is in the way, keeping that one as it was', async () => {
    const zip = path.join(folder, 'a.zip');
    fs.writeFileSync(zip, 'old');
    fs.writeFileSync(`${zip}.tmp`, 'left by a crash');
    const reader: ArchiveReader = {
      ...readerOf({}).reader,
      list: () => Promise.resolve({ kind: 'listed', items: [item('x.txt')] }),
      remove: async (file) => {
        await fs.promises.writeFile(`${file}.tmp1`, 'new');
        await fs.promises.rm(file);
        throw new Error('The operation was aborted');
      },
    };
    const archives = new Archives(reader, 'linux', workFolder);
    const opened = await archives.open(zip);
    assert.ok(opened.kind === 'opened');

    await assert.rejects(archives.remove(opened.archive, ['x.txt']));

    assert.strictEqual(fs.readFileSync(zip, 'utf8'), 'new');
    assert.strictEqual(
      fs.readFileSync(`${zip}.tmp`, 'utf8'),
      'left by a crash',
    );
    assert.deepStrictEqual(
      fs
        .readdirSync(folder)
        .filter((name) => name.startsWith('a.zip'))
        .toSorted(),
      ['a.zip', 'a.zip.tmp'],
    );
  });

  test('refuses to add an item whose name another change took while it waited its turn, rather than replacing what that change added, listing the archive again only once it changed', async () => {
    const zip = path.join(folder, 'a.zip');
    fs.writeFileSync(zip, 'zip');
    const source = path.join(folder, 'source');
    fs.mkdirSync(source);
    fs.writeFileSync(path.join(source, 'report.docx'), 'mine');
    fs.writeFileSync(path.join(source, 'other.txt'), 'other');
    let listed = ['docs/a.txt'];
    let lists = 0;
    const added: (readonly string[])[] = [];
    const reader: ArchiveReader = {
      pack: notPacked,
      test: notPacked,
      rename: notPacked,
      remove: notPacked,
      extract: () => Promise.resolve(undefined),
      list: () => {
        lists += 1;
        return Promise.resolve({
          kind: 'listed',
          items: listed.map((name) => item(name)),
        });
      },
      add: (file, _from, items) => {
        added.push(items);
        fs.appendFileSync(file, items.join());
        listed = [...listed, ...items];
        return Promise.resolve({ kind: 'packed' });
      },
    };
    const archives = new Archives(reader, 'linux', workFolder);
    const opened = await archives.open(zip);
    assert.ok(opened.kind === 'opened');
    assert.strictEqual(lists, 1);

    const first = archives.addItems(
      opened.archive,
      [],
      source,
      ['report.docx'],
      {
        free: ['report.docx'],
      },
    );
    const second = archives.addItems(
      opened.archive,
      [],
      source,
      ['report.docx', 'other.txt'],
      { free: ['report.docx', 'other.txt'] },
    );
    assert.deepStrictEqual(await first, { kind: 'packed' });
    assert.deepStrictEqual(await second, {
      kind: 'refused',
      reason: strings.commander.takenMeanwhile(['report.docx']),
    });
    assert.deepStrictEqual(added, [['report.docx']]);
    assert.strictEqual(lists, 2);

    const reopened = await archives.open(zip);
    assert.ok(reopened.kind === 'opened');
    const listsBefore = lists;
    assert.deepStrictEqual(
      await archives.addItems(
        reopened.archive,
        ['docs'],
        source,
        ['other.txt'],
        {
          free: ['other.txt'],
        },
      ),
      { kind: 'packed' },
    );
    assert.strictEqual(lists, listsBefore);
  });

  test('does not recurse into directory symlinks or junctions when staging folders into an archive subfolder', async () => {
    const zip = path.join(folder, 'cycle.zip');
    const source = path.join(folder, 'src');
    const dir = path.join(source, 'dir');
    fs.writeFileSync(zip, 'zip');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'file.txt'), 'ok');
    fs.symlinkSync(dir, path.join(dir, 'loop'), 'junction');
    const stagedEntries: string[] = [];
    const reader: ArchiveReader = {
      pack: notPacked,
      test: notPacked,
      remove: notPacked,
      rename: notPacked,
      list: () => Promise.resolve({ kind: 'listed', items: [] }),
      extract: () => Promise.resolve(undefined),
      add: (_file, staged) => {
        stagedEntries.push(...fs.readdirSync(path.join(staged, 'sub', 'dir')));
        return Promise.resolve({ kind: 'packed' });
      },
    };
    const archives = new Archives(reader, process.platform, workFolder);
    const opened = await archives.open(zip);
    assert.ok(opened.kind === 'opened');
    const result = await archives.addItems(opened.archive, ['sub'], source, [
      'dir',
    ]);
    assert.deepStrictEqual(result, {
      kind: 'packed',
      warning: strings.commander.skippedInArchive(1),
    });
    assert.ok(stagedEntries.includes('file.txt'));
    assert.strictEqual(stagedEntries.includes('loop'), false);
  });

  test('refuses staging into an archive subfolder when every selected item is a skipped link', async () => {
    const zip = path.join(folder, 'only-link.zip');
    const source = path.join(folder, 'src');
    const target = path.join(folder, 'target');
    fs.writeFileSync(zip, 'zip');
    fs.mkdirSync(source, { recursive: true });
    fs.mkdirSync(target, { recursive: true });
    fs.symlinkSync(target, path.join(source, 'link'), 'junction');
    let called = false;
    const reader: ArchiveReader = {
      pack: notPacked,
      test: notPacked,
      remove: notPacked,
      rename: notPacked,
      list: () => Promise.resolve({ kind: 'listed', items: [] }),
      extract: () => Promise.resolve(undefined),
      add: () => {
        called = true;
        return Promise.resolve({ kind: 'packed' });
      },
    };
    const archives = new Archives(reader, process.platform, workFolder);
    const opened = await archives.open(zip);
    assert.ok(opened.kind === 'opened');

    const result = await archives.addItems(opened.archive, ['sub'], source, [
      'link',
    ]);

    assert.deepStrictEqual(result, {
      kind: 'refused',
      reason: strings.commander.skippedInArchive(1),
    });
    assert.strictEqual(called, false);
  });

  test('combines skipped-link warning with a warning from 7-Zip when staging into a subfolder', async () => {
    const zip = path.join(folder, 'warn.zip');
    const source = path.join(folder, 'src');
    const dir = path.join(source, 'dir');
    fs.writeFileSync(zip, 'zip');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'file.txt'), 'ok');
    fs.symlinkSync(dir, path.join(dir, 'a'), 'junction');
    fs.symlinkSync(dir, path.join(dir, 'b'), 'junction');
    const reader: ArchiveReader = {
      pack: notPacked,
      test: notPacked,
      remove: notPacked,
      rename: notPacked,
      list: () => Promise.resolve({ kind: 'listed', items: [] }),
      extract: () => Promise.resolve(undefined),
      add: () => Promise.resolve({ kind: 'packed', warning: 'Locked file.' }),
    };
    const archives = new Archives(reader, process.platform, workFolder);
    const opened = await archives.open(zip);
    assert.ok(opened.kind === 'opened');

    const result = await archives.addItems(opened.archive, ['sub'], source, [
      'dir',
    ]);

    assert.deepStrictEqual(result, {
      kind: 'packed',
      warning: sentencesOf([
        strings.commander.skippedInArchive(2),
        'Locked file.',
      ]),
    });
  });

  test('omits skipped top-level links from staged items while packing regular siblings and preserves reader refusals', async () => {
    const zip = path.join(folder, 'mixed.zip');
    const source = path.join(folder, 'src');
    const target = path.join(folder, 'target');
    fs.writeFileSync(zip, 'zip');
    fs.mkdirSync(source, { recursive: true });
    fs.mkdirSync(target, { recursive: true });
    fs.writeFileSync(path.join(source, 'file.txt'), 'ok');
    fs.symlinkSync(target, path.join(source, 'link'), 'junction');
    const added: (readonly string[])[] = [];
    let refuse = false;
    const reader: ArchiveReader = {
      pack: notPacked,
      test: notPacked,
      remove: notPacked,
      rename: notPacked,
      list: () => Promise.resolve({ kind: 'listed', items: [] }),
      extract: () => Promise.resolve(undefined),
      add: (_file, _staged, items) => {
        added.push(items);
        return Promise.resolve(
          refuse
            ? {
                kind: 'refused',
                reason: strings.commander.noPasswordGiven,
                needsPassword: true,
              }
            : { kind: 'packed' },
        );
      },
    };
    const archives = new Archives(reader, process.platform, workFolder);
    const opened = await archives.open(zip);
    assert.ok(opened.kind === 'opened');

    const packed = await archives.addItems(opened.archive, ['sub'], source, [
      'file.txt',
      'link',
    ]);
    assert.deepStrictEqual(packed, {
      kind: 'packed',
      warning: strings.commander.skippedInArchive(1),
    });
    assert.deepStrictEqual(added, [['sub/file.txt']]);

    refuse = true;
    const refused = await archives.addItems(opened.archive, ['sub'], source, [
      'file.txt',
      'link',
    ]);
    assert.deepStrictEqual(refused, {
      kind: 'refused',
      reason: strings.commander.noPasswordGiven,
      needsPassword: true,
    });
  });

  test('refuses to add items into an encrypted archive when no password is cached or a wrong one is, instead of writing plaintext entries or ones locked by a typo, testing a password once', async () => {
    const zip = path.join(folder, 'secret.zip');
    fs.writeFileSync(zip, 'zip');
    fs.writeFileSync(path.join(folder, 'new.txt'), 'secret');
    let addCalls = 0;
    const tested: unknown[] = [];
    const reader: ArchiveReader = {
      ...readerOf({}).reader,
      list: () =>
        Promise.resolve({
          kind: 'listed',
          items: [{ ...item('locked.txt'), encrypted: true }],
        }),
      test: (_file, { password, only }) => {
        tested.push([password, only?.path]);
        return Promise.resolve(
          password === 'pass'
            ? { kind: 'packed' }
            : {
                kind: 'refused',
                reason: 'Wrong password?',
                needsPassword: true,
              },
        );
      },
      add: () => {
        addCalls++;
        return Promise.resolve({ kind: 'packed' });
      },
    };
    const archives = new Archives(reader, 'linux', workFolder);
    const opened = await archives.open(zip);
    assert.ok(opened.kind === 'opened');

    const refused = await archives.addItems(opened.archive, [], folder, [
      'new.txt',
    ]);
    assert.deepStrictEqual(refused, {
      kind: 'refused',
      reason: strings.commander.noPasswordGiven,
      needsPassword: true,
    });
    assert.strictEqual(addCalls, 0);

    archives.usePassword(zip, 'pasd');
    const mistyped = await archives.addItems(opened.archive, [], folder, [
      'new.txt',
    ]);
    assert.ok(mistyped.kind === 'refused' && mistyped.needsPassword === true);
    assert.strictEqual(addCalls, 0);

    archives.usePassword(zip, 'pass');
    const packed = await archives.addItems(opened.archive, [], folder, [
      'new.txt',
    ]);
    assert.deepStrictEqual(packed, { kind: 'packed' });
    await archives.addItems(opened.archive, [], folder, ['new.txt']);
    assert.strictEqual(addCalls, 2);
    assert.deepStrictEqual(tested, [
      ['pasd', 'locked.txt'],
      ['pass', 'locked.txt'],
    ]);
  });

  test('retries EBUSY when restoring a temporary archive and cleaning leftover temps after abort', async () => {
    const zip = path.join(folder, 'a.zip');
    fs.writeFileSync(zip, 'old');
    const realRename = fs.promises.rename.bind(fs.promises);
    const realRm = fs.promises.rm.bind(fs.promises);
    let renameFails = 2;
    let rmFails = 2;
    vi.spyOn(fs.promises, 'rename').mockImplementation(async (from, to) => {
      if (String(from).endsWith('.tmp') && renameFails > 0) {
        renameFails -= 1;
        throw Object.assign(new Error('EBUSY'), { code: 'EBUSY' });
      }
      return realRename(from, to);
    });
    vi.spyOn(fs.promises, 'rm').mockImplementation(async (target, options) => {
      if (String(target).endsWith('.tmp1') && rmFails > 0) {
        rmFails -= 1;
        throw Object.assign(new Error('EBUSY'), { code: 'EBUSY' });
      }
      return realRm(target, options);
    });
    try {
      const reader: ArchiveReader = {
        ...readerOf({}).reader,
        list: () => Promise.resolve({ kind: 'listed', items: [item('x.txt')] }),
        remove: async (file) => {
          await fs.promises.writeFile(`${file}.tmp1`, 'older');
          const old = new Date(Date.now() - 5000);
          await fs.promises.utimes(`${file}.tmp1`, old, old);
          await fs.promises.writeFile(`${file}.tmp`, 'restored');
          await fs.promises.rm(file);
          throw new Error('The operation was aborted');
        },
      };
      const archives = new Archives(reader, process.platform, workFolder);
      const opened = await archives.open(zip);
      assert.ok(opened.kind === 'opened');

      await assert.rejects(archives.remove(opened.archive, ['x.txt']));

      assert.strictEqual(fs.readFileSync(zip, 'utf8'), 'restored');
      assert.deepStrictEqual(
        fs.readdirSync(folder).filter((name) => name.startsWith('a.zip')),
        ['a.zip'],
      );
      assert.strictEqual(renameFails, 0);
      assert.strictEqual(rmFails, 0);
    } finally {
      vi.restoreAllMocks();
    }
  });
});
