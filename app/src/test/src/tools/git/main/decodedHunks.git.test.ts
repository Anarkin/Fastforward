import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { suite, test } from 'vitest';
import { decodedHunks } from '../../../../../tools/git/main/decodedHunks';
import { installedGit } from '../../../../helpers/repositories';
import { tempFolder } from '../../../../helpers/tempFolders';

const hunksOf = (diffed: string) => diffed.slice(diffed.indexOf('@@'));

suite('Hunks of two texts decoded', () => {
  test('diffs two texts by copies put in place whole and never written over, so a git still reading them for a call made at once never reads one emptied, as the two files of a commit alike but for their encodings were', async () => {
    const git = await installedGit();
    const copies = path.join(tempFolder('decoded-hunks'), 'copies');
    const old = 'naïve café\nsecond line\n';
    const changed = `${old}third ü\n`;
    const added = '@@ -1,2 +1,3 @@\n naïve café\n second line\n+third ü\n';

    const first = await decodedHunks(git, copies, old, changed, {});
    const [folder = ''] = fs.readdirSync(copies);
    const sides = ['new', 'old'].map((side) => path.join(copies, folder, side));
    const placed = new Date(2000, 0, 1);
    for (const side of sides) {
      fs.utimesSync(side, placed, placed);
    }
    const again = await decodedHunks(git, copies, old, changed, {});

    assert.deepStrictEqual(
      {
        first: hunksOf(first),
        again: hunksOf(again),
        copies: fs.readdirSync(path.join(copies, folder)).toSorted(),
        written: sides.map((side) => fs.statSync(side).mtimeMs),
      },
      {
        first: added,
        again: added,
        copies: ['new', 'old'],
        written: [placed.getTime(), placed.getTime()],
      },
    );
  });
});
