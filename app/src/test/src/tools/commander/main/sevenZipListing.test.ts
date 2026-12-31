import * as assert from 'node:assert';
import * as path from 'node:path';
import { suite, test } from 'vitest';
import { sevenZipReader } from '../../../../../tools/commander/main/sevenZipReader';
import { ran } from './sevenZipFixtures';

const listed = `
7-Zip 26.06 (x64) : Copyright (c) 1999-2026 Igor Pavlov : 2026-11-06

Scanning the drive for archives:
1 file, 448 bytes (1 KiB)

Listing archive: plain.zip

--
Path = plain.zip
Type = zip
Physical Size = 448

----------
Path = docs
Folder = +
Size = 0
Packed Size = 2
Modified = 2026-11-09 12:36:50
Attributes = DvPUM 41A40000
Encrypted = -

Path = docs/readme.md
Folder = -
Size = 900
Packed Size = 24
Modified = 2026-11-09 12:36:50.4412186
Attributes = HA
Encrypted = +

Path = src/app/main.ts
Folder = -
Size = 11
Modified = 2026-11-09 12:36:50
Attributes = A
Symbolic Link = ../outside

`;

const zstd = [
  '--',
  'Path = project.tar.zst',
  'Type = zstd',
  '',
  '----------',
  'Size = ',
  'Packed Size = ',
  '',
].join('\n');

const namedInZstd = async (file: string) => {
  const listing = await sevenZipReader(ran({ output: zstd })).list(file);
  return listing.kind === 'listed'
    ? listing.items.map((each) => [each.path, each.folder, each.size])
    : listing.reason;
};

suite('sevenZipReader', () => {
  test('asks 7-Zip for the technical listing in UTF-8, with slashes, UTC times and a password that never prompts, after -- so no name is taken for a switch', async () => {
    const asked: (readonly string[])[] = [];
    await sevenZipReader((args) => {
      asked.push(args);
      return Promise.resolve({ code: 0, output: listed, errors: '' });
    }).list('-dash.zip');
    assert.deepStrictEqual(asked, [
      [
        'l',
        '-slt',
        '-spd',
        '-sccUTF-8',
        '-slsl',
        '-slmu',
        '-p-',
        '--',
        '-dash.zip',
      ],
    ]);
  });

  test('reads each item of the listing, its folder, size, UTC time, hidden attribute, link and encryption', async () => {
    assert.deepStrictEqual(
      await sevenZipReader(ran({ output: listed })).list('plain.zip'),
      {
        kind: 'listed',
        items: [
          {
            path: 'docs',
            folder: true,
            size: undefined,
            modified: Date.UTC(2026, 10, 9, 12, 36, 50),
            hiddenAttribute: false,
            link: false,
            encrypted: false,
          },
          {
            path: 'docs/readme.md',
            folder: false,
            size: 900,
            modified: Date.UTC(2026, 10, 9, 12, 36, 50, 441),
            hiddenAttribute: true,
            link: false,
            encrypted: true,
          },
          {
            path: 'src/app/main.ts',
            folder: false,
            size: 11,
            modified: Date.UTC(2026, 10, 9, 12, 36, 50),
            hiddenAttribute: false,
            link: true,
            encrypted: false,
          },
        ],
      },
    );
  });

  test('takes a warning of 7-Zip with a listing as listed, and an error or no listing as refused, with the reason 7-Zip gives, noting when 7-Zip sees no archive in the file at all, rather than one of a format it names that it could not open', async () => {
    assert.strictEqual(
      (await sevenZipReader(ran({ code: 1, output: listed })).list('plain.zip'))
        .kind,
      'listed',
    );
    assert.deepStrictEqual(
      await sevenZipReader(
        ran({
          code: 2,
          errors: '\nERROR: C:/big.mp4 : Cannot open the file as archive\n',
        }),
      ).list('C:\\big.mp4'),
      {
        kind: 'refused',
        reason: 'Cannot open the file as archive',
        noArchive: true,
      },
    );
    assert.deepStrictEqual(
      await sevenZipReader(
        ran({
          code: 2,
          errors:
            'ERROR: a.zip : a.zip\nOpen ERROR: Cannot open the file as [zip] archive\n\nERRORS:\nIs not archive\n',
        }),
      ).list('a.zip'),
      { kind: 'refused', reason: 'Cannot open the file as [zip] archive' },
    );
    assert.deepStrictEqual(
      await sevenZipReader(ran({ code: 0, output: 'no listing' })).list(
        'a.zip',
      ),
      { kind: 'refused', reason: '7-Zip ended with code 0.' },
    );
  });

  test('takes an item without a Folder field for a folder by the D of its attributes, as a 7z lists its folders, and d for a device', async () => {
    const listing = await sevenZipReader(
      ran({
        output: [
          '----------',
          'Path = docs',
          'Size = 0',
          'Attributes = D',
          '',
          'Path = docs/a.txt',
          'Size = 3',
          'Attributes = A',
          '',
          'Path = device',
          'Size = 0',
          'Attributes = d',
          '',
        ].join('\n'),
      }),
    ).list('a.7z');
    assert.deepStrictEqual(
      listing.kind === 'listed' &&
        listing.items.map((each) => [each.path, each.folder, each.size]),
      [
        ['docs', true, undefined],
        ['docs/a.txt', false, 3],
        ['device', false, 0],
      ],
    );
  });
});

suite('the one item of a compressed file', () => {
  test('takes the name 7-Zip extracts it by when the listing names none, the name of the file without its extension, or with .tar for the extensions of a compressed tar', async () => {
    assert.deepStrictEqual(
      await namedInZstd(path.join('C:', 'project.tar.zst')),
      [['project.tar', false, undefined]],
    );
    assert.deepStrictEqual(await namedInZstd('p.tzst'), [
      ['p.tar', false, undefined],
    ]);
    assert.deepStrictEqual(await namedInZstd('backup.TGZ'), [
      ['backup.tar', false, undefined],
    ]);
    assert.deepStrictEqual(await namedInZstd('notes'), [
      ['notes', false, undefined],
    ]);
    assert.deepStrictEqual(await namedInZstd('backup.tar.xz.001'), [
      ['backup.tar', false, undefined],
    ]);
  });

  test('falls back to the extracted name when a single-stream archive emits an empty Path field', async () => {
    const emptyPath = [
      '--',
      'Path = notes.txt.gz',
      'Type = gzip',
      '',
      '----------',
      'Path = ',
      'Size = 42',
      'Packed Size = 20',
      '',
    ].join('\n');
    const listing = await sevenZipReader(ran({ output: emptyPath })).list(
      path.join('C:', 'notes.txt.gz'),
    );
    assert.deepStrictEqual(
      listing.kind === 'listed' &&
        listing.items.map((each) => [each.path, each.folder, each.size]),
      [['notes.txt', false, 42]],
    );
  });

  test('ignores separator lines inside multiline archive comments', async () => {
    const commented = [
      '--',
      'Path = c.zip',
      'Type = zip',
      'Physical Size = 200',
      'Comment = ',
      '{',
      'Line 1',
      '}',
      '',
      '----------',
      'Path = spoof.txt',
      'Size = 1',
      '}',
      'End',
      '}',
      '',
      '----------',
      'Path = real.txt',
      'Folder = -',
      'Size = 5',
      'Attributes = A',
      '',
    ].join('\n');
    const listing = await sevenZipReader(ran({ output: commented })).list(
      'c.zip',
    );
    assert.deepStrictEqual(
      listing.kind === 'listed' &&
        listing.items.map((each) => [each.path, each.size]),
      [['real.txt', 5]],
    );
  });

  test('handles header diagnostics after multiline comments, item multiline comments with separators, and spoofed multiline openers inside comments', async () => {
    const withWarning = [
      '--',
      'Path = warn.zip',
      'Type = zip',
      'Comment = ',
      '{',
      'Line 1',
      '}',
      '',
      '----------',
      'Fake = 1',
      '}',
      'WARNINGS:',
      'There are data after the end of archive',
      '',
      '----------',
      'Path = kept.txt',
      'Size = 7',
      '',
      'Warnings: 1',
      '',
    ].join('\n');
    const warnListing = await sevenZipReader(ran({ output: withWarning })).list(
      'warn.zip',
    );
    assert.deepStrictEqual(
      warnListing.kind === 'listed' &&
        warnListing.items.map((each) => [each.path, each.size]),
      [['kept.txt', 7]],
    );

    const withItemComment = [
      '--',
      'Path = item.zip',
      'Type = zip',
      'Comment = ',
      '{',
      'archive note',
      '}',
      '',
      '----------',
      'Path = first.txt',
      'Size = 5',
      'Comment = ',
      '{',
      'item note',
      '}',
      '}',
      '',
      '----------',
      'Path = fake.txt',
      'Size = 9',
      '}',
      'CRC = 3A771143',
      '',
      'Path = second.txt',
      'Size = 3',
      '',
    ].join('\n');
    const itemListing = await sevenZipReader(
      ran({ output: withItemComment }),
    ).list('item.zip');
    assert.deepStrictEqual(
      itemListing.kind === 'listed' &&
        itemListing.items.map((each) => [each.path, each.size]),
      [
        ['first.txt', 5],
        ['second.txt', 3],
      ],
    );

    const withSpoofOpener = [
      '--',
      'Path = spoof.zip',
      'Type = zip',
      'Comment = ',
      '{',
      '}',
      '',
      '----------',
      'Path = spoof.txt',
      'Size = 1',
      '',
      'Note = ',
      '{',
      '}',
      '',
      '----------',
      'Path = real.txt',
      'Size = 4',
      '',
    ].join('\n');
    const spoofListing = await sevenZipReader(
      ran({ output: withSpoofOpener }),
    ).list('spoof.zip');
    assert.deepStrictEqual(
      spoofListing.kind === 'listed' &&
        spoofListing.items.map((each) => [each.path, each.size]),
      [['real.txt', 4]],
    );
  });

  test('detects AES-256 encrypted zip archives and captures item method without flagging ZipCrypto or 7z archives', async () => {
    const aesZip = [
      '--',
      'Path = aes.zip',
      'Type = zip',
      '',
      '----------',
      'Path = secret.txt',
      'Folder = -',
      'Size = 5',
      'Encrypted = +',
      'Method = Deflate AES-256',
      '',
    ].join('\n');
    const legacyZip = [
      '--',
      'Path = legacy.zip',
      'Type = zip',
      '',
      '----------',
      'Path = secret.txt',
      'Folder = -',
      'Size = 5',
      'Encrypted = +',
      'Method = Deflate ZipCrypto',
      '',
    ].join('\n');
    const aesListing = await sevenZipReader(ran({ output: aesZip })).list(
      'aes.zip',
    );
    assert.ok(aesListing.kind === 'listed');
    assert.strictEqual(aesListing.zipAes256, true);
    assert.strictEqual(aesListing.items[0]?.method, 'Deflate AES-256');

    const legacyListing = await sevenZipReader(ran({ output: legacyZip })).list(
      'legacy.zip',
    );
    assert.ok(legacyListing.kind === 'listed');
    assert.strictEqual(legacyListing.zipAes256, undefined);
    assert.strictEqual(legacyListing.items[0]?.method, 'Deflate ZipCrypto');

    const sevenZip = [
      '--',
      'Path = locked.7z',
      'Type = 7z',
      '',
      '----------',
      'Path = secret.txt',
      'Folder = -',
      'Size = 5',
      'Encrypted = +',
      'Method = LZMA2:12 7zAES',
      '',
    ].join('\n');
    const sevenZipListing = await sevenZipReader(
      ran({ output: sevenZip }),
    ).list('locked.7z');
    assert.ok(sevenZipListing.kind === 'listed');
    assert.strictEqual(sevenZipListing.zipAes256, undefined);
    assert.strictEqual(sevenZipListing.items[0]?.method, 'LZMA2:12 7zAES');

    const multilinePathAndComment = [
      '--',
      'Path = ',
      '{',
      'line1',
      'line2.zip',
      '}',
      'Type = zip',
      'Comment = ',
      '{',
      'note',
      '}',
      '',
      '----------',
      'Path = secret.txt',
      'Folder = -',
      'Size = 5',
      'Encrypted = +',
      'Method = Deflate AES-256',
      '',
    ].join('\n');
    const multilineListing = await sevenZipReader(
      ran({ output: multilinePathAndComment }),
    ).list('line1\nline2.zip');
    assert.ok(multilineListing.kind === 'listed');
    assert.strictEqual(multilineListing.zipAes256, true);
  });

  test('preserves multiline item Path values and handles thousands of multiline item fields without stack overflow', async () => {
    const multilineItem = [
      '--',
      'Path = archive.tar.gz',
      'Type = tar',
      '',
      '----------',
      'Path = ',
      '{',
      'line1',
      'line2.txt',
      '}',
      'Folder = -',
      'Size = 5',
      '',
    ].join('\n');
    const listing = await sevenZipReader(ran({ output: multilineItem })).list(
      'archive.tar.gz',
    );
    assert.ok(listing.kind === 'listed');
    assert.strictEqual(listing.items[0]?.path, 'line1\nline2.txt');

    const manyLines: string[] = ['--', 'Type = zip', '', '----------'];
    for (let index = 0; index < 15_000; index += 1) {
      manyLines.push(
        `Path = f${index}.txt`,
        'Folder = -',
        'Size = 1',
        'Comment = ',
        '{',
        'note',
        '}',
        '',
      );
    }
    const big = await sevenZipReader(
      ran({ output: manyLines.join('\n') }),
    ).list('many.zip');
    assert.ok(big.kind === 'listed');
    assert.strictEqual(big.items.length, 15_000);
  });
});
