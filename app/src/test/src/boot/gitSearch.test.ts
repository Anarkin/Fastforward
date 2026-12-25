import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { searchingAgain, startGitLocator } from '../../../boot/gitSearch';
import type { GitSearch } from '../../../tools/git/main/locate';

suite('Searching for git again', () => {
  test('looks on the PATH the app started with and in the folders saved to the PATH of Windows since, read again at each look, so installing Git for Windows needs no restart', async () => {
    const saved = [
      ['C:\\Windows\\system32'],
      ['C:\\Windows\\system32'],
      ['C:\\Windows\\system32', 'C:\\Program Files\\Git\\cmd'],
    ];
    const paths: (string | undefined)[] = [];
    const search = searchingAgain(
      { Path: 'C:\\Windows\\system32' },
      () => saved.shift() ?? [],
      (env) => {
        paths.push(env.Path);
        return Promise.resolve<GitSearch>({ kind: 'missing' });
      },
    );

    await search();
    await search();

    assert.deepStrictEqual(paths, [
      'C:\\Windows\\system32',
      'C:\\Windows\\system32;C:\\Program Files\\Git\\cmd',
    ]);
  });

  test('starts locating git immediately without reading saved Windows paths when git is already found at startup', async () => {
    const envReady = Promise.withResolvers<void>();
    const found: GitSearch = {
      kind: 'found',
      path: 'C:\\Program Files\\Git\\cmd\\git.exe',
      version: '2.52.0',
    };
    let readSavedCalls = 0;
    const locator = startGitLocator(
      'win32',
      { Path: 'C:\\Program Files\\Git\\cmd' },
      () => envReady.promise,
      () => {
        readSavedCalls += 1;
        return Promise.resolve(() => []);
      },
      () => Promise.resolve(found),
    );

    assert.strictEqual(locator.pending, true);
    envReady.resolve();
    assert.deepStrictEqual(await locator.settled(), found);
    assert.strictEqual(locator.pending, false);
    assert.strictEqual(readSavedCalls, 0);
  });

  test('reads saved Windows paths when initial git search misses so a newly installed git is found on retry', async () => {
    const saved = [
      ['C:\\Windows\\system32'],
      ['C:\\Windows\\system32', 'C:\\Program Files\\Git\\cmd'],
    ];
    const seenPaths: (string | undefined)[] = [];
    const found: GitSearch = {
      kind: 'found',
      path: 'C:\\Program Files\\Git\\cmd\\git.exe',
      version: '2.52.0',
    };
    let readSavedCalls = 0;
    const locator = startGitLocator(
      'win32',
      { Path: 'C:\\Windows\\system32' },
      () => Promise.resolve(),
      () => {
        readSavedCalls += 1;
        return Promise.resolve(() => saved.shift() ?? []);
      },
      (env) => {
        seenPaths.push(env?.Path);
        return Promise.resolve<GitSearch>(
          env?.Path?.includes('Git') ? found : { kind: 'missing' },
        );
      },
    );

    assert.deepStrictEqual(await locator.settled(), { kind: 'missing' });
    assert.strictEqual(readSavedCalls, 1);
    assert.deepStrictEqual(await locator.located(), found);
    assert.deepStrictEqual(seenPaths, [
      'C:\\Windows\\system32',
      'C:\\Windows\\system32;C:\\Program Files\\Git\\cmd',
    ]);
  });

  test('retries cleanly on located when the initial find rejects and preserves tooOld if readSaved rejects', async () => {
    const found: GitSearch = {
      kind: 'found',
      path: 'C:\\Program Files\\Git\\cmd\\git.exe',
      version: '2.52.0',
    };
    let attempts = 0;
    const recovering = startGitLocator(
      'win32',
      { Path: 'C:\\Windows\\system32' },
      () => Promise.resolve(),
      () => Promise.resolve(() => []),
      () => {
        attempts += 1;
        return attempts === 1
          ? Promise.reject(new Error('spawn EBUSY'))
          : Promise.resolve(found);
      },
    );
    assert.deepStrictEqual(await recovering.settled(), { kind: 'missing' });
    assert.deepStrictEqual(await recovering.located(), found);
    assert.strictEqual(attempts, 2);

    const tooOld: GitSearch = {
      kind: 'tooOld',
      path: 'C:\\Git\\git.exe',
      version: '2.40.0',
    };
    const preserved = startGitLocator(
      'win32',
      { Path: 'C:\\Git' },
      () => Promise.resolve(),
      () => Promise.reject(new Error('registry unavailable')),
      () => Promise.resolve(tooOld),
    );
    assert.deepStrictEqual(await preserved.settled(), tooOld);
    assert.deepStrictEqual(await preserved.located(), tooOld);
  });
});
