import * as assert from 'node:assert';
import koffi from 'koffi';
import { suite, test } from 'vitest';
import type { Koffi } from '../../../../../lib/main/koffiDefinitions';
import { registeredClass } from '../../../../../tools/commander/main/windowClasses';

function fnOf(
  call: (...args: unknown[]) => unknown,
): ReturnType<ReturnType<Koffi['load']>['func']> {
  return Object.assign(call, {
    async: () => undefined,
    info: {
      name: 'mock',
      arguments: [],
      result: koffi.types.int,
    },
  });
}

function fakeKoffi(unregisterResults: number[]) {
  const registeredNames: string[] = [];
  const unregisteredCallbacks: unknown[] = [];
  const unregisteredClasses: string[] = [];
  const signatures: string[] = [];
  let nextCallback = 0n;
  const library: ReturnType<Koffi['load']> = {
    func: (signature: unknown) => {
      const text = typeof signature === 'string' ? signature : '';
      signatures.push(text);
      if (text.includes('RegisterClassExW')) {
        return fnOf((info) => {
          const name: unknown =
            typeof info === 'object' && info !== null
              ? Reflect.get(info, 'lpszClassName')
              : undefined;
          if (typeof name === 'string') {
            registeredNames.push(name);
          }
          return 1;
        });
      }
      if (text.includes('UnregisterClassW')) {
        return fnOf((name) => {
          if (typeof name === 'string') {
            unregisteredClasses.push(name);
          }
          return unregisterResults.shift() ?? 1;
        });
      }
      if (text.includes('GetModuleHandleW')) {
        return fnOf(() => ({ handle: true }));
      }
      return fnOf(() => 0);
    },
    cdecl: () => fnOf(() => 0),
    stdcall: () => fnOf(() => 0),
    fastcall: () => fnOf(() => 0),
    thiscall: () => fnOf(() => 0),
    symbol: () => null,
    unload: () => undefined,
  };
  const mocked: Koffi = {
    ...koffi,
    register: () => ++nextCallback,
    unregister: (cb: unknown) => {
      unregisteredCallbacks.push(cb);
    },
    load: () => library,
  };
  return {
    koffi: mocked,
    registeredNames,
    unregisteredCallbacks,
    unregisteredClasses,
    signatures,
  };
}

suite('Native Windows window classes', () => {
  test('uses unique class names per registration, declares UnregisterClassW returning int, and unregisters the WndProc trampoline only when UnregisterClassW succeeds', () => {
    const mock = fakeKoffi([2, 0]);
    const first = registeredClass(mock.koffi, 'ShellMenuWindow', () => 0);
    const second = registeredClass(mock.koffi, 'ShellMenuWindow', () => 0);

    assert.notStrictEqual(first.name, second.name);
    assert.ok(first.name.startsWith('ShellMenuWindow-'));
    assert.ok(
      mock.signatures.some((sig) => sig.startsWith('int UnregisterClassW(')),
    );

    first.close();
    assert.strictEqual(mock.unregisteredCallbacks.length, 1);

    second.close();
    assert.strictEqual(mock.unregisteredCallbacks.length, 1);
  });
});
