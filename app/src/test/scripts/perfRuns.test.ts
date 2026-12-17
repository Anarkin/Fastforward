import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterEach, suite, test } from 'vitest';
import { removeFolder, tempFolder } from '../helpers/tempFolders';
import * as runs from '../../../scripts/perfRuns.mts';

function perfRuns(): Promise<typeof runs> {
  return Promise.resolve(runs);
}

suite('Running the perf scenarios several times', () => {
  let folder: string | undefined;

  afterEach(() => {
    if (folder !== undefined) {
      removeFolder(folder);
      folder = undefined;
    }
  });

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
    assert.throws(() => parseRunArgs(['--against=']), /--against/);
    assert.throws(() => parseRunArgs(['--against=   ']), /--against/);
  });

  test('names the build of a commit so it can be a safe folder distinct from current', async () => {
    const { buildFolder, currentVariant, variantName } = await perfRuns();
    assert.strictEqual(variantName('origin/main'), 'origin-main');
    assert.strictEqual(variantName('HEAD~1'), 'HEAD-1');
    for (const tricky of [
      '.',
      '..',
      '...',
      'current',
      'CURRENT',
      'Current',
      'CURRENT.',
      '../current',
      'foo.',
    ]) {
      const name = variantName(tricky);
      assert.notStrictEqual(name, '');
      assert.notStrictEqual(name, '.');
      assert.notStrictEqual(name, '..');
      assert.notStrictEqual(name.toLowerCase(), currentVariant);
      assert.ok(!name.endsWith('.'));
    }
    const base = path.resolve('/tmp/perf-build');
    assert.strictEqual(
      buildFolder(base, variantName('..')),
      path.join(base, variantName('..')),
    );
    assert.throws(() => buildFolder(base, '..'));
    assert.throws(() => buildFolder(base, '.'));
    assert.throws(() => buildFolder(base, ''));
    assert.throws(() => buildFolder(base, 'a/b'));
  });

  test('lists cached native build artifacts including 7-Zip, ExifTool, and Windows launcher', async () => {
    const { cachedBuildArtifacts } = await perfRuns();
    assert.deepStrictEqual(cachedBuildArtifacts('linux', 'x64'), [
      path.join('build', '7zip', 'linux-x64'),
      path.join('build', 'exiftool', 'linux-x64'),
    ]);
    assert.deepStrictEqual(cachedBuildArtifacts('win32', 'x64'), [
      path.join('build', '7zip', 'win32-x64'),
      path.join('build', 'exiftool', 'win32-x64'),
      path.join('build', 'launcher'),
    ]);
  });

  test('cleans trace files from a round folder and tolerates a missing folder', async () => {
    const { cleanRoundTraces } = await perfRuns();
    const root = tempFolder('perf-traces');
    folder = root;
    assert.doesNotThrow(() => cleanRoundTraces(path.join(root, 'missing')));
    const round = path.join(root, 'round-1');
    fs.mkdirSync(round, { recursive: true });
    fs.writeFileSync(path.join(round, 'one.trace.json'), '{}');
    fs.writeFileSync(path.join(round, 'result.json'), '{}');
    cleanRoundTraces(round);
    assert.deepStrictEqual(fs.readdirSync(round), ['result.json']);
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
