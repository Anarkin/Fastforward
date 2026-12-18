import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterEach, beforeAll, beforeEach, suite, test } from 'vitest';
import { removeFolder, tempFolder } from '../helpers/tempFolders';
import * as skippedTests from '../../../scripts/skippedTests.mts';

type SkippedTests = typeof skippedTests;

function loadSkippedTests(): Promise<SkippedTests> {
  return Promise.resolve(skippedTests);
}

const report = (
  ...files: readonly (readonly [
    string,
    readonly (readonly [string, string])[],
  ])[]
) => ({
  testResults: files.map(([name, tests]) => ({
    name: `/work/app/src/test/${name}`,
    assertionResults: tests.map(([fullName, status]) => ({ fullName, status })),
  })),
});

let folder: string;

beforeEach(() => {
  folder = tempFolder('skipped');
});

afterEach(() => {
  removeFolder(folder);
});

suite('Skipped tests of CI', () => {
  let script: SkippedTests;

  beforeAll(async () => {
    script = await loadSkippedTests();
  });

  test('names each test of a report that was skipped, left pending or marked to do, by its file and its whole name', () => {
    assert.deepStrictEqual(
      script.skippedOfReport(
        report(
          [
            'src/a.test.ts',
            [
              ['A one', 'passed'],
              ['A two', 'skipped'],
            ],
          ],
          [
            'src/b.test.ts',
            [
              ['B one', 'pending'],
              ['B two', 'todo'],
              ['B three', 'failed'],
            ],
          ],
        ),
      ),
      [
        'src/test/src/a.test.ts > A two',
        'src/test/src/b.test.ts > B one',
        'src/test/src/b.test.ts > B two',
      ],
    );
  });

  test('gathers the skipped tests of every shard of a system from the folders their reports were downloaded into', () => {
    const write = (shard: string, written: object) => {
      fs.mkdirSync(path.join(folder, shard));
      fs.writeFileSync(
        path.join(folder, shard, 'test-durations.json'),
        JSON.stringify(written),
      );
    };
    write('durations-Linux-0', report(['x.test.ts', [['X', 'skipped']]]));
    write('durations-Linux-1', report(['y.test.ts', [['Y', 'skipped']]]));
    write('durations-Windows-5', report(['z.test.ts', [['Z', 'passed']]]));
    assert.deepStrictEqual(script.skippedIn(folder), {
      linux: ['src/test/x.test.ts > X', 'src/test/y.test.ts > Y'],
      win32: [],
    });
  });

  test('tells which systems skip another number of tests than the file checked in says, naming what they skip, and nothing where every count is as checked in', () => {
    const skipped = { linux: ['a > one', 'b > two'], win32: [] };
    assert.deepStrictEqual(
      script.skipsChanged(skipped, { linux: 2, win32: 0 }),
      [],
    );
    assert.deepStrictEqual(
      script.skipsChanged(skipped, { linux: 1, win32: 0, darwin: 3 }),
      [
        'linux skips 2 tests rather than 1:\n  a > one\n  b > two',
        'darwin produced no test reports',
      ],
    );
    assert.deepStrictEqual(script.skipsChanged({}, { linux: 0, win32: 0 }), [
      'linux produced no test reports',
      'win32 produced no test reports',
    ]);
  });

  test('counts uploaded shards per platform and flags missing shards against the CI workflow matrix', () => {
    const write = (shard: string, written: object) => {
      fs.mkdirSync(path.join(folder, shard));
      fs.writeFileSync(
        path.join(folder, shard, 'test-durations.json'),
        JSON.stringify(written),
      );
    };
    write('durations-Linux-0', report(['x.test.ts', [['X', 'passed']]]));
    write('durations-Windows-1', report(['y.test.ts', [['Y', 'passed']]]));
    const { shards } = script.reportsIn(folder);
    assert.deepStrictEqual(shards, { linux: 1, win32: 1 });
    const expected = script.expectedShardsOf(
      [
        'jobs:',
        '  test:',
        '    strategy:',
        '      matrix:',
        '        include:',
        '          - os: ubuntu-24.04',
        '          - os: ubuntu-latest',
        '          - os: macos-15',
        '          - os: windows-2025',
      ].join('\n'),
    );
    assert.deepStrictEqual(expected, { linux: 2, darwin: 1, win32: 1 });
    assert.deepStrictEqual(script.missingShards(shards, expected), [
      'linux uploaded 1 of 2 test shards',
      'darwin uploaded 0 of 1 test shards',
    ]);
    const ciWorkflow = fs.readFileSync(
      path.join(
        __dirname,
        '..',
        '..',
        '..',
        '..',
        '.github',
        'workflows',
        'ci.yml',
      ),
      'utf8',
    );
    assert.deepStrictEqual(script.expectedShardsOf(ciWorkflow), {
      linux: 5,
      darwin: 5,
      win32: 8,
    });
    assert.throws(
      () =>
        script.expectedShardsOf(
          'jobs:\n  checks:\n    runs-on: ubuntu-latest\n',
        ),
      /no test job/,
    );
    assert.throws(
      () =>
        script.expectedShardsOf(
          'jobs:\n  test:\n    strategy:\n      matrix:\n        include:\n          - os: freebsd-latest\n',
        ),
      /unrecognized runner os: freebsd-latest/,
    );
    assert.throws(
      () =>
        script.expectedShardsOf('jobs:\n  test:\n    runs-on: ubuntu-latest\n'),
      /no matrix shards/,
    );
  });
});
