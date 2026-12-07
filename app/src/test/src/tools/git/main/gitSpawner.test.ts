import * as assert from 'node:assert';
import { EventEmitter } from 'node:events';
import * as path from 'node:path';
import { suite, test } from 'vitest';
import {
  serveGitSpawns,
  type FromSpawner,
  type ToSpawner,
} from '../../../../../tools/git/main/gitSpawner';
import { GitChild } from '../../../../../tools/git/main/spawnedGit';
import { waitFor } from '../../../../helpers/fixtures';

suite('Git spawner lifecycle and orphan cleanup', () => {
  test('always posts stopped even when stopping a child throws and removes failed spawns on error', async () => {
    const emitter = new EventEmitter();
    const sent: FromSpawner[] = [];
    let stopCalls = 0;
    serveGitSpawns(
      {
        postMessage: (message) => sent.push(message),
        on: (event, listener) => emitter.on(event, listener),
      },
      () => undefined,
      () => {
        stopCalls += 1;
        return Promise.reject(new Error('stop failed'));
      },
    );
    const spawnMessage: ToSpawner = {
      type: 'spawn',
      id: 1,
      command: process.execPath,
      args: ['-e', 'setTimeout(() => {}, 5000)'],
      cwd: process.cwd(),
      env: process.env,
      detached: false,
    };
    emitter.emit('message', spawnMessage);
    await waitFor(
      () =>
        sent.some((message) => message.type === 'spawned' && message.id === 1),
      'child to spawn',
    );
    const spawned = sent.find(
      (message): message is Extract<FromSpawner, { type: 'spawned' }> =>
        message.type === 'spawned' && message.id === 1,
    );
    try {
      const stopMessage: ToSpawner = { type: 'stop', id: 1 };
      emitter.emit('message', stopMessage);
      await waitFor(
        () =>
          sent.some(
            (message) => message.type === 'stopped' && message.id === 1,
          ),
        'stopped message after throw',
      );
      assert.strictEqual(stopCalls, 1);
    } finally {
      if (spawned !== undefined && spawned.pid !== undefined) {
        try {
          process.kill(spawned.pid);
        } catch {}
      }
    }

    const missingSpawn: ToSpawner = {
      type: 'spawn',
      id: 2,
      command: path.join(process.cwd(), 'definitely-missing-git-binary'),
      args: [],
      cwd: process.cwd(),
      env: process.env,
      detached: false,
    };
    emitter.emit('message', missingSpawn);
    await waitFor(
      () =>
        sent.some((message) => message.type === 'error' && message.id === 2),
      'missing spawn error',
    );
    emitter.emit('message', { type: 'stop', id: 2 });
    await waitFor(
      () =>
        sent.some((message) => message.type === 'stopped' && message.id === 2),
      'stopped for cleaned failed spawn',
    );
    assert.strictEqual(stopCalls, 1);
  });

  test('marks lost children closed, notifies orphan cleanup, settles stop before error, and handles missing error listeners', async () => {
    const sent: ToSpawner[] = [];
    const orphaned: number[] = [];
    const child = new GitChild(
      1,
      (message) => sent.push(message),
      (pid) => orphaned.push(pid),
    );
    child.receive({ type: 'spawned', id: 1, pid: 99_999 });
    const stopping = child.stop();
    child.on('error', () => {
      throw new Error('listener boom');
    });

    assert.throws(() => child.lost(), /listener boom/);
    await stopping;
    assert.strictEqual(child.finished, true);
    assert.deepStrictEqual(orphaned, [99_999]);

    const closedOrphans: number[] = [];
    const alreadyClosed = new GitChild(
      2,
      () => undefined,
      (pid) => closedOrphans.push(pid),
    );
    alreadyClosed.receive({ type: 'spawned', id: 2, pid: 99_997 });
    alreadyClosed.receive({ type: 'close', id: 2, code: 0, signal: null });
    alreadyClosed.lost();
    assert.deepStrictEqual(closedOrphans, []);

    const unlistened = new GitChild(3, () => undefined);
    unlistened.receive({ type: 'spawned', id: 3, pid: 99_998 });
    assert.doesNotThrow(() => unlistened.lost());
    await unlistened.stop();
    assert.strictEqual(unlistened.finished, true);
  });

  test('does not destroy paused stdout after exit until resumed or closed and quiet', async () => {
    for (const finish of ['resumeOutput', 'closeOutput'] as const) {
      const id = finish === 'resumeOutput' ? 10 : 11;
      const emitter = new EventEmitter();
      const sent: FromSpawner[] = [];
      let output = '';
      let grandchildPid: number | undefined;
      serveGitSpawns(
        {
          postMessage: (message) => {
            sent.push(message);
            if (message.type === 'output' && message.id === id) {
              output += Buffer.from(message.data).toString('utf8');
              const match = /^(\d+)\n/.exec(output);
              if (match !== null) {
                grandchildPid = Number(match[1]);
              }
            }
            if (message.type === 'exit' && message.id === id) {
              emitter.emit('message', {
                type: 'pauseOutput',
                id,
                stream: 'stdout',
              } satisfies ToSpawner);
            }
          },
          on: (event, listener) => emitter.on(event, listener),
        },
        () => undefined,
      );
      emitter.emit('message', {
        type: 'spawn',
        id,
        command: process.execPath,
        args: [
          '-e',
          `const { spawn } = require('node:child_process');
           const hold = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 5000)'], { stdio: ['ignore', process.stdout, process.stderr], detached: true });
           hold.unref();
           process.stdout.write(String(hold.pid) + '\\n');
           process.stdin.resume();
           process.stdin.on('end', () => process.exit(0));`,
        ],
        cwd: process.cwd(),
        env: process.env,
        detached: false,
      } satisfies ToSpawner);
      try {
        await waitFor(
          () => grandchildPid !== undefined && grandchildPid > 0,
          'child to print grandchild pid',
        );
        emitter.emit('message', {
          type: 'input',
          id,
          data: undefined,
          end: true,
        } satisfies ToSpawner);
        await waitFor(
          () =>
            sent.some(
              (message) => message.type === 'exit' && message.id === id,
            ),
          'child to exit while grandchild holds stdout',
        );
        await new Promise((resolve) => setTimeout(resolve, 260));
        assert.strictEqual(
          sent.some((message) => message.type === 'close' && message.id === id),
          false,
        );
        emitter.emit('message', {
          type: finish,
          id,
          stream: 'stdout',
        } satisfies ToSpawner);
        await waitFor(
          () =>
            sent.some(
              (message) => message.type === 'close' && message.id === id,
            ),
          `spawner to close held streams after ${finish}`,
        );
      } finally {
        emitter.emit('message', { type: 'stop', id } satisfies ToSpawner);
        if (
          grandchildPid !== undefined &&
          Number.isInteger(grandchildPid) &&
          grandchildPid > 0
        ) {
          try {
            process.kill(grandchildPid);
          } catch {}
        }
      }
    }
  });
});
