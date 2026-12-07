import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import * as runs from '../../../scripts/perfRuns.mts';

function perfRuns(): Promise<typeof runs> {
  return Promise.resolve(runs);
}

suite('Running the perf scenarios several times', () => {
  test('takes the number of runs and the commit to compare with, passing the rest on to vitest', async () => {
    const { parseRunArgs } = await perfRuns();
    assert.deepStrictEqual(
      parseRunArgs([
        '--runs=5',
        '--against=HEAD~1',
        'src/test/git.perf.test.ts',
        '-t',
        'diff',
      ]),
      {
        runs: 5,
        against: 'HEAD~1',
        vitest: ['src/test/git.perf.test.ts', '-t', 'diff'],
      },
    );
    assert.deepStrictEqual(parseRunArgs([]), {
      runs: 5,
      against: undefined,
      vitest: [],
    });
    assert.throws(() => parseRunArgs(['--runs=0']), /--runs/);
  });

  test('names the build of a commit so it can be a folder', async () => {
    const { variantName } = await perfRuns();
    assert.strictEqual(variantName('origin/main'), 'origin-main');
    assert.strictEqual(variantName('HEAD~1'), 'HEAD-1');
  });

  test('takes turns at going first, so a machine that slows down over time weighs on both alike', async () => {
    const { runOrder } = await perfRuns();
    assert.deepStrictEqual(
      runOrder(['base', 'current'], 3).map(
        ({ variant, round }) => `${variant} ${round}`,
      ),
      ['base 1', 'current 1', 'current 2', 'base 2', 'base 3', 'current 3'],
    );
  });
});
