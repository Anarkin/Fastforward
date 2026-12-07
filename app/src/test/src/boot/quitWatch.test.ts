import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { watchQuit } from '../../../boot/quitWatch';
import { strings } from '../../../lib/shared/strings';

function quittingApp() {
  type Listener = (event: unknown, code: number) => void;
  const listeners = new Map<string, Listener[]>();
  return {
    on(event: string, listener: Listener) {
      listeners.set(event, [...(listeners.get(event) ?? []), listener]);
    },
    emit(event: string, code = 0) {
      for (const listener of listeners.get(event) ?? []) {
        listener({}, code);
      }
    },
  };
}

function fakeTimer() {
  const pending: { run: () => void; ms: number }[] = [];
  return {
    pending,
    timer: (run: () => void, ms: number) => {
      const entry = { run, ms };
      pending.push(entry);
      return () => pending.splice(pending.indexOf(entry), 1);
    },
    fire() {
      const entry = pending.shift();
      entry?.run();
      return entry?.ms;
    },
  };
}

const state = {
  windows: 1,
  pages: ['window app://app/index.html'],
  resources: ['FSEvent', 'Timeout'],
};

suite('Watching a quit', () => {
  test('says every 2 seconds of a quit what is still open, its windows, its pages and what keeps the event loop alive, as a quit that hung on macOS in CI logged nothing after Quitting', () => {
    const app = quittingApp();
    const time = fakeTimer();
    const said: string[] = [];
    watchQuit(
      app,
      () => state,
      (line) => said.push(line),
      time.timer,
    );
    assert.deepStrictEqual(said, []);
    app.emit('before-quit');
    assert.strictEqual(time.fire(), 2000);
    assert.strictEqual(time.fire(), 2000);
    assert.deepStrictEqual(said, [
      strings.log.stillQuitting(
        2,
        1,
        'window app://app/index.html',
        'FSEvent, Timeout',
      ),
      strings.log.stillQuitting(
        4,
        1,
        'window app://app/index.html',
        'FSEvent, Timeout',
      ),
    ]);
  });

  test('watches once though the quit starts again, as the app quits a second time once it has saved', () => {
    const app = quittingApp();
    const time = fakeTimer();
    watchQuit(
      app,
      () => state,
      () => undefined,
      time.timer,
    );
    app.emit('before-quit');
    app.emit('before-quit');
    assert.strictEqual(time.pending.length, 1);
  });

  test('says the code the app quit with, the windows still open and what keeps its event loop alive, and stops watching, as an app that hung on macOS in CI did so after it said it quit', () => {
    const app = quittingApp();
    const time = fakeTimer();
    const said: string[] = [];
    watchQuit(
      app,
      () => state,
      (line) => said.push(line),
      time.timer,
    );
    app.emit('before-quit');
    app.emit('quit', 0);
    assert.deepStrictEqual(said, [strings.log.quit(0, 1, 'FSEvent, Timeout')]);
    assert.strictEqual(time.pending.length, 0);
  });

  test('says what it could not read of a quit rather than stop watching, as a window may be destroyed while it is read', () => {
    const app = quittingApp();
    const time = fakeTimer();
    const said: string[] = [];
    watchQuit(
      app,
      () => {
        throw new Error('Object has been destroyed');
      },
      (line) => said.push(line),
      time.timer,
    );
    app.emit('before-quit');
    time.fire();
    time.fire();
    assert.deepStrictEqual(said, [
      strings.log.quitUnreadable(2, 'Error: Object has been destroyed'),
      strings.log.quitUnreadable(4, 'Error: Object has been destroyed'),
    ]);
  });

  test('stops logging when a held quit is cancelled and resumes watching on a later quit', () => {
    const app = quittingApp();
    const time = fakeTimer();
    const said: string[] = [];
    const cancel = watchQuit(
      app,
      () => state,
      (line) => said.push(line),
      time.timer,
    );
    app.emit('before-quit');
    assert.strictEqual(time.pending.length, 1);
    cancel();
    assert.strictEqual(time.pending.length, 0);
    assert.deepStrictEqual(said, []);

    app.emit('before-quit');
    assert.strictEqual(time.pending.length, 1);
    assert.strictEqual(time.fire(), 2000);
    assert.strictEqual(said.length, 1);
  });
});
