import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterEach, beforeEach, suite, test } from 'vitest';
import type { WatchFolder } from '../../../../../lib/main/watch';
import { watchFiles } from '../../../../../tools/diff/main/compareWatch';
import { waitFor } from '../../../../helpers/fixtures';
import { removeFolder, tempFolder } from '../../../../helpers/tempFolders';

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

  test('tells of a file compared written or replaced, but not of each write of another file beside it, though macOS may tell an event of it late along with one of those', async () => {
    const watched = path.join(folder, 'watched.txt');
    fs.writeFileSync(watched, 'one');
    let changes = 0;
    stops.push(watchFiles([watched], () => changes++, 10));
    await new Promise((resolve) => setTimeout(resolve, 600));
    changes = 0;

    const writes = 6;
    for (let write = 0; write < writes; write++) {
      fs.writeFileSync(path.join(folder, 'other.txt'), `other ${write}`);
      await new Promise((resolve) => setTimeout(resolve, 150));
    }
    assert.ok(changes <= writes / 3, `${changes} changes`);

    changes = 0;
    fs.writeFileSync(path.join(folder, 'replacement.txt'), 'two');
    fs.renameSync(path.join(folder, 'replacement.txt'), watched);
    await waitFor(() => changes > 0, 'the replacement');
  });

  test('goes on telling once the folder of a file was deleted or renamed and made again, as a clean build left the old diff standing', async () => {
    const built = path.join(folder, 'dist');
    const watched = path.join(built, 'bundle.js');
    const write = (text: string) => {
      fs.mkdirSync(built, { recursive: true });
      fs.writeFileSync(watched, text);
    };
    write('one');
    let changes = 0;
    stops.push(watchFiles([watched], () => changes++, 10));
    await new Promise((resolve) => setTimeout(resolve, 400));
    const told = async (what: string, change: () => void) => {
      changes = 0;
      change();
      await waitFor(() => changes > 0, what);
    };

    for (const [how, gone] of [
      ['deleted', () => fs.rmSync(built, { recursive: true, force: true })],
      ['renamed', () => fs.renameSync(built, path.join(folder, 'old-dist'))],
    ] as const) {
      gone();
      await new Promise((resolve) => setTimeout(resolve, 100));
      await told(`the folder ${how} and made again`, () => write(how));
      await new Promise((resolve) => setTimeout(resolve, 700));
      await told(`a write after the folder was ${how}`, () =>
        write(`${how} and written again`),
      );
    }
  }, 20_000);

  test('tells nothing once stopped', async () => {
    const watched = path.join(folder, 'watched.txt');
    fs.writeFileSync(watched, 'one');
    let changes = 0;
    watchFiles([watched], () => changes++, 10)();

    fs.writeFileSync(watched, 'two');
    await new Promise((resolve) => setTimeout(resolve, 100));
    assert.strictEqual(changes, 0);
  });

  test('tells once of two files changed together, and watches a file compared with itself once', async () => {
    const listeners = new Map<string, (() => void)[]>();
    const watch: WatchFolder = (file, onChange) => {
      listeners.set(file, [...(listeners.get(file) ?? []), onChange]);
      return () => listeners.delete(file);
    };
    let changes = 0;
    const stop = watchFiles(['a', 'b', 'a'], () => changes++, 5, watch);
    assert.deepStrictEqual(
      [...listeners].map(([file, all]) => [file, all.length]),
      [
        ['a', 1],
        ['b', 1],
        ['.', 1],
      ],
    );
    for (const [changed] of listeners.values()) {
      changed?.();
    }
    await waitFor(() => changes > 0, 'the change');
    await new Promise((resolve) => setTimeout(resolve, 30));
    assert.strictEqual(changes, 1);
    stop();
    assert.strictEqual(listeners.size, 0);
  });

  test('tells at once of a file deleted for a while and made again in a folder that stays, as it was told up to a minute late', async () => {
    const watched = path.join(folder, 'bundle.js');
    fs.writeFileSync(watched, 'one');
    let changes = 0;
    stops.push(watchFiles([watched], () => changes++, 10));
    await new Promise((resolve) => setTimeout(resolve, 400));
    fs.rmSync(watched);
    await new Promise((resolve) => setTimeout(resolve, 5000));
    changes = 0;
    fs.writeFileSync(watched, 'two');
    const made = performance.now();
    await waitFor(() => changes > 0, 'the file made again');
    const took = performance.now() - made;
    assert.ok(took < 1500, `${took} ms`);
  }, 20_000);
});
