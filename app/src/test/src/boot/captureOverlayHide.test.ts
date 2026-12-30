import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import {
  captureHideSettleMs,
  hideOverlaysForCapture,
  type CaptureOverlayWindow,
} from '../../../boot/captureOverlayHide';

class FakeOverlay implements CaptureOverlayWindow {
  destroyed = false;
  visible = false;

  constructor(
    private readonly name: string,
    private readonly log: string[],
  ) {}

  isDestroyed(): boolean {
    return this.destroyed;
  }

  isVisible(): boolean {
    if (this.destroyed) {
      throw new Error('Object has been destroyed');
    }
    return this.visible;
  }

  hide(): void {
    if (this.destroyed) {
      throw new Error('Object has been destroyed');
    }
    this.visible = false;
    this.log.push(`hide:${this.name}`);
  }
}

suite('Capture overlay hide before still capture', () => {
  test('hides every visible non-destroyed overlay before waiting once for the compositor to settle', async () => {
    const events: string[] = [];
    const first = new FakeOverlay('first', events);
    first.visible = true;
    const second = new FakeOverlay('second', events);
    second.visible = true;
    const hidden = new FakeOverlay('hidden', events);
    hidden.visible = false;
    const destroyed = new FakeOverlay('destroyed', events);
    destroyed.visible = true;
    destroyed.destroyed = true;

    const hid = await hideOverlaysForCapture(
      [first, second, hidden, destroyed],
      {
        wait: (ms) => {
          assert.strictEqual(first.visible, false);
          assert.strictEqual(second.visible, false);
          events.push(`wait:${String(ms)}`);
          return Promise.resolve();
        },
      },
    );

    assert.strictEqual(hid, true);
    assert.deepStrictEqual(events, [
      'hide:first',
      'hide:second',
      `wait:${String(captureHideSettleMs)}`,
    ]);
    assert.ok(captureHideSettleMs >= 40);
  });

  test('skips waiting when no overlay is visible', async () => {
    const events: string[] = [];
    const hidden = new FakeOverlay('hidden', events);
    const destroyed = new FakeOverlay('destroyed', events);
    destroyed.visible = true;
    destroyed.destroyed = true;

    const hid = await hideOverlaysForCapture([hidden, destroyed], {
      wait: (ms) => {
        events.push(`wait:${String(ms)}`);
        return Promise.resolve();
      },
    });

    assert.strictEqual(hid, false);
    assert.deepStrictEqual(events, []);
  });
});
