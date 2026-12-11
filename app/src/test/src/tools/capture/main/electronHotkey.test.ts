import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { electronHotkey } from '../../../../../tools/capture/main/electronHotkey';

suite('electronHotkey', () => {
  test('registers valid accelerators, unregisters previous bindings, and skips Electron registration for unsupported non-ASCII shortcuts', async () => {
    const registered = new Map<string, () => void>();
    const attempted: string[] = [];
    const handle = electronHotkey(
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

    assert.strictEqual(await handle.bind('Ctrl+Í', () => undefined), false);
    assert.deepStrictEqual(attempted, []);
    assert.strictEqual(registered.size, 0);

    let fired = 0;
    assert.strictEqual(
      await handle.bind('Mod+Shift+5', () => {
        fired += 1;
      }),
      true,
    );
    assert.ok(registered.has('CommandOrControl+Shift+5'));
    registered.get('CommandOrControl+Shift+5')?.();
    assert.strictEqual(fired, 1);

    await handle.unbind();
    assert.strictEqual(registered.size, 0);
  });
});
