import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import {
  addSecondsToDateParts,
  datePartsOfTimestamp,
  dateTextOf,
  exifDateTextOf,
  exifDateWithOffsetOf,
  extractFilenameDate,
  formatDatePattern,
  localOffsetMinutes,
  localOffsetOfDateParts,
  parseDateInput,
  parseMediaDate,
  sameEpochSecond,
  shiftDateParts,
  timeTextOf,
} from '../../../../../tools/commander/shared/dateParts';

suite('dateParts', () => {
  test('parses EXIF and QuickTime timestamps with optional timezone offsets', () => {
    assert.deepStrictEqual(parseMediaDate('2026:10:23 07:02:45', '+02:00'), {
      year: 2026,
      month: 10,
      day: 23,
      hour: 7,
      minute: 2,
      second: 45,
      offsetMinutes: 120,
    });
    assert.deepStrictEqual(parseMediaDate('2026:10:23 07:02:45-05:30'), {
      year: 2026,
      month: 10,
      day: 23,
      hour: 7,
      minute: 2,
      second: 45,
      offsetMinutes: -330,
    });
    assert.strictEqual(parseMediaDate('0000:00:00 00:00:00'), undefined);
    assert.strictEqual(parseMediaDate('2026:02:30 12:00:00'), undefined);
  });

  test('shifts and increments wall-clock timestamps across day, month, and year rollovers', () => {
    const start = {
      year: 2026,
      month: 12,
      day: 31,
      hour: 23,
      minute: 59,
      second: 59,
      offsetMinutes: 60,
    };
    assert.deepStrictEqual(addSecondsToDateParts(start, 1), {
      year: 2027,
      month: 1,
      day: 1,
      hour: 0,
      minute: 0,
      second: 0,
      offsetMinutes: 60,
    });
    assert.deepStrictEqual(
      shiftDateParts(
        { year: 2026, month: 3, day: 1, hour: 1, minute: 0, second: 0 },
        { days: 0, hours: -2, minutes: 0, seconds: 0 },
      ),
      { year: 2026, month: 2, day: 28, hour: 23, minute: 0, second: 0 },
    );
  });

  test('extracts dates from common phone, camera, WhatsApp, and renamed filenames', () => {
    assert.deepStrictEqual(extractFilenameDate('2026-10-23--07-02-45.JPG'), {
      year: 2026,
      month: 10,
      day: 23,
      hour: 7,
      minute: 2,
      second: 45,
    });
    assert.deepStrictEqual(extractFilenameDate('PXL_20260814_162500.mp4'), {
      year: 2026,
      month: 8,
      day: 14,
      hour: 16,
      minute: 25,
      second: 0,
    });
    assert.deepStrictEqual(extractFilenameDate('IMG-20260814-WA0003.jpg'), {
      year: 2026,
      month: 8,
      day: 14,
      hour: 0,
      minute: 0,
      second: 0,
    });
    assert.deepStrictEqual(
      extractFilenameDate('Screenshot 2026-06-07 19-10-18.png'),
      { year: 2026, month: 6, day: 7, hour: 19, minute: 10, second: 18 },
    );
    assert.strictEqual(extractFilenameDate('IMG_8425.JPG'), undefined);
  });

  test('formats dates and parses form input', () => {
    const parsed = parseDateInput('2026-12-08', '19:10:18', 60);
    assert.ok(parsed);
    assert.strictEqual(dateTextOf(parsed), '2026-12-08');
    assert.strictEqual(timeTextOf(parsed), '19-10-18');
    assert.strictEqual(exifDateTextOf(parsed), '2026:12:08 19:10:18');
    assert.strictEqual(
      exifDateWithOffsetOf(parsed, 0),
      '2026:12:08 19:10:18+01:00',
    );
    assert.strictEqual(
      formatDatePattern(parsed, 'YYYY-MM-DD--HH-mm-ss'),
      '2026-12-08--19-10-18',
    );
  });

  test('normalizes zero offsets and compares epoch seconds consistently with datePartsOfTimestamp across sub-second and negative timestamps', () => {
    const sample = {
      year: 2026,
      month: 8,
      day: 14,
      hour: 12,
      minute: 0,
      second: 0,
    };
    assert.strictEqual(Object.is(localOffsetMinutes(new Date(0)), -0), false);
    assert.strictEqual(Object.is(localOffsetOfDateParts(sample), -0), false);

    const positiveUtc = Date.UTC(2026, 7, 14, 16, 0, 0);
    assert.strictEqual(
      sameEpochSecond(positiveUtc + 750, {
        year: 2026,
        month: 8,
        day: 14,
        hour: 18,
        minute: 0,
        second: 0,
        offsetMinutes: 120,
      }),
      true,
    );
    assert.strictEqual(
      sameEpochSecond(-500, {
        year: 1969,
        month: 12,
        day: 31,
        hour: 23,
        minute: 59,
        second: 59,
        offsetMinutes: 0,
      }),
      true,
    );
    const fractionalPreEpoch = datePartsOfTimestamp(-1000.5);
    assert.ok(fractionalPreEpoch !== undefined);
    assert.strictEqual(sameEpochSecond(-1000.5, fractionalPreEpoch), true);
    assert.strictEqual(sameEpochSecond(undefined, fractionalPreEpoch), false);
    assert.strictEqual(sameEpochSecond(Number.NaN, fractionalPreEpoch), false);
  });
});
