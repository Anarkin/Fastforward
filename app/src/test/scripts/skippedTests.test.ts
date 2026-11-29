import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterEach, beforeAll, beforeEach, suite, test } from 'vitest';
import { pathToFileURL } from 'node:url';
import { removeFolder, tempFolder } from '../helpers/tempFolders';

type Skipped = Partial<Record<string, readonly string[]>>;

interface SkippedTests {
  readonly skippedOfReport: (report: object) => string[];
  readonly skippedIn: (folder: string) => Skipped;
  readonly skipsChanged: (
    skipped: Skipped,
    counted: Readonly<Record<string, number>>,
  ) => string[];
}

async function loadSkippedTests(): Promise<SkippedTests> {
  const loaded: SkippedTests = await import(
    pathToFileURL(
      path.join(__dirname, '..', '..', '..', 'scripts', 'skippedTests.mts'),
    ).href
  );
  return loaded;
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
      ['linux skips 2 tests rather than 1:\n  a > one\n  b > two'],
    );
  });
});
