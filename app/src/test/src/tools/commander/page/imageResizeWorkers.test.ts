import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import type {
  FromImageResizeWorker,
  ToImageResizeWorker,
} from '../../../../../tools/commander/page/imageResizeCore';
import {
  ImageResizeWorkers,
  type ImageWorkerLike,
} from '../../../../../tools/commander/page/imageResizeWorkers';

class FakeImageWorker implements ImageWorkerLike {
  readonly posted: ToImageResizeWorker[] = [];
  terminated = false;
  throwOnPost = false;
  private readonly messageListeners = new Set<
    (event: MessageEvent<FromImageResizeWorker>) => void
  >();
  private readonly errorListeners = new Set<
    (event: MessageEvent<FromImageResizeWorker>) => void
  >();
  private readonly messageErrorListeners = new Set<
    (event: MessageEvent<FromImageResizeWorker>) => void
  >();

  postMessage(message: ToImageResizeWorker): void {
    if (this.throwOnPost) {
      throw new Error('postMessage failed');
    }
    this.posted.push(message);
  }

  addEventListener(
    type: 'message' | 'error' | 'messageerror',
    listener: (event: MessageEvent<FromImageResizeWorker>) => void,
  ): void {
    this.setFor(type).add(listener);
  }

  removeEventListener(
    type: 'message' | 'error' | 'messageerror',
    listener: (event: MessageEvent<FromImageResizeWorker>) => void,
  ): void {
    this.setFor(type).delete(listener);
  }

  terminate(): void {
    this.terminated = true;
  }

  reply(data: FromImageResizeWorker): void {
    for (const listener of Array.from(this.messageListeners)) {
      listener(new MessageEvent('message', { data }));
    }
  }

  crash(kind: 'error' | 'messageerror' = 'error'): void {
    for (const listener of Array.from(this.setFor(kind))) {
      listener(new MessageEvent(kind));
    }
  }

  private setFor(type: 'message' | 'error' | 'messageerror') {
    return type === 'message'
      ? this.messageListeners
      : type === 'error'
        ? this.errorListeners
        : this.messageErrorListeners;
  }
}

const sampleJob = (token: string): Omit<ToImageResizeWorker, 'id'> => ({
  url: `/commander-change-image?tab=1&token=${token}`,
  expectedSourceWidth: 1600,
  expectedSourceHeight: 1200,
  targetWidth: 800,
  targetHeight: 600,
  mimeType: 'image/jpeg',
  quality: 66,
});

suite('ImageResizeWorkers pool', () => {
  test('bounds concurrency to worker limit, queues excess jobs, reuses idle workers, and shuts down idle workers', async () => {
    const spawned: FakeImageWorker[] = [];
    const pool = new ImageResizeWorkers(
      () => {
        const worker = new FakeImageWorker();
        spawned.push(worker);
        return worker;
      },
      2,
      20,
    );

    const jobs = Array.from({ length: 5 }, (_, i) =>
      pool.resize(sampleJob(`t${i}`)),
    );

    assert.strictEqual(spawned.length, 2);
    assert.strictEqual(spawned[0].posted.length, 1);
    assert.strictEqual(spawned[1].posted.length, 1);

    const firstId = spawned[0].posted[0].id;
    spawned[0].reply({ id: 9999, ok: true, width: 1, height: 1 });
    assert.strictEqual(spawned[0].posted.length, 1);

    spawned[0].reply({
      id: firstId,
      ok: true,
      bytes: new Uint8Array([firstId]),
      width: 800,
      height: 600,
    });
    assert.strictEqual(spawned.length, 2);
    assert.strictEqual(spawned[0].posted.length, 2);

    const answered = new Set<number>([firstId]);
    for (let guard = 0; guard < 20; guard++) {
      let progressed = false;
      for (const worker of spawned) {
        const next = worker.posted.find((m) => !answered.has(m.id));
        if (next !== undefined) {
          answered.add(next.id);
          worker.reply({
            id: next.id,
            ok: true,
            bytes: new Uint8Array([next.id]),
            width: 800,
            height: 600,
          });
          progressed = true;
        }
      }
      if (!progressed) {
        break;
      }
    }

    const results = await Promise.all(jobs);
    assert.strictEqual(spawned.length, 2);
    for (let i = 0; i < 5; i++) {
      assert.strictEqual(results[i]?.ok, true);
      assert.strictEqual(results[i]?.id, i + 1);
      assert.deepStrictEqual(results[i]?.bytes, new Uint8Array([i + 1]));
    }
    assert.ok(spawned.every((w) => !w.terminated));

    await new Promise((resolve) => setTimeout(resolve, 40));
    assert.ok(spawned.every((w) => w.terminated));
  });

  test('recovers from worker error, messageerror, synchronous create() throw, and postMessage() throw without leaking slots', async () => {
    const spawned: FakeImageWorker[] = [];
    let failCreate = true;
    const pool = new ImageResizeWorkers(
      () => {
        if (failCreate) {
          failCreate = false;
          throw new Error('spawn failed');
        }
        const worker = new FakeImageWorker();
        spawned.push(worker);
        return worker;
      },
      1,
      0,
    );

    const failedSpawn = await pool.resize(sampleJob('s0'));
    assert.strictEqual(failedSpawn.ok, false);
    assert.match(failedSpawn.error ?? '', /spawn failed/);

    const job1 = pool.resize(sampleJob('a'));
    const job2 = pool.resize(sampleJob('b'));
    assert.strictEqual(spawned.length, 1);
    spawned[0].crash('messageerror');

    const firstResult = await job1;
    assert.strictEqual(firstResult.ok, false);
    assert.strictEqual(spawned[0].terminated, true);
    assert.strictEqual(spawned.length, 2);

    spawned[1].reply({
      id: spawned[1].posted[0].id,
      ok: true,
      bytes: new Uint8Array([9, 8]),
      width: 800,
      height: 600,
    });
    const secondResult = await job2;
    assert.strictEqual(secondResult.ok, true);
    assert.deepStrictEqual(secondResult.bytes, new Uint8Array([9, 8]));

    spawned[1].throwOnPost = true;
    const postErr = await pool.resize(sampleJob('c'));
    assert.strictEqual(postErr.ok, false);
    assert.match(postErr.error ?? '', /postMessage failed/);
    assert.strictEqual(spawned[1].terminated, true);
    pool.dispose();
  });
});
