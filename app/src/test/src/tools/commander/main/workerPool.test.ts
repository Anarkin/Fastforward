import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterEach, beforeEach, suite, test } from 'vitest';
import { workerPool } from '../../../../../tools/commander/main/workerPool';
import { waitFor } from '../../../../helpers/fixtures';
import { removeFolder, tempFolder } from '../../../../helpers/tempFolders';

const startedAt = 0;
const releaseAt = 1;
const cleanedAt = 2;
const repliedAt = 3;

suite('Worker pool cancellation and shutdown', () => {
  let folder = '';

  beforeEach(() => {
    folder = tempFolder('worker-pool');
    fs.writeFileSync(
      path.join(folder, 'echoWorker.js'),
      `
const { parentPort, workerData } = require('node:worker_threads');
const state = workerData && workerData.state ? new Int32Array(workerData.state) : undefined;
if (state) {
  Atomics.add(state, 0, 1);
}
parentPort.on('message', (ask) => {
  const latch = ask.latch ? new Int32Array(ask.latch) : undefined;
  try {
    if (latch) {
      Atomics.store(latch, ${startedAt}, 1);
      while (Atomics.load(latch, ${releaseAt}) === 0) {
        Atomics.wait(latch, ${releaseAt}, 0, 50);
      }
    }
  } finally {
    if (latch) {
      Atomics.store(latch, ${cleanedAt}, 1);
    }
  }
  parentPort.postMessage({ id: ask.id });
  if (latch) {
    Atomics.store(latch, ${repliedAt}, 1);
  }
});
`,
    );
  });

  afterEach(() => {
    removeFolder(folder);
  });

  test('reports aborted on stop and closed on close for running tasks instead of lost', async () => {
    const pool = workerPool<
      { id: number; latch: SharedArrayBuffer },
      { id: number }
    >(folder, 'echoWorker.js');
    assert.ok(pool !== undefined);
    try {
      const reasons: string[] = [];
      const latch1 = new SharedArrayBuffer(16);
      const view1 = new Int32Array(latch1);
      const task1 = {
        asked: { id: 1, latch: latch1 },
        signal: new AbortController().signal,
        answered: () => reasons.push('answered1'),
        unanswered: (why: string) => reasons.push(why),
      };
      pool.run(task1);
      await waitFor(
        () => Atomics.load(view1, startedAt) === 1,
        'first worker to start task',
      );
      pool.stop(task1);
      await new Promise((resolve) => setTimeout(resolve, 60));
      assert.deepStrictEqual(reasons, ['aborted']);

      const latch2 = new SharedArrayBuffer(16);
      const view2 = new Int32Array(latch2);
      const task2 = {
        asked: { id: 2, latch: latch2 },
        signal: new AbortController().signal,
        answered: () => reasons.push('answered2'),
        unanswered: (why: string) => reasons.push(why),
      };
      pool.run(task2);
      await waitFor(
        () => Atomics.load(view2, startedAt) === 1,
        'second worker to start task',
      );
      pool.close();
      await new Promise((resolve) => setTimeout(resolve, 60));
      assert.deepStrictEqual(reasons, ['aborted', 'closed']);
    } finally {
      pool.close();
    }
  });

  test('drains cooperative workers on stop without terminating them, discarding the stale reply and reusing the same worker', async () => {
    const state = new SharedArrayBuffer(4);
    const starts = new Int32Array(state);
    const pool = workerPool<
      { id: number; latch?: SharedArrayBuffer },
      { id: number }
    >(folder, 'echoWorker.js', { state }, { cooperative: true });
    assert.ok(pool !== undefined);
    try {
      const events: string[] = [];
      const latch1 = new SharedArrayBuffer(16);
      const view1 = new Int32Array(latch1);
      const task1 = {
        asked: { id: 1, latch: latch1 },
        signal: new AbortController().signal,
        answered: (answer: { id: number }) =>
          events.push(`answered:${answer.id}`),
        unanswered: (why: string) => events.push(`unanswered1:${why}`),
      };
      pool.run(task1);
      await waitFor(
        () => Atomics.load(view1, startedAt) === 1,
        'cooperative worker to start task',
      );
      pool.stop(task1);
      assert.deepStrictEqual(events, ['unanswered1:aborted']);

      Atomics.store(view1, releaseAt, 1);
      Atomics.notify(view1, releaseAt);
      await waitFor(
        () => Atomics.load(view1, repliedAt) === 1,
        'cooperative worker to finish cleanup and reply',
      );
      await new Promise((resolve) => setTimeout(resolve, 20));
      assert.strictEqual(Atomics.load(view1, cleanedAt), 1);

      const answer2 = await new Promise<{ id: number }>((resolve, reject) => {
        pool.run({
          asked: { id: 2 },
          signal: new AbortController().signal,
          answered: resolve,
          unanswered: (why) => reject(new Error(why)),
        });
      });
      assert.deepStrictEqual(answer2, { id: 2 });
      assert.deepStrictEqual(events, ['unanswered1:aborted']);
      assert.strictEqual(Atomics.load(starts, 0), 1);
    } finally {
      pool.close();
    }
  });

  test('lets a busy cooperative worker finish cleanup on close before terminating it', async () => {
    const pool = workerPool<
      { id: number; latch: SharedArrayBuffer },
      { id: number }
    >(folder, 'echoWorker.js', undefined, { cooperative: true });
    assert.ok(pool !== undefined);
    const reasons: string[] = [];
    const latch = new SharedArrayBuffer(16);
    const view = new Int32Array(latch);
    pool.run({
      asked: { id: 1, latch },
      signal: new AbortController().signal,
      answered: () => reasons.push('answered'),
      unanswered: (why) => reasons.push(why),
    });
    await waitFor(
      () => Atomics.load(view, startedAt) === 1,
      'cooperative worker to start before close',
    );
    pool.close();
    assert.deepStrictEqual(reasons, ['closed']);
    Atomics.store(view, releaseAt, 1);
    Atomics.notify(view, releaseAt);
    await waitFor(
      () => Atomics.load(view, cleanedAt) === 1,
      'cooperative worker to run finally cleanup on close',
    );
  });

  test('cancels thousands of queued tasks cleanly on abort and keeps running subsequent tasks', async () => {
    const pool = workerPool<
      { id: number; latch?: SharedArrayBuffer },
      { id: number }
    >(folder, 'echoWorker.js');
    assert.ok(pool !== undefined);
    try {
      const blockers: Int32Array[] = [];
      for (let index = 0; index < 4; index++) {
        const latch = new SharedArrayBuffer(16);
        const view = new Int32Array(latch);
        blockers.push(view);
        pool.run({
          asked: { id: index, latch },
          signal: new AbortController().signal,
          answered: () => {},
          unanswered: () => {},
        });
      }
      await waitFor(
        () => blockers.every((view) => Atomics.load(view, startedAt) === 1),
        'all four workers to start blocking tasks',
      );

      const controller = new AbortController();
      const count = 4000;
      let aborted = 0;
      for (let index = 0; index < count; index++) {
        const task = {
          asked: { id: 100 + index },
          signal: controller.signal,
          answered: () => {},
          unanswered: (why: string) => {
            if (why === 'aborted') {
              aborted++;
            }
          },
        };
        controller.signal.addEventListener('abort', () => pool.stop(task), {
          once: true,
        });
        pool.run(task);
      }

      const afterAbort = new Promise<{ id: number }>((resolve, reject) => {
        pool.run({
          asked: { id: 99_999 },
          signal: new AbortController().signal,
          answered: resolve,
          unanswered: (why) => reject(new Error(why)),
        });
      });
      controller.abort();
      assert.strictEqual(aborted, count);

      for (const view of blockers) {
        Atomics.store(view, releaseAt, 1);
        Atomics.notify(view, releaseAt);
      }
      assert.deepStrictEqual(await afterAbort, { id: 99_999 });
    } finally {
      pool.close();
    }
  });

  test('terminates an unresponsive draining cooperative worker after timeout so later tasks still run', async () => {
    const pool = workerPool<
      { id: number; latch?: SharedArrayBuffer },
      { id: number }
    >(folder, 'echoWorker.js', undefined, { cooperative: true });
    assert.ok(pool !== undefined);
    try {
      const stuck: { id: number; latch: SharedArrayBuffer }[] = [];
      const tasks = [];
      for (let index = 0; index < 4; index++) {
        const latch = new SharedArrayBuffer(16);
        const asked = { id: index, latch };
        stuck.push(asked);
        const task = {
          asked,
          signal: new AbortController().signal,
          answered: () => {},
          unanswered: () => {},
        };
        tasks.push(task);
        pool.run(task);
      }
      await waitFor(
        () =>
          stuck.every(
            ({ latch }) => Atomics.load(new Int32Array(latch), startedAt) === 1,
          ),
        'all workers to block',
      );
      for (const task of tasks) {
        pool.stop(task);
      }
      const next = await new Promise<{ id: number }>((resolve, reject) => {
        pool.run({
          asked: { id: 42 },
          signal: new AbortController().signal,
          answered: resolve,
          unanswered: (why) => reject(new Error(why)),
        });
      });
      assert.deepStrictEqual(next, { id: 42 });
    } finally {
      pool.close();
    }
  });
});
