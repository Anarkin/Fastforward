import * as assert from 'node:assert';
import { EventEmitter } from 'node:events';
import { suite, test } from 'vitest';
import { utilityLifecycle } from '../../../../lib/main/utilityDispose';

function fakeChild(throwOnPost = false) {
  const emitter = new EventEmitter();
  const posted: unknown[] = [];
  let kills = 0;
  const child = {
    postMessage: (message: unknown) => {
      if (throwOnPost) {
        throw new Error('channel closed');
      }
      posted.push(message);
    },
    kill: () => {
      kills += 1;
      emitter.emit('exit', 0);
      return true;
    },
    once: (event: 'exit', listener: (code: number) => void) =>
      emitter.once(event, listener),
  };
  return {
    child,
    posted,
    kills: () => kills,
    exit: (code: number) => emitter.emit('exit', code),
  };
}

suite('Cooperative utility process disposal', () => {
  test('sends stop message first and waits for cooperative exit without calling kill', async () => {
    const { child, posted, kills, exit } = fakeChild();
    const unexpected: number[] = [];
    const life = utilityLifecycle(
      child,
      { type: 'dispose' },
      (code) => unexpected.push(code),
      200,
    );
    life.dispose();
    assert.deepStrictEqual(posted, [{ type: 'dispose' }]);
    assert.strictEqual(kills(), 0);
    exit(0);
    await life.ended;
    assert.strictEqual(kills(), 0);
    assert.deepStrictEqual(unexpected, []);
  });

  test('falls back to kill after grace timeout or when posting stop fails', async () => {
    const hung = fakeChild();
    const hungLife = utilityLifecycle(
      hung.child,
      { type: 'stop' },
      () => {},
      20,
    );
    hungLife.dispose();
    await hungLife.ended;
    assert.strictEqual(hung.kills(), 1);

    const broken = fakeChild(true);
    const brokenLife = utilityLifecycle(
      broken.child,
      { type: 'stop' },
      () => {},
      200,
    );
    brokenLife.dispose();
    await brokenLife.ended;
    assert.strictEqual(broken.kills(), 1);

    const unkillable = fakeChild();
    unkillable.child.kill = () => false;
    const unkillableLife = utilityLifecycle(
      unkillable.child,
      { type: 'dispose' },
      () => {},
      20,
    );
    unkillableLife.dispose();
    await unkillableLife.ended;

    const wedged = fakeChild();
    let wedgedKills = 0;
    wedged.child.kill = () => {
      wedgedKills += 1;
      return true;
    };
    const wedgedLife = utilityLifecycle(
      wedged.child,
      { type: 'dispose' },
      () => {},
      20,
    );
    wedgedLife.dispose();
    await wedgedLife.ended;
    assert.strictEqual(wedgedKills, 1);
  });
});
