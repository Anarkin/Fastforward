import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterEach, beforeEach, suite, test } from 'vitest';
import {
  sevenZipAt,
  sevenZipProgram,
} from '../../../../../tools/commander/main/sevenZip';
import { sevenZipReader } from '../../../../../tools/commander/main/sevenZipReader';
import { strings } from '../../../../../lib/shared/strings';
import { storedZip } from '../../../../helpers/zips';
import {
  Archives,
  filesUnder,
} from '../../../../../tools/commander/main/archives';
import type { PackPlan } from '../../../../../tools/commander/main/archiveReader';
import { removeFolder, tempFolder } from '../../../../helpers/tempFolders';

const appFolder = path.join(__dirname, '..', '..', '..', '..', '..', '..');

const sevenZip = sevenZipAt(
  sevenZipProgram({
    packaged: false,
    resourcesPath: '',
    appPath: appFolder,
    platform: process.platform,
    arch: process.arch,
  }),
);
const reader = sevenZipReader(sevenZip);

const byText = (one: unknown, other: unknown) =>
  JSON.stringify(one).localeCompare(JSON.stringify(other));

suite('7-Zip', () => {
  let folder: string;
  let content: string;

  const made = (relative: string, text = relative) => {
    const file = path.join(content, relative);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
  };

  const packed = async (name: string, ...switches: string[]) => {
    const archive = path.join(folder, name);
    const run = await sevenZip([
      'a',
      '-bso0',
      '-bsp0',
      ...switches,
      archive,
      path.join(content, '*'),
    ]);
    assert.strictEqual(run.code, 0, run.errors);
    return archive;
  };

  let works = 0;
  const workFolder = () => {
    const work = path.join(folder, `work-${++works}`);
    fs.mkdirSync(work);
    return Promise.resolve(work);
  };

  beforeEach(() => {
    folder = tempFolder('archives');
    content = path.join(folder, 'content');
    made('docs/readme.md', '# readme\n');
    made('src/app/main.ts', 'export {};\n');
    made('top.txt');
  });

  afterEach(() => {
    removeFolder(folder);
  });

  test('lists the items of a zip and of a 7z by the paths 7-Zip names them by, with their sizes', async () => {
    for (const name of ['a.zip', 'a.7z']) {
      const listing = await reader.list(await packed(name));
      assert.strictEqual(listing.kind, 'listed');
      assert.deepStrictEqual(
        listing.items
          .map((item) => [item.path, item.folder, item.size])
          .toSorted(byText),
        [
          ['docs', true, undefined],
          ['docs/readme.md', false, 9],
          ['src', true, undefined],
          ['src/app', true, undefined],
          ['src/app/main.ts', false, 11],
          ['top.txt', false, 7],
        ],
      );
    }
  });

  test('refuses a file that is no archive, and an archive whose names are encrypted, saying why and that a password is needed, without waiting for one', async () => {
    const text = path.join(folder, 'plain.txt');
    fs.writeFileSync(text, 'not an archive\n');
    assert.deepStrictEqual(await reader.list(text), {
      kind: 'refused',
      reason: 'Cannot open the file as archive',
      noArchive: true,
    });
    const secret = await packed('secret.7z', '-psecret', '-mhe=on');
    const needed = {
      kind: 'refused',
      reason: 'Cannot open encrypted archive. Wrong password?',
      needsPassword: true,
    };
    assert.deepStrictEqual(await reader.list(secret), needed);
    assert.deepStrictEqual(
      await reader.list(secret, undefined, 'wrong'),
      needed,
    );
  });

  test('lists an archive whose names are encrypted and takes its files out with the password given, refusing a wrong one as needing a password', async () => {
    const secret = await packed('secret.7z', '-psecret', '-mhe=on');
    const listing = await reader.list(secret, undefined, 'secret');
    assert.ok(listing.kind === 'listed');
    assert.ok(listing.items.some((item) => item.path === 'top.txt'));
    const into = path.join(folder, 'out');
    assert.strictEqual(
      (await reader.extract(secret, ['top.txt'], into, { password: 'wrong' }))
        ?.needsPassword,
      true,
    );
    assert.strictEqual(
      await reader.extract(secret, ['top.txt'], into, { password: 'secret' }),
      undefined,
    );
    assert.strictEqual(
      fs.readFileSync(path.join(into, 'top.txt'), 'utf8'),
      'top.txt',
    );
  });

  const packedAs = (name: string, planned: Partial<PackPlan> = {}) => {
    const archive = path.join(folder, name);
    return reader.pack(
      {
        folder: content,
        items: ['docs', 'top.txt'],
        archive,
        format: 'zip',
        level: 'normal',
        ...planned,
      },
      archive,
    );
  };

  test('packs the items of a folder into a zip keeping their folders, encrypting its files with AES-256 by the password given, which 7-Zip takes in ASCII alone for a zip', async () => {
    assert.deepStrictEqual(await packedAs('a.zip', { password: 'secret' }), {
      kind: 'packed',
    });
    assert.strictEqual(
      (await packedAs('b.zip', { password: 'pässwörd' })).kind,
      'refused',
    );
    const listing = await reader.list(
      path.join(folder, 'a.zip'),
      undefined,
      'secret',
    );
    assert.ok(listing.kind === 'listed');
    assert.deepStrictEqual(
      listing.items.map((item) => [item.path, item.encrypted]).toSorted(byText),
      [
        ['docs', false],
        ['docs/readme.md', true],
        ['top.txt', true],
      ],
    );
  });

  test('tells the files and bytes it is to pack, straight into a zip and through the tar piped into a gzip', async () => {
    for (const format of ['zip', 'tar.gz'] as const) {
      const totals: unknown[] = [];
      const archive = path.join(folder, `totals.${format}`);
      await reader.pack(
        {
          folder: content,
          items: ['docs', 'top.txt'],
          archive,
          format,
          level: 'normal',
        },
        archive,
        { onTotals: (told) => totals.push(told), onProgress: () => undefined },
      );
      assert.deepStrictEqual(totals, [{ files: 2, bytes: 16 }], format);
    }
  });

  test('packs a 7z whose names need the password, and a compressed tar holding the tar of the items', async () => {
    await packedAs('a.7z', {
      format: '7z',
      level: 'ultra',
      password: 'secret',
      encryptNames: true,
    });
    const locked = await reader.list(path.join(folder, 'a.7z'));
    assert.ok(locked.kind === 'refused' && locked.needsPassword === true);

    for (const format of ['tar.gz', 'tar.xz'] as const) {
      const name = `a.${format}`;
      assert.deepStrictEqual(await packedAs(name, { format }), {
        kind: 'packed',
      });
      const listing = await reader.list(path.join(folder, name));
      assert.deepStrictEqual(
        listing.kind === 'listed' && listing.items.map((item) => item.path),
        ['a.tar'],
        format,
      );
    }
  });

  test('deletes a folder with all that is in it and a file from a zip, keeping the rest', async () => {
    const zip = await packed('d.zip');
    const listIn = path.join(folder, 'lists');
    fs.mkdirSync(listIn);
    assert.deepStrictEqual(
      await reader.remove(zip, ['docs', 'top.txt'], { listIn }),
      { kind: 'packed' },
    );
    const listing = await reader.list(zip);
    assert.deepStrictEqual(
      listing.kind === 'listed' &&
        listing.items.map((item) => item.path).toSorted(byText),
      ['src', 'src/app', 'src/app/main.ts'],
    );
  });

  test('deletes, extracts and renames alone each of the items whose names differ only in case, in spaces around them or by a quote, to a name with quotes of its own, on Windows too, as names pass in a list file', async () => {
    const names = ['a.txt', 'A.TXT', ' a.txt', 'a.txt ', 'q"a.txt'];
    let zips = 0;
    const zip = () => {
      const file = path.join(folder, `same-${++zips}.zip`);
      fs.writeFileSync(
        file,
        storedZip(names.map((name) => [name, `text of ${name}`])),
      );
      return file;
    };
    const listIn = path.join(folder, 'lists');
    fs.mkdirSync(listIn);
    const namesIn = async (file: string) => {
      const listing = await reader.list(file);
      return listing.kind === 'listed'
        ? listing.items.map((item) => item.path).toSorted(byText)
        : listing;
    };

    for (const [index, name] of names.entries()) {
      const removedFrom = zip();
      assert.deepStrictEqual(
        await reader.remove(removedFrom, [name], { listIn }),
        { kind: 'packed' },
        name,
      );
      assert.deepStrictEqual(
        await namesIn(removedFrom),
        names.filter((each) => each !== name).toSorted(byText),
        name,
      );
      const into = path.join(folder, `out-${index}`);
      assert.strictEqual(
        await reader.extract(zip(), [name], into, { withoutFolders: true }),
        undefined,
        name,
      );
      assert.deepStrictEqual(
        fs
          .readdirSync(into)
          .map((file) => fs.readFileSync(path.join(into, file), 'utf8')),
        [`text of ${name}`],
        name,
      );
      const renamedIn = zip();
      const renamed = 'renamed "again".txt';
      assert.deepStrictEqual(
        await reader.rename(renamedIn, name, renamed, { listIn }),
        { kind: 'packed' },
        name,
      );
      assert.deepStrictEqual(
        await namesIn(renamedIn),
        [...names.filter((each) => each !== name), renamed].toSorted(byText),
        name,
      );
    }
    const refused = {
      kind: 'refused',
      reason: strings.commander.lineBreakInName,
    };
    assert.deepStrictEqual(
      await reader.remove(zip(), ['line\nbreak.txt'], { listIn }),
      refused,
    );
    assert.deepStrictEqual(
      await reader.rename(zip(), 'line\nbreak.txt', 'x.txt', { listIn }),
      refused,
    );
    assert.deepStrictEqual(
      await reader.add(zip(), folder, ['line\nbreak.txt'], { listIn }),
      refused,
    );
    assert.deepStrictEqual(
      await reader.extract(zip(), ['line\nbreak.txt'], path.join(folder, 'x')),
      { reason: strings.commander.lineBreakInName },
    );
  });

  test('packs and adds more items than a command line of Windows can name, into a zip and through the tar of a compressed tar', async () => {
    const many = path.join(folder, 'many');
    fs.mkdirSync(many);
    const names = Array.from(
      { length: 300 },
      (_, index) => `${String(index).padStart(3, '0')} ${'n'.repeat(120)}.txt`,
    );
    for (const name of names) {
      fs.writeFileSync(path.join(many, name), name);
    }
    const pathsIn = async (archive: string) => {
      const listing = await reader.list(archive);
      return listing.kind === 'listed'
        ? listing.items.map((item) => item.path).toSorted()
        : listing;
    };
    for (const format of ['zip', 'tar.gz'] as const) {
      const archive = path.join(folder, `many.${format}`);
      assert.deepStrictEqual(
        await reader.pack(
          { folder: many, items: names, archive, format, level: 'store' },
          archive,
        ),
        { kind: 'packed' },
        format,
      );
    }
    assert.deepStrictEqual(await pathsIn(path.join(folder, 'many.zip')), names);
    const tar = path.join(folder, 'many.tar');
    await reader.extract(
      path.join(folder, 'many.tar.gz'),
      ['many.tar'],
      folder,
    );
    assert.deepStrictEqual(await pathsIn(tar), names);

    const zip = await packed('added.zip');
    const archives = new Archives(reader, process.platform, workFolder);
    const opened = await archives.open(zip);
    assert.ok(opened.kind === 'opened');
    assert.deepStrictEqual(
      await archives.addItems(opened.archive, [], many, names),
      { kind: 'packed' },
    );
    const added = await pathsIn(zip);
    assert.ok(Array.isArray(added));
    assert.deepStrictEqual(
      added.filter((each) => names.includes(each)),
      names,
    );
  });

  test('cuts an archive into volumes of the size asked, listed together from the first', async () => {
    made('big.txt', 'x'.repeat(250_000));
    await packedAs('v.zip', {
      items: ['big.txt'],
      level: 'store',
      volumeBytes: 100_000,
    });
    assert.deepStrictEqual(
      fs
        .readdirSync(folder)
        .filter((name) => name.startsWith('v.zip'))
        .toSorted(byText),
      ['v.zip.001', 'v.zip.002', 'v.zip.003'],
    );
    const listing = await reader.list(path.join(folder, 'v.zip.001'));
    assert.deepStrictEqual(
      listing.kind === 'listed' && listing.items.map((item) => item.path),
      ['big.txt'],
    );
  });

  test('marks the items of an archive whose contents alone are encrypted', async () => {
    const listing = await reader.list(await packed('secret.zip', '-psecret'));
    assert.strictEqual(listing.kind, 'listed');
    assert.ok(
      listing.items
        .filter((item) => !item.folder)
        .every((item) => item.encrypted),
    );
  });

  test('extracts the items asked for, a folder whole, taking a name with wildcard characters as it is', async () => {
    const zip = path.join(folder, 'wild.zip');
    fs.writeFileSync(
      zip,
      storedZip([
        ['q?.txt', 'asked'],
        ['qa.txt', 'not asked'],
        ['docs/readme.md', 'readme'],
        ['docs/more/deep.md', 'deep'],
      ]),
    );
    const into = path.join(folder, 'out');
    assert.strictEqual(
      await reader.extract(zip, ['q?.txt', 'docs'], into),
      undefined,
    );
    assert.deepStrictEqual(
      (await filesUnder(into))
        .map((file) => path.relative(into, file).replaceAll('\\', '/'))
        .toSorted(byText),
      [
        'docs/more/deep.md',
        'docs/readme.md',
        process.platform === 'win32' ? 'q_.txt' : 'q?.txt',
      ],
    );
    assert.deepStrictEqual(fs.readdirSync(folder).toSorted(byText), [
      'content',
      'out',
      'wild.zip',
    ]);
  });

  test('extracts the files asked for without their folders when told, all into the one folder', async () => {
    const zip = await packed('a.zip');
    const into = path.join(folder, 'out');
    assert.strictEqual(
      await reader.extract(zip, ['docs/readme.md', 'src/app/main.ts'], into, {
        withoutFolders: true,
      }),
      undefined,
    );
    assert.deepStrictEqual(fs.readdirSync(into).toSorted(byText), [
      'main.ts',
      'readme.md',
    ]);
  });

  test('extracts nothing outside the folder it is told, whatever the names in the archive say', async () => {
    const zip = path.join(folder, 'escaping.zip');
    fs.writeFileSync(
      zip,
      storedZip([
        ['../evil.txt', 'evil'],
        ['../../evil2.txt', 'evil'],
        ['/root.txt', 'root'],
      ]),
    );
    const into = path.join(folder, 'deep', 'out');
    await reader.extract(
      zip,
      ['../evil.txt', '../../evil2.txt', '/root.txt'],
      into,
    );
    assert.deepStrictEqual(
      (await filesUnder(folder))
        .filter((file) => !file.startsWith(content))
        .map((file) => path.relative(folder, file).replaceAll('\\', '/'))
        .toSorted(byText),
      [
        'deep/out/evil.txt',
        'deep/out/evil2.txt',
        'deep/out/root.txt',
        'escaping.zip',
      ],
    );
  });

  test.skipIf(process.platform !== 'win32')(
    'marks what it extracts from a downloaded archive as downloaded too, as Windows marks the archive',
    async () => {
      const zip = await packed('downloaded.zip');
      fs.writeFileSync(
        `${zip}:Zone.Identifier`,
        '[ZoneTransfer]\r\nZoneId=3\r\n',
      );
      const into = path.join(folder, 'out');
      await reader.extract(zip, ['top.txt'], into);
      assert.match(
        fs.readFileSync(path.join(into, 'top.txt:Zone.Identifier'), 'utf8'),
        /ZoneId=3/,
      );
    },
  );
});
