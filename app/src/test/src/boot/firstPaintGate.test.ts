import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { FirstPaintGate } from '../../../boot/firstPaintGate';
import { fakeTimer } from '../../helpers/fakeTimer';

const settle = () => new Promise((resolve) => setImmediate(resolve));

suite('FirstPaintGate', () => {
  test('resolves after the grace period once the first window paints and cancels any pending fallback', async () => {
    const { timer, waiting, fire } = fakeTimer();
    const gate = new FirstPaintGate(200, 2000, timer);
    let done = false;
    void gate.ready.then(() => {
      done = true;
    });

    gate.loaded();
    assert.deepStrictEqual(
      waiting().map((entry) => entry.ms),
      [2000],
    );

    gate.painted();
    assert.deepStrictEqual(
      waiting().map((entry) => entry.ms),
      [200],
    );
    assert.strictEqual(done, false);

    gate.painted();
    assert.strictEqual(waiting().length, 1);

    await fire();
    await settle();
    assert.strictEqual(done, true);
    assert.strictEqual(waiting().length, 0);
  });

  test('falls back after loading if no paint event arrives', async () => {
    const { timer, waiting, fire } = fakeTimer();
    const gate = new FirstPaintGate(200, 2000, timer);
    let done = false;
    void gate.ready.then(() => {
      done = true;
    });

    gate.loaded();
    gate.loaded();
    assert.deepStrictEqual(
      waiting().map((entry) => entry.ms),
      [2000],
    );

    await fire();
    await settle();
    assert.strictEqual(done, true);
  });

  test('cancels pending timers without resolving when shut down early', async () => {
    const { timer, waiting } = fakeTimer();
    const gate = new FirstPaintGate(200, 2000, timer);
    let done = false;
    void gate.ready.then(() => {
      done = true;
    });

    gate.loaded();
    gate.painted();
    gate.cancel();
    await settle();
    assert.strictEqual(waiting().length, 0);
    assert.strictEqual(done, false);
  });

  test('does not arm a stray fallback timer when loaded is called after painted', async () => {
    const { timer, waiting, fire } = fakeTimer();
    const gate = new FirstPaintGate(200, 2000, timer);
    let done = false;
    void gate.ready.then(() => {
      done = true;
    });

    gate.painted();
    gate.loaded();
    assert.deepStrictEqual(
      waiting().map((entry) => entry.ms),
      [200],
    );

    await fire();
    await settle();
    assert.strictEqual(done, true);
    assert.strictEqual(waiting().length, 0);
  });
});
