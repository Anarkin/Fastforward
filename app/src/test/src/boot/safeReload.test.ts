import * as assert from 'node:assert';
import { EventEmitter } from 'node:events';
import { suite, test } from 'vitest';
import {
  WindowReloader,
  type ReloadableWindow,
} from '../../../boot/safeReload';
import { fakeTimer } from '../../helpers/fakeTimer';

interface FakeWindow {
  readonly window: ReloadableWindow;
  reloads: number;
  loading: boolean;
  destroyed: boolean;
  onReload?: () => void;
  listenerCount: () => number;
  finishLoad: () => void;
  failLoad: (isMainFrame: boolean) => void;
  destroy: () => void;
}

function fakeWindow({ loading = false } = {}): FakeWindow {
  const events = new EventEmitter();
  const state: FakeWindow = {
    reloads: 0,
    loading,
    destroyed: false,
    listenerCount: () =>
      events.listenerCount('did-finish-load') +
      events.listenerCount('did-fail-load') +
      events.listenerCount('destroyed'),
    finishLoad: () => {
      state.loading = false;
      events.emit('did-finish-load');
    },
    failLoad: (isMainFrame) => {
      if (isMainFrame) {
        state.loading = false;
      }
      events.emit(
        'did-fail-load',
        {},
        -3,
        'ERR_ABORTED',
        'app://app/index.html',
        isMainFrame,
      );
    },
    destroy: () => {
      state.destroyed = true;
      events.emit('destroyed');
    },
    window: {
      isDestroyed: () => state.destroyed,
      webContents: {
        isLoadingMainFrame: () => state.loading,
        reloadIgnoringCache: () => {
          state.reloads += 1;
          state.loading = true;
          state.onReload?.();
        },
        on: events.on.bind(events),
        off: events.off.bind(events),
      },
    },
  };
  return state;
}

suite('WindowReloader', () => {
  test('reloads idle windows immediately, waits for every window to finish loading, and cleans up listeners', () => {
    const { timer, waiting } = fakeTimer();
    const reloader = new WindowReloader(2000, timer);
    const first = fakeWindow();
    const second = fakeWindow();
    let idle = 0;

    reloader.reloadAll([first.window, second.window], () => {
      idle += 1;
    });

    assert.strictEqual(first.reloads, 1);
    assert.strictEqual(second.reloads, 1);
    assert.strictEqual(reloader.busy(), true);
    assert.strictEqual(idle, 0);

    first.finishLoad();
    assert.strictEqual(reloader.busy(), true);
    assert.strictEqual(idle, 0);
    assert.strictEqual(first.listenerCount(), 0);

    second.finishLoad();
    assert.strictEqual(reloader.busy(), false);
    assert.strictEqual(idle, 1);
    assert.strictEqual(second.listenerCount(), 0);
    assert.strictEqual(waiting().length, 0);
  });

  test('defers reloadIgnoringCache while a window is mid-load and coalesces repeated requests into one follow-up reload', () => {
    const { timer } = fakeTimer();
    const reloader = new WindowReloader(2000, timer);
    const loading = fakeWindow({ loading: true });
    let idle = 0;

    reloader.reloadAll([loading.window], () => {
      idle += 1;
    });
    reloader.reloadAll([loading.window], () => {
      idle += 1;
    });

    assert.strictEqual(loading.reloads, 0);
    assert.strictEqual(reloader.busy(), true);
    assert.strictEqual(idle, 0);

    loading.finishLoad();
    assert.strictEqual(loading.reloads, 1);
    assert.strictEqual(reloader.busy(), true);
    assert.strictEqual(idle, 0);

    loading.finishLoad();
    assert.strictEqual(loading.reloads, 1);
    assert.strictEqual(reloader.busy(), false);
    assert.strictEqual(idle, 1);
    assert.strictEqual(loading.listenerCount(), 0);
  });

  test('coalesces a second reloadAll arriving while a triggered reload is still in flight even if isLoadingMainFrame is false', () => {
    const { timer } = fakeTimer();
    const reloader = new WindowReloader(2000, timer);
    const target = fakeWindow();
    let idle = 0;

    reloader.reloadAll([target.window], () => {
      idle += 1;
    });
    target.loading = false;
    reloader.reloadAll([target.window], () => {
      idle += 1;
    });

    assert.strictEqual(target.reloads, 1);
    target.finishLoad();
    assert.strictEqual(target.reloads, 2);
    assert.strictEqual(idle, 0);

    target.finishLoad();
    assert.strictEqual(target.reloads, 2);
    assert.strictEqual(idle, 1);
    assert.strictEqual(reloader.busy(), false);
  });

  test('keeps a deferred pending reload alive past fallback while the initial load is still running, dispatches it if the load ended silently, and re-arms the fallback when the deferred reload starts', async () => {
    const { timer, waiting, fire } = fakeTimer();
    const reloader = new WindowReloader(2000, timer);
    const slow = fakeWindow({ loading: true });
    let idle = 0;

    reloader.reloadAll([slow.window], () => {
      idle += 1;
    });
    assert.strictEqual(waiting().length, 1);

    await fire();
    assert.strictEqual(slow.reloads, 0);
    assert.strictEqual(reloader.busy(), true);
    assert.strictEqual(idle, 0);
    assert.strictEqual(waiting().length, 1);

    const beforeDeferred = waiting()[0];
    slow.finishLoad();
    assert.strictEqual(slow.reloads, 1);
    assert.strictEqual(reloader.busy(), true);
    assert.strictEqual(idle, 0);
    assert.strictEqual(waiting().length, 1);
    assert.notStrictEqual(waiting()[0], beforeDeferred);

    slow.finishLoad();
    assert.strictEqual(reloader.busy(), false);
    assert.strictEqual(idle, 1);
    assert.strictEqual(waiting().length, 0);

    const silent = fakeWindow({ loading: true });
    reloader.reloadAll([silent.window], () => {
      idle += 1;
    });
    silent.loading = false;
    await fire();
    assert.strictEqual(silent.reloads, 1);
    assert.strictEqual(reloader.busy(), true);
    assert.strictEqual(idle, 1);

    silent.finishLoad();
    assert.strictEqual(reloader.busy(), false);
    assert.strictEqual(idle, 2);
  });

  test('ignores subframe did-fail-load events and settles when a window is destroyed with or without a destroyed event', () => {
    const { timer } = fakeTimer();
    const reloader = new WindowReloader(2000, timer);
    const failing = fakeWindow();
    const closing = fakeWindow();
    const pendingGone = fakeWindow({ loading: true });
    let idle = 0;

    reloader.reloadAll(
      [failing.window, closing.window, pendingGone.window],
      () => {
        idle += 1;
      },
    );

    failing.failLoad(false);
    assert.strictEqual(reloader.busy(), true);
    assert.strictEqual(idle, 0);

    failing.failLoad(true);
    assert.strictEqual(reloader.busy(), true);
    assert.strictEqual(failing.listenerCount(), 0);

    closing.destroy();
    assert.strictEqual(reloader.busy(), true);
    assert.strictEqual(idle, 0);

    pendingGone.destroyed = true;
    pendingGone.finishLoad();
    assert.strictEqual(pendingGone.reloads, 0);
    assert.strictEqual(reloader.busy(), false);
    assert.strictEqual(idle, 1);
  });

  test('deduplicates windows and does not fire idle before every window in reloadAll has started reloading', () => {
    const { timer } = fakeTimer();
    const reloader = new WindowReloader(2000, timer);
    const first = fakeWindow();
    const second = fakeWindow();
    first.onReload = () => first.failLoad(true);
    let idle = 0;

    reloader.reloadAll(
      [first.window, first.window, second.window, second.window],
      () => {
        idle += 1;
      },
    );

    assert.strictEqual(first.reloads, 1);
    assert.strictEqual(second.reloads, 1);
    assert.strictEqual(reloader.busy(), true);
    assert.strictEqual(idle, 0);

    second.finishLoad();
    assert.strictEqual(reloader.busy(), false);
    assert.strictEqual(idle, 1);
  });

  test('fires idle immediately when given no live windows, and falls back or cancels cleanly', async () => {
    const { timer, waiting, fire } = fakeTimer();
    const reloader = new WindowReloader(2000, timer);
    const gone = fakeWindow();
    gone.destroyed = true;
    let idle = 0;

    reloader.reloadAll([gone.window], () => {
      idle += 1;
    });
    assert.strictEqual(gone.reloads, 0);
    assert.strictEqual(idle, 1);
    assert.strictEqual(waiting().length, 0);

    const stalled = fakeWindow();
    reloader.reloadAll([stalled.window], () => {
      idle += 1;
    });
    assert.strictEqual(waiting().length, 1);
    await fire();
    assert.strictEqual(idle, 2);
    assert.strictEqual(reloader.busy(), false);
    assert.strictEqual(stalled.listenerCount(), 0);

    const cancelled = fakeWindow();
    reloader.reloadAll([cancelled.window], () => {
      idle += 1;
    });
    reloader.cancel();
    assert.strictEqual(reloader.busy(), false);
    assert.strictEqual(waiting().length, 0);
    assert.strictEqual(cancelled.listenerCount(), 0);
    assert.strictEqual(idle, 2);
  });
});
