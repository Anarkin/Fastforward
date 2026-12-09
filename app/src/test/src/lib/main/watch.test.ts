import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterEach, beforeEach, suite, test } from 'vitest';
import { folderStamp, watchFolder } from '../../../../lib/main/watch';
import { waitFor } from '../../../helpers/fixtures';
import { removeFolder, tempFolder } from '../../../helpers/tempFolders';

const deaf = (elsewhere: string) => (): fs.FSWatcher =>
  fs.watch(elsewhere, { persistent: false }, () => {});

const watching =
  (counted: { started: number }) =>
  (
    watched: string,
    listener: (event: string, name: string | null) => void,
  ): fs.FSWatcher => {
    counted.started++;
    return fs.watch(watched, { persistent: false }, listener);
  };

suite('Watching a folder of the commander', () => {
  let folder: string;
  let stops: (() => void)[];

  beforeEach(() => {
    folder = tempFolder('commander-watch');
    stops = [];
  });

  afterEach(() => {
    for (const stop of stops) {
      stop();
    }
    removeFolder(folder);
  });

  test('tells of files made in the folder, a burst of changes in far fewer calls than changes', async () => {
    let changes = 0;
    stops.push(watchFolder(folder, () => changes++, undefined, { delay: 200 }));
    await waitFor(() => {
      fs.writeFileSync(path.join(folder, 'ready.txt'), String(Date.now()));
      return changes > 0;
    }, 'the watching to start');
    await new Promise((resolve) => setTimeout(resolve, 300));
    const before = changes;

    for (let index = 0; index < 20; index++) {
      fs.writeFileSync(path.join(folder, `file${index}.txt`), 'x');
    }
    await waitFor(() => changes > before, 'a change');
    await new Promise((resolve) => setTimeout(resolve, 300));

    assert.ok(changes - before < 5, String(changes - before));
  });

  test('tells of the folder removed itself, once the watching has started, which macOS does a moment after it is asked', async () => {
    const watched = path.join(folder, 'watched');
    fs.mkdirSync(watched);
    let changes = 0;
    stops.push(watchFolder(watched, () => changes++, undefined, { delay: 10 }));
    await waitFor(() => {
      fs.writeFileSync(path.join(watched, 'ready.txt'), String(Date.now()));
      return changes > 0;
    }, 'the watching to start');
    const before = changes;

    fs.rmSync(watched, { recursive: true });

    await waitFor(() => changes > before, 'the removal');
  });

  suite(
    'before the watching has started, as on macOS a moment after it is asked',
    () => {
      test('tells of the folder removed', async () => {
        const watched = path.join(folder, 'watched');
        const elsewhere = path.join(folder, 'elsewhere');
        fs.mkdirSync(watched);
        fs.mkdirSync(elsewhere);
        const listed = fs.statSync(watched, { bigint: true });
        let looked = false;
        let changes = 0;
        stops.push(
          watchFolder(watched, () => changes++, undefined, {
            delay: 10,
            settle: 20,
            start: deaf(elsewhere),
            stat: (asked) => {
              if (looked) {
                return fs.promises.stat(asked, { bigint: true });
              }
              looked = true;
              return Promise.resolve(listed);
            },
          }),
        );

        fs.rmSync(watched, { recursive: true });

        await waitFor(() => changes > 0, 'the removal');
      });

      test('tells of a file added', async () => {
        const elsewhere = path.join(folder, 'elsewhere');
        fs.mkdirSync(elsewhere);
        let changes = 0;
        stops.push(
          watchFolder(folder, () => changes++, undefined, {
            delay: 10,
            settle: 20,
            start: deaf(elsewhere),
          }),
        );

        await new Promise((resolve) => setTimeout(resolve, 5));
        fs.writeFileSync(path.join(folder, 'added.txt'), 'x');

        await waitFor(() => changes > 0, 'the file added');
      });

      test('tells of a file added once the folder was listed, before it was asked to be watched, as a side shown again missed a file made while it was listed', async () => {
        const minuteAgo = new Date(Date.now() - 60_000);
        fs.utimesSync(folder, minuteAgo, minuteAgo);
        const listed = await folderStamp(folder);
        fs.writeFileSync(path.join(folder, 'added.txt'), 'x');
        let changes = 0;
        stops.push(
          watchFolder(folder, () => changes++, listed, {
            delay: 10,
            settle: 20,
          }),
        );

        await waitFor(() => changes > 0, 'the file added');
      });

      test('tells nothing when nothing changed, nor once stopped', async () => {
        const elsewhere = path.join(folder, 'elsewhere');
        const stopped = path.join(folder, 'stopped');
        fs.mkdirSync(elsewhere);
        fs.mkdirSync(stopped);
        let changes = 0;
        stops.push(
          watchFolder(folder, () => changes++, undefined, {
            delay: 10,
            settle: 20,
            start: deaf(elsewhere),
          }),
        );
        watchFolder(stopped, () => changes++, undefined, {
          delay: 10,
          settle: 20,
        })();
        fs.writeFileSync(path.join(stopped, 'late.txt'), 'x');

        await new Promise((resolve) => setTimeout(resolve, 100));

        assert.strictEqual(changes, 0);
      });
    },
  );

  suite(
    'a folder that does not answer, as a share cut off from the network',
    () => {
      test('is watched only once it answers, holding nothing up meanwhile', async () => {
        const counted = { started: 0 };
        const answers: ((stats: fs.BigIntStats) => void)[] = [];
        let changes = 0;
        stops.push(
          watchFolder(folder, () => changes++, undefined, {
            delay: 10,
            stat: () => new Promise((resolve) => answers.push(resolve)),
            start: watching(counted),
          }),
        );

        assert.strictEqual(counted.started, 0);
        answers[0]?.(fs.statSync(folder, { bigint: true }));
        await waitFor(() => counted.started > 0, 'the watching to start');
        fs.writeFileSync(path.join(folder, 'added.txt'), 'x');

        await waitFor(() => changes > 0, 'the file added');
      });

      test('is not watched once stopped before it answers, nor when it fails to', async () => {
        const counted = { started: 0 };
        const answers: ((stats: fs.BigIntStats) => void)[] = [];
        watchFolder(folder, () => {}, undefined, {
          delay: 10,
          stat: () => new Promise((resolve) => answers.push(resolve)),
          start: watching(counted),
        })();
        stops.push(
          watchFolder(folder, () => {}, undefined, {
            delay: 10,
            stat: () => Promise.reject(new Error('ETIMEDOUT')),
            start: watching(counted),
          }),
        );

        answers[0]?.(fs.statSync(folder, { bigint: true }));
        await new Promise((resolve) => setTimeout(resolve, 50));

        assert.strictEqual(counted.started, 0);
      });
    },
  );

  test('watches the folder again once its watching fails, as a network share gone for a moment stopped telling of its changes for good', async () => {
    const own: fs.FSWatcher[] = [];
    const start = (
      watched: string,
      listener: (event: string, name: string | null) => void,
    ): fs.FSWatcher => {
      const watcher = fs.watch(watched, { persistent: false }, listener);
      if (watched === folder) {
        own.push(watcher);
      }
      return watcher;
    };
    let changes = 0;
    stops.push(
      watchFolder(folder, () => changes++, undefined, {
        delay: 10,
        settle: 10,
        start,
      }),
    );
    await waitFor(() => own.length === 1, 'the watching to start');
    const [failed] = own;
    failed?.close();
    failed?.emit('error', new Error('EPERM: operation not permitted, watch'));
    await waitFor(() => own.length === 2, 'the watching to start again');
    changes = 0;
    await waitFor(() => {
      fs.writeFileSync(path.join(folder, 'later.txt'), String(Math.random()));
      return changes > 0;
    }, 'a change after');
  });

  test('goes on trying to watch the folder while it does not answer, and tells of what changed meanwhile, as a share gone for longer than a moment was never watched again', async () => {
    const own: fs.FSWatcher[] = [];
    const start = (
      watched: string,
      listener: (event: string, name: string | null) => void,
    ): fs.FSWatcher => {
      const watcher = fs.watch(watched, { persistent: false }, listener);
      if (watched === folder) {
        own.push(watcher);
      }
      return watcher;
    };
    let answering = true;
    let unanswered = 0;
    const stat = (asked: string): Promise<fs.BigIntStats> => {
      if (answering) {
        return fs.promises.stat(asked, { bigint: true });
      }
      unanswered++;
      return Promise.reject(new Error('ETIMEDOUT'));
    };
    let changes = 0;
    stops.push(
      watchFolder(folder, () => changes++, undefined, {
        delay: 10,
        settle: 10,
        start,
        stat,
      }),
    );
    await waitFor(() => own.length === 1, 'the watching to start');
    answering = false;
    const [failed] = own;
    failed?.close();
    failed?.emit('error', new Error('EPERM: operation not permitted, watch'));
    await waitFor(() => unanswered >= 2, 'two looks unanswered');
    fs.writeFileSync(path.join(folder, 'meanwhile.txt'), 'x');
    await new Promise((resolve) => setTimeout(resolve, 30));
    changes = 0;

    answering = true;

    await waitFor(() => own.length === 2, 'the watching to start again');
    await waitFor(() => changes > 0, 'the change made meanwhile');
  });

  test('tries again to watch a folder the system would not watch', async () => {
    let refusals = 0;
    const counted = { started: 0 };
    const start = (
      watched: string,
      listener: (event: string, name: string | null) => void,
    ): fs.FSWatcher => {
      if (watched === folder && refusals < 2) {
        refusals++;
        throw new Error('EMFILE: too many open files, watch');
      }
      return watching(counted)(watched, listener);
    };
    let changes = 0;
    stops.push(
      watchFolder(folder, () => changes++, undefined, {
        delay: 10,
        settle: 10,
        start,
      }),
    );

    await waitFor(() => refusals === 2 && counted.started > 0, 'a watch');
    await waitFor(() => {
      fs.writeFileSync(path.join(folder, 'later.txt'), String(Math.random()));
      return changes > 0;
    }, 'a change after');
  });

  test('watches anew a folder made in place of the one it watched, and stops watching one removed rather than hearing of it without end, as Windows tells of a removed folder again and again', async () => {
    const watched = path.join(folder, 'watched');
    fs.mkdirSync(watched);
    const counted = { started: 0 };
    let changes = 0;
    stops.push(
      watchFolder(watched, () => changes++, undefined, {
        delay: 10,
        settle: 20,
        start: watching(counted),
      }),
    );
    await waitFor(() => {
      fs.writeFileSync(path.join(watched, 'ready.txt'), String(Date.now()));
      return changes > 0;
    }, 'the watching to start');
    const startedBefore = counted.started;

    fs.rmSync(watched, { recursive: true });
    fs.mkdirSync(watched);
    await waitFor(
      () => counted.started > startedBefore,
      'the folder made anew to be watched',
    );
    const beforeAdded = changes;
    await waitFor(() => {
      fs.writeFileSync(path.join(watched, 'added.txt'), String(Date.now()));
      return changes > beforeAdded;
    }, 'a file added to the folder made anew');

    fs.rmSync(watched, { recursive: true });
    await new Promise((resolve) => setTimeout(resolve, 200));
    const afterRemoval = changes;
    await new Promise((resolve) => setTimeout(resolve, 500));

    assert.ok(changes - afterRemoval < 3, String(changes - afterRemoval));
  });

  test('watches anew a folder whose 64-bit inode changes by one above 2^53, where float64 loses precision', async () => {
    const withIno = (ino: bigint): fs.BigIntStats => {
      const current = fs.statSync(folder, { bigint: true });
      current.ino = ino;
      current.birthtimeNs = 1_000n;
      return current;
    };
    let current = withIno(17_451_448_559_236_875n);
    const counted = { started: 0 };
    let changes = 0;
    stops.push(
      watchFolder(folder, () => changes++, undefined, {
        delay: 10,
        settle: 20,
        start: watching(counted),
        stat: () => Promise.resolve(current),
      }),
    );
    await waitFor(() => {
      fs.writeFileSync(path.join(folder, 'ready.txt'), String(Date.now()));
      return changes > 0;
    }, 'the watching to start');
    const startedBefore = counted.started;
    current = withIno(17_451_448_559_236_876n);
    await waitFor(() => {
      fs.writeFileSync(path.join(folder, 'trigger.txt'), String(Date.now()));
      return counted.started > startedBefore;
    }, 'the folder with the next 64-bit inode to be watched anew');
  });

  test('tells nothing once stopped, nor for a folder it could not watch', async () => {
    let changes = 0;
    watchFolder(folder, () => changes++, undefined, { delay: 10 })();
    stops.push(
      watchFolder(path.join(folder, 'missing'), () => changes++, undefined, {
        delay: 10,
      }),
    );

    fs.writeFileSync(path.join(folder, 'late.txt'), 'x');
    await new Promise((resolve) => setTimeout(resolve, 100));

    assert.strictEqual(changes, 0);
  });

  test('ignores stale errors from closed watchers and does not open a watcher if in-flight begin settles after stop', async () => {
    const answers: ((stats: fs.BigIntStats) => void)[] = [];
    const opened: { readonly closed: () => boolean }[] = [];
    const watchers: fs.FSWatcher[] = [];
    const start = (
      watched: string,
      listener: (event: string, name: string | null) => void,
    ): fs.FSWatcher => {
      let isClosed = false;
      const real = fs.watch(watched, { persistent: false }, listener);
      const origClose = real.close.bind(real);
      Reflect.set(real, 'close', () => {
        isClosed = true;
        origClose();
      });
      if (watched === folder) {
        opened.push({ closed: () => isClosed });
        watchers.push(real);
      }
      return real;
    };
    const stop = watchFolder(folder, () => {}, undefined, {
      delay: 10,
      settle: 25,
      start,
      stat: () => new Promise((resolve) => answers.push(resolve)),
    });
    stops.push(stop);
    const stats = fs.statSync(folder, { bigint: true });
    answers.shift()?.(stats);
    await new Promise((resolve) => setImmediate(resolve));
    assert.strictEqual(watchers.length, 1);
    assert.strictEqual(answers.length, 0);
    watchers[0]?.emit('error', new Error('EPERM'));
    await waitFor(() => answers.length === 1, 'retry stat queued');
    const retryStat = answers.shift();
    watchers[0]?.emit('error', new Error('EPERM'));
    await new Promise((resolve) => setTimeout(resolve, 60));
    assert.strictEqual(answers.length, 0);
    retryStat?.(stats);
    await new Promise((resolve) => setImmediate(resolve));
    assert.strictEqual(watchers.length, 2);
    watchers[0]?.emit('error', new Error('EPERM'));
    await new Promise((resolve) => setTimeout(resolve, 60));
    assert.strictEqual(opened[1]?.closed(), false);

    answers.length = 0;
    watchers[1]?.emit('error', new Error('EPERM'));
    await waitFor(() => answers.length === 1, 'second retry stat queued');
    const afterStopStat = answers.shift();
    stop();
    afterStopStat?.(stats);
    await new Promise((resolve) => setTimeout(resolve, 60));
    assert.strictEqual(watchers.length, 2);
    assert.strictEqual(
      opened.every((entry) => entry.closed()),
      true,
    );
  });

  test('normalizes parent watcher filenames per platform for NFD/case matching and handles null filenames', async () => {
    let scenario = 0;
    const runScenario = async (
      folderName: string,
      platform: NodeJS.Platform,
      cases: readonly {
        readonly name: string | null;
        readonly expected: boolean;
      }[],
      checkSuperseded = false,
    ): Promise<void> => {
      const sub = path.join(folder, `norm-${scenario++}`);
      const watched = path.join(sub, folderName);
      fs.mkdirSync(watched, { recursive: true });
      const parent = path.dirname(watched);
      const parentListeners: ((event: string, name: string | null) => void)[] =
        [];
      const ownWatchers: fs.FSWatcher[] = [];
      const start = (
        target: string,
        listener: (event: string, name: string | null) => void,
      ): fs.FSWatcher => {
        const real = fs.watch(sub, { persistent: false }, () => {});
        if (target === parent) {
          parentListeners.push(listener);
        } else if (target === watched) {
          ownWatchers.push(real);
        }
        return real;
      };
      let changes = 0;
      const stop = watchFolder(watched, () => changes++, undefined, {
        delay: 10,
        settle: 20,
        start,
        platform,
      });
      stops.push(stop);
      await waitFor(
        () => parentListeners.length === 1,
        `parent watcher on ${platform}`,
      );
      for (const entry of cases) {
        const before = changes;
        parentListeners[0]?.('rename', entry.name);
        if (entry.expected) {
          await waitFor(
            () => changes === before + 1,
            `parent event ${String(entry.name)} on ${platform}`,
          );
        } else {
          await new Promise((resolve) => setTimeout(resolve, 40));
          assert.strictEqual(changes, before);
        }
      }
      if (checkSuperseded) {
        const oldParent = parentListeners[0];
        ownWatchers[0]?.emit('error', new Error('EPERM'));
        await waitFor(
          () => parentListeners.length === 2,
          'superseded parent watcher replaced',
        );
        await new Promise((resolve) => setTimeout(resolve, 40));
        const afterRestart = changes;
        oldParent?.('rename', null);
        await new Promise((resolve) => setTimeout(resolve, 40));
        assert.strictEqual(changes, afterRestart);
      }
      stop();
    };

    await runScenario(
      'Cafe\u0301',
      'darwin',
      [
        { name: 'other', expected: false },
        { name: 'caf\u00e9', expected: true },
        { name: 'CAF\u00c9', expected: true },
        { name: 'cafe\u0301', expected: true },
        { name: null, expected: true },
      ],
      true,
    );
    await runScenario('J\u030c', 'darwin', [
      { name: '\u01f0', expected: true },
      { name: 'j\u030c', expected: true },
    ]);
    await runScenario('Cafe\u0301', 'win32', [
      { name: 'other', expected: false },
      { name: 'caf\u00e9', expected: true },
      { name: 'CAF\u00c9', expected: true },
      { name: null, expected: true },
    ]);
    await runScenario('J\u030c', 'win32', [
      { name: '\u01f0', expected: true },
      { name: 'j\u030c', expected: true },
    ]);
    await runScenario('Cafe\u0301', 'linux', [
      { name: 'other', expected: false },
      { name: 'caf\u00e9', expected: false },
      { name: 'cafe\u0301', expected: false },
      { name: 'Cafe\u0301', expected: true },
      { name: null, expected: true },
    ]);
  });
});
