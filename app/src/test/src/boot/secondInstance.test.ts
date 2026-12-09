import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { listenSecondInstance } from '../../../boot/secondInstance';

suite('Second-instance handoff queue', () => {
  test('buffers early second-instance launches until attached and replays them in arrival order before live launches', () => {
    let listener:
      | ((
          event: unknown,
          argv: readonly string[],
          workingDirectory: string,
          additionalData: unknown,
        ) => void)
      | undefined;
    const queue = listenSecondInstance({
      on: (_event, callback) => {
        listener = callback;
      },
    });
    assert.notStrictEqual(listener, undefined);

    listener?.({}, [], '', { folders: ['/early-a'] });
    listener?.({}, [], '', { folders: ['/early-b'] });

    const received: unknown[] = [];
    queue.attach((data) => {
      received.push(data);
      if (received.length === 1) {
        listener?.({}, [], '', { folders: ['/reentrant-c'] });
      }
    });

    assert.deepStrictEqual(received, [
      { folders: ['/early-a'] },
      { folders: ['/early-b'] },
      { folders: ['/reentrant-c'] },
    ]);

    listener?.({}, [], '', { folders: ['/live-d'] });
    assert.deepStrictEqual(received, [
      { folders: ['/early-a'] },
      { folders: ['/early-b'] },
      { folders: ['/reentrant-c'] },
      { folders: ['/live-d'] },
    ]);
  });

  test('preserves FIFO order on live re-entrant launches and drains remaining queued items after a throw', () => {
    let listener:
      | ((
          event: unknown,
          argv: readonly string[],
          workingDirectory: string,
          additionalData: unknown,
        ) => void)
      | undefined;
    const queue = listenSecondInstance({
      on: (_event, callback) => {
        listener = callback;
      },
    });

    const events: string[] = [];
    queue.attach((data) => {
      const label = String(data);
      events.push(`start:${label}`);
      if (label === 'live-1') {
        listener?.({}, [], '', 'live-reentrant-2');
      }
      events.push(`end:${label}`);
    });
    listener?.({}, [], '', 'live-1');
    assert.deepStrictEqual(events, [
      'start:live-1',
      'end:live-1',
      'start:live-reentrant-2',
      'end:live-reentrant-2',
    ]);

    let throwingListener: typeof listener;
    const throwingQueue = listenSecondInstance({
      on: (_event, callback) => {
        throwingListener = callback;
      },
    });
    throwingListener?.({}, [], '', 'boom');
    throwingListener?.({}, [], '', 'queued-after-boom');

    const handled: unknown[] = [];
    assert.throws(() => {
      throwingQueue.attach((data) => {
        if (data === 'boom') {
          throw new Error('handler failed');
        }
        handled.push(data);
      });
    }, /handler failed/);
    assert.deepStrictEqual(handled, []);

    throwingListener?.({}, [], '', 'live-after-boom');
    assert.deepStrictEqual(handled, ['queued-after-boom', 'live-after-boom']);
  });

  test('does not replay already-drained launches if attach is called again', () => {
    let listener:
      | ((
          event: unknown,
          argv: readonly string[],
          workingDirectory: string,
          additionalData: unknown,
        ) => void)
      | undefined;
    const queue = listenSecondInstance({
      on: (_event, callback) => {
        listener = callback;
      },
    });
    listener?.({}, [], '', { folders: ['/once'] });
    const first: unknown[] = [];
    const second: unknown[] = [];
    queue.attach((data) => first.push(data));
    queue.attach((data) => second.push(data));
    assert.deepStrictEqual(first, [{ folders: ['/once'] }]);
    assert.deepStrictEqual(second, []);
    listener?.({}, [], '', { folders: ['/next'] });
    assert.deepStrictEqual(second, [{ folders: ['/next'] }]);
  });
});
