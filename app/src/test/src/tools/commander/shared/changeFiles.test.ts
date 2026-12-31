import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { strings } from '../../../../../lib/shared/strings';
import {
  defaultRenameConfig,
  isActionableDatePlanItem,
  planAttributeChanges,
  planDateChanges,
  recentConfigSummary,
  writeFallbackOffsetOf,
  type ChangeFileInfo,
} from '../../../../../tools/commander/shared/changeFiles';
import {
  localOffsetMinutes,
  localOffsetOfDateParts,
  timestampOfDateParts,
} from '../../../../../tools/commander/shared/dateParts';
import { keepAllFlags } from '../../../../../tools/commander/shared/mediaTypes';

suite('changeFiles date and attribute planning', () => {
  test('plans Set to with per-file increment and flags read-only media formats', () => {
    const files: ChangeFileInfo[] = [
      {
        relative: 'wa1.jpg',
        name: 'wa1.jpg',
        folder: false,
        media: { writeKind: 'image' },
      },
      {
        relative: 'wa2.mp4',
        name: 'wa2.mp4',
        folder: false,
        media: { writeKind: 'video' },
      },
      {
        relative: 'clip.mkv',
        name: 'clip.mkv',
        folder: false,
        media: { writeKind: 'readonly' },
      },
    ];
    const plan = planDateChanges(
      files,
      { media: true, modified: true, created: false },
      {
        kind: 'set',
        date: {
          year: 2026,
          month: 12,
          day: 8,
          hour: 19,
          minute: 10,
          second: 18,
        },
        stepSeconds: 1,
      },
      60,
    );
    assert.strictEqual(plan[0].status, 'apply');
    assert.strictEqual(plan[0].newDate?.second, 18);
    assert.strictEqual(plan[0].writeMedia, true);
    assert.strictEqual(plan[1].status, 'apply');
    assert.strictEqual(plan[1].newDate?.second, 19);
    assert.strictEqual(plan[1].writeMedia, true);
    assert.strictEqual(plan[2].status, 'readOnlyMedia');
    assert.strictEqual(plan[2].writeMedia, false);
    assert.strictEqual(plan[2].writeModified, true);
    assert.strictEqual(plan[2].newDate?.second, 20);
  });

  test('plans Shift by, From filename, and Sync from other date', () => {
    const files: ChangeFileInfo[] = [
      {
        relative: 'IMG_20260814_162500.jpg',
        name: 'IMG_20260814_162500.jpg',
        folder: false,
        modified: new Date(2026, 7, 14, 18, 0, 0).getTime(),
        media: {
          writeKind: 'image',
          date: {
            year: 2026,
            month: 8,
            day: 14,
            hour: 14,
            minute: 25,
            second: 0,
          },
        },
      },
    ];
    const shifted = planDateChanges(
      files,
      { media: true, modified: false, created: false },
      { kind: 'shift', days: 0, hours: 2, minutes: 0, seconds: 0 },
      120,
    );
    assert.strictEqual(shifted[0].newDate?.hour, 16);

    const fromName = planDateChanges(
      files,
      { media: true, modified: false, created: false },
      { kind: 'fromFilename' },
      120,
    );
    assert.strictEqual(fromName[0].newDate?.hour, 16);
    assert.strictEqual(fromName[0].newDate?.minute, 25);

    const synced = planDateChanges(
      files,
      { media: false, modified: true, created: false },
      { kind: 'sync', source: 'media' },
      120,
    );
    assert.strictEqual(synced[0].newDate?.hour, 14);
  });

  test('plans tri-state OS attribute changes preserving untouched flags', () => {
    const files: ChangeFileInfo[] = [
      {
        relative: 'a.txt',
        name: 'a.txt',
        folder: false,
        flags: { readOnly: false, hidden: true, system: false, archive: true },
      },
      {
        relative: 'b.txt',
        name: 'b.txt',
        folder: false,
        flags: { readOnly: false, hidden: false, system: false, archive: true },
      },
    ];
    const plan = planAttributeChanges(
      files,
      { ...keepAllFlags, hidden: 'clear' },
      'win32',
    );
    assert.strictEqual(plan[0].changed, true);
    assert.strictEqual(plan[0].next.hidden, false);
    assert.strictEqual(plan[0].next.archive, true);
    assert.strictEqual(plan[1].changed, false);
  });

  test('does not fabricate missing media dates on Shift by and skips unchanged date plans', () => {
    const mtime = new Date(2026, 7, 14, 18, 0, 0).getTime();
    const mtimeOffset = localOffsetMinutes(new Date(mtime));
    const files: ChangeFileInfo[] = [
      {
        relative: 'no-exif.jpg',
        name: 'no-exif.jpg',
        folder: false,
        modified: mtime,
        media: { writeKind: 'image' },
      },
    ];

    const mediaOnly = planDateChanges(
      files,
      { media: true, modified: false, created: false },
      { kind: 'shift', days: 0, hours: 1, minutes: 0, seconds: 0 },
      mtimeOffset,
    );
    assert.strictEqual(mediaOnly[0].currentDate, undefined);
    assert.strictEqual(mediaOnly[0].status, 'missingSource');
    assert.strictEqual(isActionableDatePlanItem(mediaOnly[0]), false);

    const mediaAndModified = planDateChanges(
      files,
      { media: true, modified: true, created: false },
      { kind: 'shift', days: 0, hours: 1, minutes: 0, seconds: 0 },
      mtimeOffset,
    );
    assert.strictEqual(mediaAndModified[0].status, 'apply');
    assert.strictEqual(mediaAndModified[0].writeMedia, false);
    assert.strictEqual(mediaAndModified[0].writeModified, true);
    assert.strictEqual(mediaAndModified[0].newDate?.hour, 19);
    assert.strictEqual(isActionableDatePlanItem(mediaAndModified[0]), true);

    const unchanged = planDateChanges(
      files,
      { media: false, modified: true, created: false },
      {
        kind: 'set',
        date: {
          year: 2026,
          month: 8,
          day: 14,
          hour: 18,
          minute: 0,
          second: 0,
        },
        stepSeconds: 0,
      },
      mtimeOffset,
    );
    assert.strictEqual(unchanged[0].status, 'unchanged');
    assert.strictEqual(unchanged[0].writeModified, false);
    assert.strictEqual(isActionableDatePlanItem(unchanged[0]), false);

    const nonWritable: ChangeFileInfo[] = [
      {
        relative: 'notes.txt',
        name: 'notes.txt',
        folder: false,
        modified: mtime,
        media: { writeKind: 'none' },
      },
      {
        relative: 'album',
        name: 'album',
        folder: true,
        modified: mtime,
      },
      {
        relative: 'clip.mkv',
        name: 'clip.mkv',
        folder: false,
        modified: mtime,
        media: { writeKind: 'readonly' },
      },
    ];
    const noOpShift = planDateChanges(
      nonWritable,
      { media: true, modified: true, created: false },
      { kind: 'shift', days: 0, hours: 0, minutes: 0, seconds: 0 },
      mtimeOffset,
    );
    const noOpSync = planDateChanges(
      nonWritable,
      { media: true, modified: true, created: false },
      { kind: 'sync', source: 'modified' },
      mtimeOffset,
    );
    const noOpSet = planDateChanges(
      nonWritable,
      { media: true, modified: true, created: false },
      {
        kind: 'set',
        date: {
          year: 2026,
          month: 8,
          day: 14,
          hour: 18,
          minute: 0,
          second: 0,
        },
        stepSeconds: 0,
      },
      mtimeOffset,
    );
    for (const plan of [noOpShift, noOpSync, noOpSet]) {
      assert.strictEqual(plan[0].status, 'noMediaSupport');
      assert.strictEqual(plan[1].status, 'noMediaSupport');
      assert.strictEqual(plan[2].status, 'readOnlyMedia');
      for (const item of plan) {
        assert.strictEqual(item.writeModified, false);
        assert.strictEqual(item.newDate, undefined);
        assert.strictEqual(isActionableDatePlanItem(item), false);
      }
    }
  });

  test('compares OS timestamps by UTC instant and uses per-date local offsets for fromFilename, offset-less sync, and OS shifts', () => {
    const utcInstant = Date.UTC(2026, 7, 14, 16, 0, 0);
    const foreignPhoto: ChangeFileInfo[] = [
      {
        relative: 'tokyo.jpg',
        name: 'tokyo.jpg',
        folder: false,
        modified: utcInstant,
        media: {
          writeKind: 'image',
          date: {
            year: 2026,
            month: 8,
            day: 14,
            hour: 12,
            minute: 0,
            second: 0,
            offsetMinutes: -240,
          },
        },
      },
    ];

    const sameInstantSet = planDateChanges(
      foreignPhoto,
      { media: false, modified: true, created: false },
      {
        kind: 'set',
        date: {
          year: 2026,
          month: 8,
          day: 14,
          hour: 18,
          minute: 0,
          second: 0,
        },
        stepSeconds: 0,
      },
      120,
    );
    assert.strictEqual(sameInstantSet[0].status, 'unchanged');
    assert.strictEqual(sameInstantSet[0].writeModified, false);

    const sameInstantSync = planDateChanges(
      foreignPhoto,
      { media: false, modified: true, created: false },
      { kind: 'sync', source: 'media' },
      540,
    );
    assert.strictEqual(sameInstantSync[0].status, 'unchanged');
    assert.strictEqual(sameInstantSync[0].writeModified, false);

    const seasonal: ChangeFileInfo[] = [
      {
        relative: 'IMG_20260115_120000.jpg',
        name: 'IMG_20260115_120000.jpg',
        folder: false,
        media: { writeKind: 'image' },
      },
      {
        relative: 'IMG_20260815_120000.jpg',
        name: 'IMG_20260815_120000.jpg',
        folder: false,
        media: {
          writeKind: 'image',
          date: {
            year: 2026,
            month: 8,
            day: 15,
            hour: 12,
            minute: 0,
            second: 0,
          },
        },
      },
    ];
    const fromFilename = planDateChanges(
      seasonal,
      { media: true, modified: true, created: false },
      { kind: 'fromFilename' },
      540,
    );
    assert.strictEqual(
      fromFilename[0].newDate?.offsetMinutes,
      localOffsetMinutes(new Date(2026, 0, 15, 12, 0, 0)),
    );
    assert.strictEqual(
      fromFilename[1].newDate?.offsetMinutes,
      localOffsetMinutes(new Date(2026, 7, 15, 12, 0, 0)),
    );
    assert.ok(fromFilename[0].newDate !== undefined);
    assert.strictEqual(
      timestampOfDateParts(fromFilename[0].newDate),
      new Date(2026, 0, 15, 12, 0, 0).getTime(),
    );

    const syncOffsetless = planDateChanges(
      [seasonal[1]],
      { media: true, modified: true, created: false },
      { kind: 'sync', source: 'media' },
      540,
    );
    assert.strictEqual(syncOffsetless[0].writeMedia, false);
    assert.strictEqual(syncOffsetless[0].writeModified, true);
    assert.strictEqual(
      syncOffsetless[0].newDate?.offsetMinutes,
      localOffsetMinutes(new Date(2026, 7, 15, 12, 0, 0)),
    );

    const syncMediaOntoSelf = planDateChanges(
      [seasonal[1]],
      { media: true, modified: false, created: false },
      { kind: 'sync', source: 'media' },
      540,
    );
    assert.strictEqual(syncMediaOntoSelf[0].status, 'unchanged');
    assert.strictEqual(syncMediaOntoSelf[0].writeMedia, false);

    const createdMatch = planDateChanges(
      [
        {
          relative: 'created.txt',
          name: 'created.txt',
          folder: false,
          created: utcInstant + 750,
        },
      ],
      { media: false, modified: false, created: true },
      {
        kind: 'set',
        date: {
          year: 2026,
          month: 8,
          day: 14,
          hour: 18,
          minute: 0,
          second: 0,
        },
        stepSeconds: 0,
      },
      120,
    );
    assert.strictEqual(createdMatch[0].status, 'unchanged');
    assert.strictEqual(createdMatch[0].writeCreated, false);

    const winterMtime = new Date(2026, 0, 15, 12, 0, 0).getTime();
    const shiftedOs = planDateChanges(
      [
        {
          relative: 'winter.txt',
          name: 'winter.txt',
          folder: false,
          modified: winterMtime,
        },
      ],
      { media: false, modified: true, created: false },
      { kind: 'shift', days: 180, hours: 0, minutes: 0, seconds: 0 },
      540,
    );
    assert.ok(shiftedOs[0].newDate !== undefined);
    const shiftedEpoch = timestampOfDateParts(shiftedOs[0].newDate);
    assert.strictEqual(shiftedEpoch, winterMtime + 180 * 86_400_000);
    assert.strictEqual(
      shiftedOs[0].newDate.offsetMinutes,
      localOffsetMinutes(new Date(shiftedEpoch)),
    );
    const shiftedBack = planDateChanges(
      [
        {
          relative: 'winter.txt',
          name: 'winter.txt',
          folder: false,
          modified: shiftedEpoch,
        },
      ],
      { media: false, modified: true, created: false },
      { kind: 'shift', days: -180, hours: 0, minutes: 0, seconds: 0 },
      540,
    );
    assert.ok(shiftedBack[0].newDate !== undefined);
    assert.strictEqual(
      timestampOfDateParts(shiftedBack[0].newDate),
      winterMtime,
    );

    const readOnlyVideo = planDateChanges(
      [
        {
          relative: 'clip.mkv',
          name: 'clip.mkv',
          folder: false,
          modified: winterMtime,
          media: {
            writeKind: 'readonly',
            date: {
              year: 2026,
              month: 1,
              day: 15,
              hour: 12,
              minute: 0,
              second: 0,
              offsetMinutes: localOffsetMinutes(new Date(winterMtime)),
            },
          },
        },
      ],
      { media: true, modified: true, created: false },
      { kind: 'shift', days: 180, hours: 0, minutes: 0, seconds: 0 },
      540,
    );
    assert.strictEqual(readOnlyVideo[0].status, 'readOnlyMedia');
    assert.strictEqual(readOnlyVideo[0].writeMedia, false);
    assert.strictEqual(readOnlyVideo[0].writeModified, true);
    assert.ok(readOnlyVideo[0].newDate !== undefined);
    assert.strictEqual(
      timestampOfDateParts(readOnlyVideo[0].newDate),
      winterMtime + 180 * 86_400_000,
    );
    assert.strictEqual(
      readOnlyVideo[0].newDate.offsetMinutes,
      localOffsetMinutes(new Date(winterMtime + 180 * 86_400_000)),
    );

    const overflowSet = planDateChanges(
      [
        { relative: 'a.jpg', name: 'a.jpg', folder: false },
        { relative: 'b.jpg', name: 'b.jpg', folder: false },
      ],
      { media: false, modified: true, created: false },
      {
        kind: 'set',
        date: {
          year: 9999,
          month: 12,
          day: 31,
          hour: 23,
          minute: 59,
          second: 59,
        },
        stepSeconds: 10,
      },
      0,
    );
    assert.strictEqual(overflowSet[0].status, 'apply');
    assert.strictEqual(overflowSet[1].status, 'invalidDate');

    const underflowShift = planDateChanges(
      [
        {
          relative: 'old.jpg',
          name: 'old.jpg',
          folder: false,
          modified: Date.UTC(1900, 0, 1, 0, 0, 0),
          media: {
            writeKind: 'image',
            date: {
              year: 1900,
              month: 1,
              day: 1,
              hour: 0,
              minute: 0,
              second: 0,
            },
          },
        },
        {
          relative: 'old.txt',
          name: 'old.txt',
          folder: false,
          modified: Date.UTC(1900, 0, 2, 0, 0, 0),
        },
      ],
      { media: true, modified: true, created: false },
      { kind: 'shift', days: -10, hours: 0, minutes: 0, seconds: 0 },
      0,
    );
    assert.strictEqual(underflowShift[0].status, 'invalidDate');
    assert.strictEqual(underflowShift[1].status, 'invalidDate');

    const targetDate = {
      year: 2026,
      month: 8,
      day: 15,
      hour: 12,
      minute: 0,
      second: 0,
    };
    assert.strictEqual(
      writeFallbackOffsetOf(
        { kind: 'set', date: targetDate, stepSeconds: 0 },
        540,
        targetDate,
      ),
      540,
    );
    assert.strictEqual(
      writeFallbackOffsetOf(
        { kind: 'shift', days: 0, hours: 1, minutes: 0, seconds: 0 },
        540,
        targetDate,
      ),
      localOffsetOfDateParts(targetDate),
    );
  });

  test('formats recent rename summaries using shared strings and symbols', () => {
    const summary = recentConfigSummary({
      ...defaultRenameConfig,
      template: '[name]-[counter][.ext]',
      find: '_',
      replace: '-',
      counterDigits: 3,
      caseMode: 'title',
    });
    assert.ok(summary.includes(strings.symbols.arrowRight));
    assert.ok(summary.includes(strings.commander.changeRecentDigits(3)));
    assert.ok(summary.includes(strings.commander.changeCases.title));
  });

  test('skips POSIX symbolic links when planning attribute changes so batches do not fail trying to chmod links', () => {
    const planned = planAttributeChanges(
      [
        {
          relative: 'link',
          name: 'link',
          folder: false,
          modified: 0,
          symlink: true,
          flags: { readOnly: false, executable: true },
        },
        {
          relative: 'file.sh',
          name: 'file.sh',
          folder: false,
          modified: 0,
          flags: { readOnly: false, executable: true },
        },
      ],
      {
        readOnly: 'set',
        hidden: 'keep',
        system: 'keep',
        archive: 'keep',
        executable: 'clear',
      },
      'linux',
    );
    assert.strictEqual(planned[0]?.changed, false);
    assert.strictEqual(planned[1]?.changed, true);
  });

  test('marks media-dependent date shift and sync as loadingMedia while mediaLoading is true, while still planning set', () => {
    const photo = {
      relative: 'shot.jpg',
      name: 'shot.jpg',
      folder: false,
      modified: new Date(2026, 5, 1, 12, 0, 0).getTime(),
      media: { writeKind: 'image' as const },
    };
    const shifted = planDateChanges(
      [photo],
      { media: true, modified: true, created: false },
      { kind: 'shift', days: 0, hours: 1, minutes: 0, seconds: 0 },
      0,
      true,
    );
    assert.strictEqual(shifted[0]?.status, 'loadingMedia');
    assert.strictEqual(shifted[0]?.writeModified, false);

    const synced = planDateChanges(
      [photo],
      { media: false, modified: true, created: false },
      { kind: 'sync', source: 'media' },
      0,
      true,
    );
    assert.strictEqual(synced[0]?.status, 'loadingMedia');

    const setNow = planDateChanges(
      [photo],
      { media: true, modified: true, created: false },
      {
        kind: 'set',
        date: { year: 2026, month: 6, day: 1, hour: 12, minute: 0, second: 0 },
        stepSeconds: 0,
      },
      0,
      true,
    );
    assert.strictEqual(setNow[0]?.status, 'apply');
  });
});
