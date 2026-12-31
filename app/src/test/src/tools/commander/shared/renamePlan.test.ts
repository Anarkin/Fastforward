import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { plainSearch } from '../../../../../lib/shared/searchOptions';
import {
  defaultRenameConfig,
  type ChangeFileInfo,
  type RenameConfig,
} from '../../../../../tools/commander/shared/changeFiles';
import { parentNameOf } from '../../../../../tools/commander/shared/renamePaths';
import {
  isSafeRelative,
  planRenames,
  relativeBaseOf,
  relativeDirOf,
  remapperOf,
  remapRelative,
  sampleForToken,
  splitStemAndExt,
} from '../../../../../tools/commander/shared/renamePlan';

const regexSearch = {
  ...plainSearch,
  regex: true,
};

function file(
  relative: string,
  extra: Partial<ChangeFileInfo> = {},
): ChangeFileInfo {
  const slash = Math.max(relative.lastIndexOf('/'), relative.lastIndexOf('\\'));
  const name = slash === -1 ? relative : relative.slice(slash + 1);
  return {
    relative,
    name,
    folder: false,
    ...extra,
  };
}

suite('renamePlan', () => {
  test('splits stem and extension safely for files, dotfiles, extensionless files, and folders', () => {
    assert.deepStrictEqual(splitStemAndExt('IMG_8425.JPG', false), {
      stem: 'IMG_8425',
      ext: 'JPG',
      dotExt: '.JPG',
    });
    assert.deepStrictEqual(splitStemAndExt('README', false), {
      stem: 'README',
      ext: '',
      dotExt: '',
    });
    assert.deepStrictEqual(splitStemAndExt('.gitignore', false), {
      stem: '.gitignore',
      ext: '',
      dotExt: '',
    });
    assert.deepStrictEqual(splitStemAndExt('v1.2', true), {
      stem: 'v1.2',
      ext: '',
      dotExt: '',
    });
  });

  test('evaluates dotted media date/time parts, slices, parent folder, modifiers, and counter', () => {
    const items: ChangeFileInfo[] = [
      file('Croatia\\IMG_8425.JPG', {
        media: {
          writeKind: 'image',
          date: {
            year: 2026,
            month: 10,
            day: 23,
            hour: 7,
            minute: 2,
            second: 45,
          },
          camera: 'iPhone 16 Pro',
          width: 4032,
          height: 3024,
        },
      }),
      file('Croatia\\IMG_8426.MOV', {
        media: {
          writeKind: 'video',
          date: {
            year: 2026,
            month: 10,
            day: 23,
            hour: 7,
            minute: 3,
            second: 34,
          },
        },
      }),
      file('Croatia\\WA0003.jpg', {
        media: { writeKind: 'image' },
      }),
    ];

    const config: RenameConfig = {
      ...defaultRenameConfig,
      template: '[media.date]--[media.time][.ext:lower]',
    };
    const plan = planRenames(items, 'C:\\Pictures', config, 'win32');
    assert.strictEqual(plan.renameCount, 2);
    assert.strictEqual(plan.warningCount, 1);
    assert.strictEqual(plan.errorCount, 0);
    assert.strictEqual(plan.items[0].newName, '2026-10-23--07-02-45.jpg');
    assert.strictEqual(
      plan.items[0].newRelative,
      'Croatia\\2026-10-23--07-02-45.jpg',
    );
    assert.strictEqual(plan.items[1].newName, '2026-10-23--07-03-34.mov');
    assert.strictEqual(plan.items[2].status, 'missingMedia');

    const partsPlan = planRenames(
      [items[0]],
      'C:\\Pictures',
      {
        ...defaultRenameConfig,
        template:
          '[parent]_[media.year]-[media.month]-[media.day]_[media.hour]-[media.minute]-[media.second]_[name:5-8][.ext]',
      },
      'win32',
    );
    assert.strictEqual(
      partsPlan.items[0].newName,
      'Croatia_2026-10-23_07-02-45_8425.JPG',
    );
  });

  test('supports plain replace, regex capture groups, firstOnly, and case modes', () => {
    const items = [file('my_cool_photo_01.jpg'), file('my_other_photo_02.jpg')];

    const plain = planRenames(
      items,
      'C:\\Photos',
      {
        ...defaultRenameConfig,
        find: '_',
        replace: ' ',
        caseMode: 'title',
      },
      'win32',
    );
    assert.strictEqual(plain.items[0].newName, 'My Cool Photo 01.jpg');

    const firstOnly = planRenames(
      [items[0]],
      'C:\\Photos',
      {
        ...defaultRenameConfig,
        find: '_',
        replace: '-',
        firstOnly: true,
      },
      'win32',
    );
    assert.strictEqual(firstOnly.items[0].newName, 'my-cool_photo_01.jpg');

    const grouped = planRenames(
      [file('Mob Psycho - 03 - Spirits.mkv')],
      'C:\\Shows',
      {
        ...defaultRenameConfig,
        find: '^(.+?) - (\\d+) - (.+)(\\.\\w+)$',
        findOptions: regexSearch,
        replace: '$1 S03E$2 - $3$4',
      },
      'win32',
    );
    assert.strictEqual(
      grouped.items[0].newName,
      'Mob Psycho S03E03 - Spirits.mkv',
    );
  });

  test('detects per-folder duplicates and auto-numbers burst collisions when enabled', () => {
    const sameSecond = {
      year: 2026,
      month: 10,
      day: 22,
      hour: 14,
      minute: 59,
      second: 30,
    };
    const items = [
      file('A\\IMG_1.JPG', { media: { writeKind: 'image', date: sameSecond } }),
      file('A\\IMG_2.JPG', { media: { writeKind: 'image', date: sameSecond } }),
      file('B\\IMG_3.JPG', { media: { writeKind: 'image', date: sameSecond } }),
    ];

    const warned = planRenames(
      items,
      'C:\\Photos',
      {
        ...defaultRenameConfig,
        template: '[media.date]--[media.time][.ext]',
        autoNumberDuplicates: false,
      },
      'win32',
    );
    assert.strictEqual(warned.items[0].status, 'duplicate');
    assert.strictEqual(warned.items[1].status, 'duplicate');
    assert.strictEqual(warned.items[2].status, 'rename');

    const numbered = planRenames(
      items,
      'C:\\Photos',
      {
        ...defaultRenameConfig,
        template: '[media.date]--[media.time][.ext]',
        autoNumberDuplicates: true,
      },
      'win32',
    );
    assert.strictEqual(numbered.errorCount, 0);
    assert.strictEqual(numbered.items[0].newName, '2026-10-22--14-59-30.JPG');
    assert.strictEqual(
      numbered.items[1].newName,
      '2026-10-22--14-59-30 (2).JPG',
    );
    assert.strictEqual(numbered.items[2].newName, '2026-10-22--14-59-30.JPG');
  });

  test('supports per-folder counter reset and token helpers', () => {
    const items = [file('S01\\a.mkv'), file('S01\\b.mkv'), file('S02\\c.mkv')];
    const plan = planRenames(
      items,
      'C:\\Shows',
      {
        ...defaultRenameConfig,
        template: '[parent]E[counter][.ext]',
        counterStart: 1,
        counterStep: 1,
        counterDigits: 2,
        perFolder: true,
      },
      'win32',
    );
    assert.deepStrictEqual(
      plan.items.map((item) => item.newRelative),
      ['S01\\S01E01.mkv', 'S01\\S01E02.mkv', 'S02\\S02E01.mkv'],
    );
    assert.strictEqual(
      sampleForToken(
        '[parent]',
        items[0],
        'C:\\Shows',
        defaultRenameConfig,
        'win32',
      ),
      'S01',
    );
  });

  test('keeps unknown dotted date fields literal and emits loadingMedia while metadata is loading', () => {
    const items = [
      file('IMG_1.jpg'),
      file('IMG_2.jpg', { modified: new Date(2026, 4, 1, 8, 0, 0).getTime() }),
    ];

    const unknown = planRenames(
      items,
      'C:\\Photos',
      {
        ...defaultRenameConfig,
        template: '[name]-[media.yr]-[modified.foo]-[created.bar][.ext]',
      },
      'win32',
      true,
    );
    assert.strictEqual(unknown.warningCount, 0);
    assert.strictEqual(unknown.errorCount, 0);
    assert.strictEqual(
      unknown.items[0].newName,
      'IMG_1-[media.yr]-[modified.foo]-[created.bar].jpg',
    );

    const loading = planRenames(
      items,
      'C:\\Photos',
      {
        ...defaultRenameConfig,
        template: '[media.date][.ext]',
      },
      'win32',
      false,
    );
    assert.strictEqual(loading.warningCount, 0);
    assert.strictEqual(loading.errorCount, 0);
    assert.strictEqual(loading.renameCount, 0);
    assert.strictEqual(loading.items[0].status, 'loadingMedia');
    assert.strictEqual(loading.items[1].status, 'loadingMedia');
  });

  test('detects and numbers collisions against skipped files regardless of order', () => {
    const date = {
      year: 2026,
      month: 10,
      day: 23,
      hour: 7,
      minute: 2,
      second: 45,
    };
    const skippedBefore = [
      file('2026-10-23.jpg', { media: { writeKind: 'image' } }),
      file('IMG_1.jpg', { media: { writeKind: 'image', date } }),
    ];
    const skippedAfter = [
      file('IMG_1.jpg', { media: { writeKind: 'image', date } }),
      file('2026-10-23.jpg', { media: { writeKind: 'image' } }),
    ];

    for (const pair of [skippedBefore, skippedAfter]) {
      const flagged = planRenames(
        pair,
        'C:\\Photos',
        {
          ...defaultRenameConfig,
          template: '[media.date][.ext]',
          autoNumberDuplicates: false,
        },
        'win32',
      );
      assert.strictEqual(flagged.errorCount, 1);
      assert.ok(flagged.items.some((item) => item.status === 'duplicate'));
      assert.ok(flagged.items.some((item) => item.status === 'missingMedia'));

      const numbered = planRenames(
        pair,
        'C:\\Photos',
        {
          ...defaultRenameConfig,
          template: '[media.date][.ext]',
          autoNumberDuplicates: true,
        },
        'win32',
      );
      assert.strictEqual(numbered.errorCount, 0);
      assert.strictEqual(numbered.renameCount, 1);
      const renamed = numbered.items.find((item) => item.status === 'rename');
      assert.strictEqual(renamed?.newName, '2026-10-23 (2).jpg');
    }
  });

  test('preserves literal backslashes in POSIX paths and validates safe relative paths per platform', () => {
    assert.strictEqual(relativeDirOf('sub/a\\b.txt', 'linux'), 'sub');
    assert.strictEqual(relativeBaseOf('sub/a\\b.txt', 'linux'), 'a\\b.txt');
    assert.strictEqual(relativeDirOf('sub\\a.txt', 'win32'), 'sub');
    assert.strictEqual(relativeBaseOf('sub\\a.txt', 'win32'), 'a.txt');

    assert.strictEqual(isSafeRelative('sub/file.txt', 'linux'), true);
    assert.strictEqual(isSafeRelative('sub/a\\b.txt', 'linux'), true);
    assert.strictEqual(isSafeRelative('/etc/passwd', 'linux'), false);
    assert.strictEqual(isSafeRelative('../escape', 'linux'), false);
    assert.strictEqual(isSafeRelative('C:\\Windows', 'win32'), false);
    assert.strictEqual(isSafeRelative('..\\escape', 'win32'), false);
    assert.strictEqual(isSafeRelative('sub\\file.txt', 'win32'), true);

    const posixItem: ChangeFileInfo = {
      relative: 'sub/a\\b.txt',
      name: 'a\\b.txt',
      folder: false,
    };
    const plan = planRenames(
      [posixItem],
      '/home/user',
      {
        ...defaultRenameConfig,
        template: '[parent]_[name][.ext]',
      },
      'linux',
    );
    assert.strictEqual(plan.items[0].newRelative, 'sub/sub_a\\b.txt');
  });

  test('remaps relatives across swaps, chains, and mixed-depth forward and undo batches', () => {
    const swap = [
      { from: 'a.txt', to: 'b.txt' },
      { from: 'b.txt', to: 'a.txt' },
    ];
    assert.strictEqual(remapRelative('a.txt', swap, 'win32'), 'b.txt');
    assert.strictEqual(remapRelative('b.txt', swap, 'win32'), 'a.txt');

    const chain = [
      { from: '1.txt', to: '2.txt' },
      { from: '2.txt', to: '3.txt' },
    ];
    assert.strictEqual(remapRelative('1.txt', chain, 'win32'), '2.txt');
    assert.strictEqual(remapRelative('2.txt', chain, 'win32'), '3.txt');

    const forward = [
      { from: 'old\\item.txt', to: 'old\\child.txt' },
      { from: 'old', to: 'renamed' },
    ];
    assert.strictEqual(
      remapRelative('old\\item.txt', forward, 'win32'),
      'renamed\\child.txt',
    );
    assert.strictEqual(remapRelative('old', forward, 'win32'), 'renamed');

    const undo = [
      { from: 'renamed', to: 'old' },
      { from: 'old\\child.txt', to: 'old\\item.txt' },
    ];
    assert.strictEqual(
      remapRelative('renamed\\child.txt', undo, 'win32'),
      'old\\item.txt',
    );
    assert.strictEqual(remapRelative('renamed', undo, 'win32'), 'old');

    assert.strictEqual(
      remapRelative(
        'cafe\u0301/img.jpg',
        [{ from: 'caf\u00e9', to: 'bistro' }],
        'darwin',
      ),
      'bistro/img.jpg',
    );
    assert.strictEqual(
      remapRelative(
        '\u0130\\img.jpg',
        [{ from: 'i\u0307', to: 'sub' }],
        'win32',
      ),
      'sub\\img.jpg',
    );
  });

  test('pre-reserves unchanged, invalid, and planned targets before auto-numbering duplicates', () => {
    const unchangedCollision = planRenames(
      [file('a.jpg'), file('b.jpg'), file('photo (2).jpg')],
      'C:\\Photos',
      {
        ...defaultRenameConfig,
        find: '^[ab]\\.jpg$',
        findOptions: regexSearch,
        replace: 'photo.jpg',
        autoNumberDuplicates: true,
      },
      'win32',
    );
    assert.strictEqual(unchangedCollision.errorCount, 0);
    assert.strictEqual(unchangedCollision.renameCount, 2);
    assert.deepStrictEqual(
      unchangedCollision.items.map((item) => [item.newName, item.status]),
      [
        ['photo.jpg', 'rename'],
        ['photo (3).jpg', 'rename'],
        ['photo (2).jpg', 'unchanged'],
      ],
    );

    const unchangedTarget = planRenames(
      [file('a.jpg'), file('photo.jpg')],
      'C:\\Photos',
      {
        ...defaultRenameConfig,
        find: '^a\\.jpg$',
        findOptions: regexSearch,
        replace: 'photo.jpg',
        autoNumberDuplicates: true,
      },
      'win32',
    );
    assert.strictEqual(unchangedTarget.errorCount, 0);
    assert.strictEqual(unchangedTarget.renameCount, 1);
    assert.deepStrictEqual(
      unchangedTarget.items.map((item) => [item.newName, item.status]),
      [
        ['photo (2).jpg', 'rename'],
        ['photo.jpg', 'unchanged'],
      ],
    );

    const unchangedDuplicate = planRenames(
      [file('a.jpg'), file('photo.jpg')],
      'C:\\Photos',
      {
        ...defaultRenameConfig,
        find: '^a\\.jpg$',
        findOptions: regexSearch,
        replace: 'photo.jpg',
        autoNumberDuplicates: false,
      },
      'win32',
    );
    assert.strictEqual(unchangedDuplicate.errorCount, 2);
    assert.deepStrictEqual(
      unchangedDuplicate.items.map((item) => item.status),
      ['duplicate', 'duplicate'],
    );

    const explicitSecond = planRenames(
      [
        file('a.jpg', { media: { writeKind: 'image', camera: 'photo' } }),
        file('b.jpg', { media: { writeKind: 'image', camera: 'photo' } }),
        file('c.jpg', { media: { writeKind: 'image', camera: 'photo (2)' } }),
      ],
      'C:\\Photos',
      {
        ...defaultRenameConfig,
        template: '[media.camera][.ext]',
        autoNumberDuplicates: true,
      },
      'win32',
    );
    assert.strictEqual(explicitSecond.errorCount, 0);
    assert.deepStrictEqual(
      explicitSecond.items.map((item) => item.newName),
      ['photo.jpg', 'photo (3).jpg', 'photo (2).jpg'],
    );

    const invalidSkipsCurrent = planRenames(
      [
        file('a.jpg', { media: { writeKind: 'image', camera: 'photo' } }),
        file('b.jpg', { media: { writeKind: 'image', camera: 'photo' } }),
        file('photo (2).jpg', { media: { writeKind: 'image', camera: 'CON' } }),
      ],
      'C:\\Photos',
      {
        ...defaultRenameConfig,
        template: '[media.camera][.ext]',
        autoNumberDuplicates: true,
      },
      'win32',
    );
    assert.strictEqual(invalidSkipsCurrent.errorCount, 1);
    assert.deepStrictEqual(
      invalidSkipsCurrent.items.map((item) => [item.newName, item.status]),
      [
        ['photo.jpg', 'rename'],
        ['photo (3).jpg', 'rename'],
        ['CON.jpg', 'invalid'],
      ],
    );

    const invalidTargetCollision = planRenames(
      [
        file('a.jpg', { media: { writeKind: 'image', camera: 'taken' } }),
        file('taken.jpg', { media: { writeKind: 'image', camera: 'CON' } }),
      ],
      'C:\\Photos',
      {
        ...defaultRenameConfig,
        template: '[media.camera][.ext]',
        autoNumberDuplicates: false,
      },
      'win32',
    );
    assert.strictEqual(invalidTargetCollision.errorCount, 2);
    assert.deepStrictEqual(
      invalidTargetCollision.items.map((item) => item.status),
      ['duplicate', 'invalid'],
    );
  });

  test('preserves literal backslashes in POSIX rootFolder and strips Windows drive or UNC roots in parent tokens', () => {
    const posixBackslash = planRenames(
      [file('shot.jpg')],
      '/home/user/a\\b',
      {
        ...defaultRenameConfig,
        template: '[parent]_[name][.ext]',
      },
      'linux',
    );
    assert.strictEqual(posixBackslash.items[0].newName, 'a\\b_shot.jpg');

    const winDriveRoot = planRenames(
      [file('shot.jpg')],
      'C:\\',
      {
        ...defaultRenameConfig,
        template: '[parent][name][.ext]',
      },
      'win32',
    );
    assert.strictEqual(winDriveRoot.errorCount, 0);
    assert.strictEqual(winDriveRoot.items[0].newName, 'shot.jpg');

    const winDepthTwo = planRenames(
      [file('shot.jpg')],
      'C:\\Photos',
      {
        ...defaultRenameConfig,
        template: '[parent:2][parent]_[name][.ext]',
      },
      'win32',
    );
    assert.strictEqual(winDepthTwo.errorCount, 0);
    assert.strictEqual(winDepthTwo.items[0].newName, 'Photos_shot.jpg');

    for (const root of [
      '\\\\?\\C:\\Photos',
      '//./C:/Photos',
      '\\\\server\\share\\Photos',
      '\\\\?\\UNC\\server\\share\\Photos',
      '//?/UNC/server/share/Photos',
      '//./UNC/server/share/Photos',
    ]) {
      const plan = planRenames(
        [file('shot.jpg')],
        root,
        {
          ...defaultRenameConfig,
          template: '[parent:3][parent:2][parent]_[name][.ext]',
        },
        'win32',
      );
      assert.strictEqual(plan.errorCount, 0);
      assert.strictEqual(plan.items[0].newName, 'Photos_shot.jpg');
    }

    assert.strictEqual(
      parentNameOf('\\\\?\\UNC\\server\\share', 'shot.jpg', 1, 'win32'),
      '',
    );
    assert.strictEqual(parentNameOf('C:\\Photos', 'shot.jpg', 0, 'win32'), '');
    assert.strictEqual(parentNameOf('C:\\Photos', 'shot.jpg', -1, 'win32'), '');
    assert.strictEqual(
      parentNameOf('C:\\Photos', 'shot.jpg', 1.5, 'win32'),
      '',
    );
    assert.strictEqual(
      parentNameOf('C:\\Photos', 'shot.jpg', Number.NaN, 'win32'),
      '',
    );
  });

  test('moves thousands of paths along with as many renames in a moment, as each was looked for among all of them and the app stood still for half a minute', () => {
    const renames = Array.from({ length: 10_000 }, (_, at) => ({
      from: `Folder/${at}.TXT`,
      to: `Folder/new ${at}.txt`,
    }));
    const paths = [
      ...renames.map(({ from }) => from.toLowerCase()),
      'folder/other.txt',
      'top.txt',
    ];
    const started = performance.now();
    const remapped = paths.map(remapperOf(renames, 'win32'));
    assert.ok(performance.now() - started < 1000);
    assert.strictEqual(remapped[9_999], 'Folder/new 9999.txt');
    assert.deepStrictEqual(remapped.slice(-2), ['folder/other.txt', 'top.txt']);
  });

  test('follows a folder renamed after the files in it were', () => {
    const remap = remapperOf(
      [
        { from: 'a/b/one.txt', to: 'a/b/1.txt' },
        { from: 'a/b', to: 'a/c' },
        { from: 'a', to: 'z' },
      ],
      'linux',
    );
    assert.strictEqual(remap('a/b/one.txt'), 'z/c/1.txt');
    assert.strictEqual(remap('a/b/two/deep.txt'), 'z/c/two/deep.txt');
    assert.strictEqual(remap('ab/one.txt'), 'ab/one.txt');
    assert.strictEqual(remap('a'), 'z');
  });

  test('tracks loadingCount when media-dependent renames include pending loadingMedia rows', () => {
    const plan = planRenames(
      [
        {
          relative: 'ready.jpg',
          name: 'ready.jpg',
          folder: false,
          media: { writeKind: 'image', width: 1000, height: 800 },
        },
        {
          relative: 'pending.heic',
          name: 'pending.heic',
          folder: false,
          media: { writeKind: 'readonly' },
        },
      ],
      '/photos',
      { ...defaultRenameConfig, template: '[media.width]_[name][.ext]' },
      'linux',
      false,
    );
    assert.strictEqual(plan.renameCount, 1);
    assert.strictEqual(plan.loadingCount, 1);
    assert.strictEqual(plan.items[1]?.status, 'loadingMedia');
  });
});
