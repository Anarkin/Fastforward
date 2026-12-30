import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { electronHotkeyHub } from '../../../boot/electronHotkeys';

suite('electronHotkeyHub', () => {
  test('registers valid accelerators per slot, unregisters previous bindings, and skips unsupported non-ASCII shortcuts', async () => {
    const registered = new Map<string, () => void>();
    const attempted: string[] = [];
    const hub = electronHotkeyHub(
      {
        register: (accelerator, callback) => {
          attempted.push(accelerator);
          if (/[^\x20-\x7e]/.test(accelerator)) {
            throw new TypeError('Invalid accelerator');
          }
          registered.set(accelerator, callback);
          return true;
        },
        unregister: (accelerator) => {
          registered.delete(accelerator);
        },
      },
      'linux',
    );

    const first = hub.slot();
    const second = hub.slot();

    assert.strictEqual(await first.bind('Ctrl+Í', () => undefined), false);
    assert.deepStrictEqual(attempted, []);
    assert.strictEqual(registered.size, 0);

    let firedFirst = 0;
    let firedSecond = 0;
    assert.strictEqual(
      await first.bind('Mod+Shift+5', () => {
        firedFirst += 1;
      }),
      true,
    );
    assert.strictEqual(
      await second.bind('Ctrl+Shift+Z', () => {
        firedSecond += 1;
      }),
      true,
    );
    assert.ok(registered.has('CommandOrControl+Shift+5'));
    assert.ok(registered.has('Control+Shift+Z'));
    registered.get('CommandOrControl+Shift+5')?.();
    registered.get('Control+Shift+Z')?.();
    assert.strictEqual(firedFirst, 1);
    assert.strictEqual(firedSecond, 1);

    await first.unbind();
    assert.strictEqual(registered.size, 1);
    hub.close();
    assert.strictEqual(registered.size, 0);
  });
});
