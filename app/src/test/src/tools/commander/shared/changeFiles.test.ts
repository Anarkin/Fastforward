import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { strings } from '../../../../../lib/shared/strings';
import {
  defaultRenameConfig,
  isActionableDatePlanItem,
  planAttributeChanges,
  planDateChanges,
  recentConfigSummary,
  type ChangeFileInfo,
} from '../../../../../tools/commander/shared/changeFiles';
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
      120,
    );
    assert.strictEqual(mediaOnly[0].currentDate, undefined);
    assert.strictEqual(mediaOnly[0].status, 'missingSource');
    assert.strictEqual(isActionableDatePlanItem(mediaOnly[0]), false);

    const mediaAndModified = planDateChanges(
      files,
      { media: true, modified: true, created: false },
      { kind: 'shift', days: 0, hours: 1, minutes: 0, seconds: 0 },
      120,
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
      120,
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
      120,
    );
    const noOpSync = planDateChanges(
      nonWritable,
      { media: true, modified: true, created: false },
      { kind: 'sync', source: 'modified' },
      120,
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
      120,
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
});
