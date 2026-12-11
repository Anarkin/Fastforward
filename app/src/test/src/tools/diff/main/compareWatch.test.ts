import { EventEmitter } from 'node:events';
import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterEach, beforeEach, suite, test } from 'vitest';
import type { FSWatcher } from '../../../../../lib/main/files';
import type { StartWatching } from '../../../../../lib/main/watch';
import { watchFiles } from '../../../../../tools/diff/main/compareWatch';
import { waitFor } from '../../../../helpers/fixtures';
import { removeFolder, tempFolder } from '../../../../helpers/tempFolders';

const noFailure = () => undefined;

suite('Watching the files compared', () => {
  let folder: string;
  let stops: (() => void)[];

  beforeEach(() => {
    folder = tempFolder('compare-watch');
    stops = [];
  });

  afterEach(() => {
    for (const stop of stops) {
      stop();
    }
    removeFolder(folder);
  });

  test('tells of a file compared written or replaced, but not of other files beside it, once the events of its writing before the watching have come, as macOS sends them late', async () => {
    const watched = path.join(folder, 'watched.txt');
    fs.writeFileSync(watched, 'one');
    let changes = 0;
    stops.push(watchFiles([watched], () => changes++, noFailure, 10));
    await new Promise((resolve) => setTimeout(resolve, 200));
    changes = 0;

    fs.writeFileSync(path.join(folder, 'other.txt'), 'other');
    await new Promise((resolve) => setTimeout(resolve, 100));
    assert.strictEqual(changes, 0);

    fs.writeFileSync(path.join(folder, 'replacement.txt'), 'two');
    fs.renameSync(path.join(folder, 'replacement.txt'), watched);
    await waitFor(() => changes > 0, 'the replacement');
  });

  test('tells of a folder it could not watch', () => {
    const failures: unknown[] = [];
    stops.push(
      watchFiles(
        [path.join(folder, 'missing', 'file.txt')],
        () => undefined,
        (error) => failures.push(error),
      ),
    );
    assert.strictEqual(failures.length, 1);
  });

  test('tells nothing once stopped', async () => {
    const watched = path.join(folder, 'watched.txt');
    fs.writeFileSync(watched, 'one');
    let changes = 0;
    watchFiles([watched], () => changes++, noFailure, 10)();

    fs.writeFileSync(watched, 'two');
    await new Promise((resolve) => setTimeout(resolve, 100));
    assert.strictEqual(changes, 0);
  });

  test('matches watched filenames and groups folders case-insensitively when configured, and stays case-sensitive otherwise', async () => {
    const started: {
      readonly folder: string;
      readonly listener: (event: string, name: string | null) => void;
    }[] = [];
    const fakeWatch: StartWatching = (watchedFolder, listener) => {
      started.push({ folder: watchedFolder, listener });
      const emitter = Object.assign(new EventEmitter(), {
        close: () => undefined,
        ref: () => emitter,
        unref: () => emitter,
      });
      return emitter satisfies FSWatcher;
    };

    let insensitiveChanges = 0;
    stops.push(
      watchFiles(
        [
          path.join(folder, 'Sub', 'One.txt'),
          path.join(folder, 'sub', 'Two.TXT'),
        ],
        () => {
          insensitiveChanges += 1;
        },
        noFailure,
        5,
        { caseInsensitive: true, start: fakeWatch },
      ),
    );
    assert.strictEqual(started.length, 1);
    started[0]?.listener('change', 'one.txt');
    await waitFor(() => insensitiveChanges === 1, 'case-insensitive match');
    started[0]?.listener('change', 'TWO.txt');
    await waitFor(
      () => insensitiveChanges === 2,
      'second case-insensitive match',
    );

    started.length = 0;
    let sensitiveChanges = 0;
    stops.push(
      watchFiles(
        [path.join(folder, 'Sub', 'One.txt')],
        () => {
          sensitiveChanges += 1;
        },
        noFailure,
        5,
        { caseInsensitive: false, start: fakeWatch },
      ),
    );
    started[0]?.listener('change', 'one.txt');
    await new Promise((resolve) => setTimeout(resolve, 30));
    assert.strictEqual(sensitiveChanges, 0);
    started[0]?.listener('change', 'One.txt');
    await waitFor(() => sensitiveChanges === 1, 'exact-case match');

    let unicodeChanges = 0;
    stops.push(
      watchFiles(
        [path.join(folder, 'Sub', 'caf\u00e9.txt')],
        () => {
          unicodeChanges += 1;
        },
        noFailure,
        5,
        { caseInsensitive: true, start: fakeWatch },
      ),
    );
    started.at(-1)?.listener('change', 'cafe\u0301.txt');
    await waitFor(() => unicodeChanges === 1, 'NFD matches NFC filename');
  });
});
