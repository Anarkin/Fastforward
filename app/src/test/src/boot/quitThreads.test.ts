import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { raiseThreadsOnQuit } from '../../../boot/quitThreads';
import { strings } from '../../../lib/shared/strings';

function quittingApp() {
  const listeners: (() => void)[] = [];
  return {
    on(_event: 'quit', listener: () => void) {
      listeners.push(listener);
    },
    quit() {
      for (const listener of listeners) {
        listener();
      }
    },
  };
}

suite('Threads raised to quit', () => {
  test('raises every thread of the app once it quits, as Chromium waits to quit for the work of its background threads, which macOS left without the processor or the disk for seconds on a busy machine', () => {
    const app = quittingApp();
    const raised: string[] = [];
    const said: string[] = [];
    raiseThreadsOnQuit(
      app,
      () => ({
        list: () => ['main', 'background'],
        raise: (thread) => {
          raised.push(String(thread));
          return 'raised';
        },
      }),
      (line) => said.push(line),
    );
    assert.deepStrictEqual(raised, []);
    app.quit();
    assert.deepStrictEqual(raised, ['main', 'background']);
    assert.deepStrictEqual(said, [strings.log.threadsRaised(2, 2, 0)]);
  });

  test('counts apart a thread that has no pthread to raise, as a Mac of CI listed a thread waiting with no pthread in one quit of six, which nothing can raise and which runs nothing of the app while it waits, from one that refused', () => {
    const app = quittingApp();
    const said: string[] = [];
    raiseThreadsOnQuit(
      app,
      () => ({
        list: () => ['main', 'waiting', 'refusing'],
        raise: (thread) =>
          thread === 'main'
            ? 'raised'
            : thread === 'waiting'
              ? 'no pthread'
              : 'refused',
      }),
      (line) => said.push(line),
    );
    app.quit();
    assert.deepStrictEqual(said, [strings.log.threadsRaised(1, 3, 1)]);
  });

  test('says why it raised none when the threads could not be read, and lets the app quit', () => {
    const app = quittingApp();
    const said: string[] = [];
    raiseThreadsOnQuit(
      app,
      () => {
        throw new Error('task_threads failed');
      },
      (line) => said.push(line),
    );
    app.quit();
    assert.deepStrictEqual(said, [
      strings.log.raisingThreadsFailed('task_threads failed'),
    ]);
  });
});
