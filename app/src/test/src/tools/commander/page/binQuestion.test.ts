import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { emptyBinQuestion } from '../../../../../tools/commander/page/binQuestion';

suite('Commander empty bin confirmation', () => {
  test('shows a single volume row without a redundant total row', () => {
    assert.deepStrictEqual(
      emptyBinQuestion(
        {
          items: 1,
          bytes: 512,
          volumes: [{ location: 'C:\\', items: 1, bytes: 512 }],
        },
        'win32',
      ),
      {
        title: 'Empty Recycle Bin',
        message:
          "Permanently delete everything in the Recycle Bin? This can't be undone.",
        lines: [{ label: 'C:\\', text: '1 item, 512 B' }],
        confirm: 'Empty Recycle Bin',
      },
    );
  });

  test('lists each drive and adds a total row when multiple volumes hold items', () => {
    assert.deepStrictEqual(
      emptyBinQuestion(
        {
          items: 42,
          bytes: 4 * 1024 * 1024 * 1024,
          volumes: [
            { location: 'C:\\', items: 38, bytes: 3 * 1024 * 1024 * 1024 },
            { location: 'D:\\', items: 4, bytes: 1024 * 1024 * 1024 },
          ],
        },
        'win32',
      ),
      {
        title: 'Empty Recycle Bin',
        message:
          "Permanently delete everything in the Recycle Bin? This can't be undone.",
        lines: [
          { label: 'C:\\', text: '38 items, 3.0 GB' },
          { label: 'D:\\', text: '4 items, 1.0 GB' },
          { label: 'Total', text: '42 items, 4.0 GB' },
        ],
        confirm: 'Empty Recycle Bin',
      },
    );
  });

  test('adds an Other row when the overall total includes volumes outside lettered drives', () => {
    assert.deepStrictEqual(
      emptyBinQuestion(
        {
          items: 12,
          bytes: 3072,
          volumes: [{ location: 'C:\\', items: 10, bytes: 2048 }],
        },
        'win32',
      ).lines,
      [
        { label: 'C:\\', text: '10 items, 2.0 KB' },
        { label: 'Other', text: '2 items, 1.0 KB' },
        { label: 'Total', text: '12 items, 3.0 KB' },
      ],
    );
  });

  test('names the Trash on macOS and Linux and omits size when unknown', () => {
    assert.deepStrictEqual(
      emptyBinQuestion(
        {
          items: 7,
          bytes: undefined,
          volumes: [],
        },
        'darwin',
      ),
      {
        title: 'Empty Trash',
        message:
          "Permanently delete everything in the Trash? This can't be undone.",
        lines: [{ text: '7 items' }],
        confirm: 'Empty Trash',
      },
    );
  });
});
