import * as assert from 'node:assert';
import { afterEach, beforeEach, suite, test, vi } from 'vitest';
import { clickToClose, untilDrawnSettled, untilSettled } from './waits';

function reading<T>(...reads: readonly (readonly [T, number])[]) {
  let at = 0;
  return async (): Promise<T> => {
    const [value, takes] = reads[Math.min(at, reads.length - 1)];
    at += 1;
    await new Promise((resolve) => setTimeout(resolve, takes));
    return value;
  };
}

async function whenSettled<T>(waiting: Promise<T>): Promise<T> {
  const state = { ended: false };
  const end = () => {
    state.ended = true;
  };
  void waiting.then(end, end);
  while (!state.ended) {
    await vi.advanceTimersByTimeAsync(10);
  }
  return waiting;
}

suite('Waiting for what a page shows to settle', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  test('takes a value for settled once three reads in a row gave it over the quiet time', async () => {
    const started = Date.now();
    assert.strictEqual(
      await whenSettled(untilSettled(reading(['shown', 0]), 'the value')),
      'shown',
    );
    assert.ok(Date.now() - started >= 400);
  });

  test('goes on reading after two reads alike, however far apart, as a page that stalls between them shows what it showed before for as long', async () => {
    assert.strictEqual(
      await whenSettled(
        untilSettled(
          reading(['before the key', 0], ['before the key', 600], ['after', 0]),
          'the value',
        ),
      ),
      'after',
    );
  });

  test('starts the quiet time anew once a read differs, comparing what was read rather than which object it was', async () => {
    const started = Date.now();
    assert.deepStrictEqual(
      await whenSettled(
        untilSettled(
          reading([{ row: 1 }, 0], [{ row: 1 }, 300], [{ row: 2 }, 0]),
          'the row',
          { quiet: 200 },
        ),
      ),
      { row: 2 },
    );
    assert.ok(Date.now() - started >= 500);
  });

  test('waits for a settled value to be accepted too, and says what it waited for once it gives up', async () => {
    assert.strictEqual(
      await whenSettled(
        untilSettled(
          reading(['empty', 0], ['empty', 500], ['full', 0]),
          'full',
          {
            accepted: (value) => value === 'full',
          },
        ),
      ),
      'full',
    );
    await assert.rejects(
      whenSettled(
        untilSettled(reading(['empty', 0]), 'the prompt', {
          accepted: (value) => value === 'full',
          timeout: 2000,
        }),
      ),
      /Timed out waiting for the prompt/,
    );
  });

  test('says, once it gives up, how often what it read changed and the last values it read, each from when, so a wait that timed out in CI tells a value that never stopped moving from one that went back and forth', async () => {
    let at = 0;
    const readTakes = 100;
    const read = async () => {
      at += 1;
      await new Promise((resolve) => setTimeout(resolve, readTakes));
      return { top: at % 2 === 0 ? 380 : 400 };
    };
    await assert.rejects(
      whenSettled(untilSettled(read, 'the list to rest', { timeout: 2000 })),
      (error: Error) => {
        const [first, ...rest] = error.message.split('\n');
        assert.strictEqual(first, 'Timed out waiting for the list to rest');
        assert.match(
          rest[0] ?? '',
          /^What it read changed 1\d times in 2\d\d\d ms, last to \{"top":(380|400)\} at 2\d\d\d ms$/,
        );
        assert.strictEqual(rest.length, 7);
        assert.ok(
          rest
            .slice(1)
            .every((line) => /^ {2}\{"top":(380|400)\} at \d+ ms$/.test(line)),
          error.message,
        );
        return true;
      },
    );
  });

  test('takes no value read while the page drew no frame for settled, however long it stays alike, as a scroll the page set is told to it only in a frame, so a list stalled between rows has yet to snap to one', async () => {
    assert.strictEqual(
      await whenSettled(
        untilDrawnSettled(
          reading(
            [{ drew: false, value: 'between rows' }, 250],
            [{ drew: false, value: 'between rows' }, 250],
            [{ drew: false, value: 'between rows' }, 250],
            [{ drew: false, value: 'between rows' }, 250],
            [{ drew: false, value: 'between rows' }, 250],
            [{ drew: false, value: 'between rows' }, 250],
            [{ drew: true, value: 'on a row' }, 0],
          ),
          'the list',
          { quiet: 1000 },
        ),
      ),
      'on a row',
    );
  });

  test('starts the quiet time anew once the page draws again, even when it shows what it showed without frames', async () => {
    const started = Date.now();
    assert.strictEqual(
      await whenSettled(
        untilDrawnSettled(
          reading(
            [{ drew: false, value: 'shown' }, 0],
            [{ drew: false, value: 'shown' }, 600],
            [{ drew: true, value: 'shown' }, 0],
          ),
          'the value',
        ),
      ),
      'shown',
    );
    assert.ok(Date.now() - started >= 1000);
  });

  test('passes only what was read, not whether a frame was drawn, to what accepts it', async () => {
    const seen: string[] = [];
    await whenSettled(
      untilDrawnSettled(reading([{ drew: true, value: 'shown' }, 0]), 'it', {
        accepted: (value) => {
          seen.push(value);
          return true;
        },
      }),
    );
    assert.deepStrictEqual([...new Set(seen)], ['shown']);
  });
});

suite('Clicking a control that closes its window', () => {
  test('waits for the control before clicking it and returns when the click finishes before the window closes', async () => {
    const steps: string[] = [];
    await clickToClose({
      waitFor: async () => {
        steps.push('waitFor');
      },
      click: async () => {
        steps.push('click');
      },
      page: () => ({ isClosed: () => false }),
    });
    assert.deepStrictEqual(steps, ['waitFor', 'click']);
  });

  test('ignores the page closing while the click is in flight, whether the page reports closed yet or Playwright reports the target closed first', async () => {
    let closed = false;
    await clickToClose({
      waitFor: async () => undefined,
      click: async () => {
        closed = true;
        throw new Error('locator.click: Execution context was destroyed');
      },
      page: () => ({ isClosed: () => closed }),
    });
    await clickToClose({
      waitFor: async () => undefined,
      click: async () => {
        throw new Error(
          'locator.click: Target page, context or browser has been closed',
        );
      },
      page: () => ({ isClosed: () => false }),
    });
  });

  test('fails if the window closes before the control appears or if clicking fails while the page stays open', async () => {
    await assert.rejects(
      clickToClose({
        waitFor: async () => {
          throw new Error(
            'locator.waitFor: Target page, context or browser has been closed',
          );
        },
        click: async () => undefined,
        page: () => ({ isClosed: () => true }),
      }),
      /has been closed/,
    );
    await assert.rejects(
      clickToClose({
        waitFor: async () => undefined,
        click: async () => {
          throw new Error('locator.click: Timeout 30000ms exceeded');
        },
        page: () => ({ isClosed: () => false }),
      }),
      /Timeout 30000ms exceeded/,
    );
  });
});
