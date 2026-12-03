import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { strings } from '../../lib/shared/strings';
import { spaceAsLeft } from './driveSpaces';

const gigabytes = 1024 ** 3;
const space = (free: number) =>
  strings.commander.driveSpace(free * gigabytes, 320 * gigabytes);

suite('The free space of a drive in a tab shown again', () => {
  test('takes the free space a tab reads anew for the one it was left with, as the tests filling the drive of a machine of CI took it from 94 to 93 GB while a tab was away', () => {
    assert.strictEqual(
      spaceAsLeft(
        ['C:\\', space(93), 'notes.txt'].join('\n'),
        ['C:\\', space(94), 'notes.txt'].join('\n'),
      ),
      ['C:\\', space(94), 'notes.txt'].join('\n'),
    );
  });

  test('keeps every other line as the tab shows it, and a free space where the tab left none, so a tab that came back otherwise still fails', () => {
    assert.strictEqual(
      spaceAsLeft(
        ['D:\\', space(93), 'other.txt'].join('\n'),
        ['C:\\', 'notes.txt'].join('\n'),
      ),
      ['D:\\', space(93), 'other.txt'].join('\n'),
    );
  });
});
