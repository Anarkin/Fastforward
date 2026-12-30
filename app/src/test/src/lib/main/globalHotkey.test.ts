import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import {
  ShortcutBinding,
  type GlobalHotkey,
} from '../../../../lib/main/globalHotkey';

suite('ShortcutBinding', () => {
  test('binds, rebinds, unbinds, and suppresses failure notice for defaultShortcut', async () => {
    let active: { shortcut: string; onPress: () => void } | undefined;
    let closed = false;
    let allow = true;
    const hotkey: GlobalHotkey = {
      bind: (shortcut, onPress) => {
        if (!allow) {
          active = undefined;
          return Promise.resolve(false);
        }
        active = { shortcut, onPress };
        return Promise.resolve(true);
      },
      unbind: () => {
        active = undefined;
        return Promise.resolve();
      },
      close: () => {
        closed = true;
        active = undefined;
      },
    };

    let triggers = 0;
    const failed: [string, boolean, boolean][] = [];
    const unbound: string[] = [];
    const binding = new ShortcutBinding({
      hotkey,
      defaultShortcut: 'Ctrl+Shift+Í',
      onTrigger: () => {
        triggers += 1;
      },
      onFailed: (shortcut, suppress, reloading) => {
        failed.push([shortcut, suppress, reloading]);
      },
      onUnbound: (reason) => {
        unbound.push(reason);
      },
    });

    await binding.sync(true, 'Ctrl+Shift+Í');
    assert.strictEqual(active?.shortcut, 'Ctrl+Shift+Í');
    active?.onPress();
    assert.strictEqual(triggers, 1);

    allow = false;
    await binding.sync(true, 'Ctrl+Shift+Í', true);
    assert.strictEqual(failed.length, 0);

    await binding.sync(false, 'Ctrl+Shift+Í');
    assert.strictEqual(active, undefined);
    assert.deepStrictEqual(unbound, ['empty']);

    await binding.sync(true, 'Ctrl+Shift+Í', true);
    assert.deepStrictEqual(failed, [['Ctrl+Shift+Í', true, true]]);
    assert.deepStrictEqual(unbound, ['empty', 'failed']);

    await binding.sync(true, 'Ctrl+Alt+Z', false);
    assert.deepStrictEqual(failed, [
      ['Ctrl+Shift+Í', true, true],
      ['Ctrl+Alt+Z', false, false],
    ]);

    binding.close();
    assert.strictEqual(closed, true);
  });

  test('ignores superseded bind completions when a newer sync or unbind arrives while binding is in flight', async () => {
    const bindStarted = Promise.withResolvers<void>();
    const firstBind = Promise.withResolvers<boolean>();
    const calls: string[] = [];
    const hotkey: GlobalHotkey = {
      bind: (shortcut) => {
        calls.push(`bind:${shortcut}`);
        if (shortcut === 'Ctrl+A') {
          bindStarted.resolve();
          return firstBind.promise;
        }
        return Promise.resolve(true);
      },
      unbind: () => {
        calls.push('unbind');
        return Promise.resolve();
      },
      close: () => {
        calls.push('close');
      },
    };

    const failed: string[] = [];
    const binding = new ShortcutBinding({
      hotkey,
      onTrigger: () => undefined,
      onFailed: (shortcut) => failed.push(shortcut),
    });

    const first = binding.sync(true, 'Ctrl+A');
    await bindStarted.promise;
    const second = binding.sync(false, 'Ctrl+A');
    firstBind.resolve(false);
    await Promise.all([first, second]);

    assert.deepStrictEqual(failed, []);
    assert.deepStrictEqual(calls, ['bind:Ctrl+A', 'unbind']);
    binding.close();
  });
});
