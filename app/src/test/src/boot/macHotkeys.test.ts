import * as assert from 'node:assert';
import type { TypeObject } from 'koffi';
import { suite, test } from 'vitest';
import {
  macAnsiGraveKeyCode,
  macModControl,
  macModShift,
} from '../../../lib/shared/keymap';
import { isRecord, ownPropertyOf } from '../../../lib/shared/objects';
import { macHotkeyHub, type MacHotkeyKoffi } from '../../../boot/macHotkeys';

function fakeType(name: string): TypeObject {
  return {
    name,
    primitive: 'Prototype',
    size: 8,
    alignment: 8,
    disposable: false,
  };
}

suite('macOS native global hotkey hub', () => {
  test('registers multiple slots including non-ASCII Ctrl+Shift+Í, routes Carbon events by slot id, and releases resources on close', async () => {
    const structs = new Set<string>();
    const registered: {
      keyCode: number;
      modifiers: number;
      id: number;
      signature: number;
      ref: object;
    }[] = [];
    const unregistered: unknown[] = [];
    const released: unknown[] = [];
    let installedCallback:
      | ((next: unknown, event: unknown, userData: unknown) => number)
      | undefined;
    let handlerRemoved = 0;
    let callbackUnregistered = 0;
    const handlerRef = { kind: 'handler' };
    const currentSource = { kind: 'source-en' };
    const huSource = { kind: 'source-hu' };
    const sourceList = { kind: 'list' };
    const huLayoutPtr = { kind: 'hu-layout', addr: 0x200n };
    const enLayoutPtr = { kind: 'en-layout', addr: 0x100n };
    const enLayoutPtrCopy = { kind: 'en-layout', addr: 0x100n };
    const iAcute = 'í'.charCodeAt(0);
    let enLayoutReads = 0;

    const native: MacHotkeyKoffi = {
      type: (name) => {
        if (structs.has(name)) {
          return fakeType(name);
        }
        throw new Error('missing');
      },
      struct: (name) => {
        structs.add(name);
        return fakeType(name);
      },
      proto: (def) => {
        const name = /(\w+)\s*\(/.exec(def)?.[1] ?? 'proto';
        structs.add(name);
        return fakeType(name);
      },
      pointer: (type) => type,
      sizeof: () => 8,
      register: (callback) => {
        installedCallback = callback;
        return 77n;
      },
      unregister: () => {
        callbackUnregistered += 1;
      },
      decode: (value) => value,
      address: (value) => {
        const addr = ownPropertyOf(value, 'addr');
        return typeof addr === 'bigint' ? addr : 0n;
      },
      load: () => ({
        symbol: () => ({ kind: 'unicode-key' }),
        func: (signature) => {
          const name = /\b(\w+)\(/.exec(signature)?.[1] ?? '';
          switch (name) {
            case 'GetApplicationEventTarget':
              return () => ({ kind: 'target' });
            case 'InstallEventHandler':
              return (...args: unknown[]) => {
                const outRef = args[5];
                if (Array.isArray(outRef)) {
                  outRef[0] = handlerRef;
                }
                return 0;
              };
            case 'RemoveEventHandler':
              return () => {
                handlerRemoved += 1;
                return 0;
              };
            case 'RegisterEventHotKey':
              return (...args: unknown[]) => {
                const keyCode = Number(args[0]);
                const modifiers = Number(args[1]);
                const hotKeyId = args[2];
                const outRef = args[5];
                const id = Number(ownPropertyOf(hotKeyId, 'id'));
                const sig = Number(ownPropertyOf(hotKeyId, 'signature'));
                const ref = { slot: id };
                if (Array.isArray(outRef)) {
                  outRef[0] = ref;
                }
                registered.push({
                  keyCode,
                  modifiers,
                  id,
                  signature: sig,
                  ref,
                });
                return 0;
              };
            case 'UnregisterEventHotKey':
              return (ref: unknown) => {
                unregistered.push(ref);
                return 0;
              };
            case 'GetEventParameter':
              return (...args: unknown[]) => {
                const event = args[0];
                const outData = args[6];
                if (isRecord(outData)) {
                  Reflect.set(
                    outData,
                    'signature',
                    ownPropertyOf(event, 'signature'),
                  );
                  Reflect.set(outData, 'id', ownPropertyOf(event, 'id'));
                }
                return 0;
              };
            case 'LMGetKbdType':
              return () => 40;
            case 'KBGetLayoutType':
              return () => 0x49534f20;
            case 'TISCopyCurrentKeyboardLayoutInputSource':
              return () => currentSource;
            case 'TISCreateInputSourceList':
              return () => sourceList;
            case 'TISGetInputSourceProperty':
              return (source: unknown) => {
                if (source === huSource) {
                  return huLayoutPtr;
                }
                enLayoutReads += 1;
                return enLayoutReads % 2 === 1 ? enLayoutPtr : enLayoutPtrCopy;
              };
            case 'CFArrayGetCount':
              return () => 2;
            case 'CFArrayGetValueAtIndex':
              return (_arr: unknown, idx: unknown) =>
                idx === 0 ? currentSource : huSource;
            case 'CFDataGetBytePtr':
              return (data: unknown) => data;
            case 'CFRelease':
              return (cf: unknown) => {
                released.push(cf);
              };
            case 'UCKeyTranslate':
              return (...args: unknown[]) => {
                const layout = args[0];
                const keyCode = Number(args[1]);
                const modState = Number(args[3]);
                const actual = args[8];
                const unicode = args[9];
                if (
                  actual instanceof BigUint64Array &&
                  unicode instanceof Uint16Array
                ) {
                  if (
                    layout === huLayoutPtr &&
                    modState === 0 &&
                    keyCode === macAnsiGraveKeyCode
                  ) {
                    actual[0] = 1n;
                    unicode[0] = iAcute;
                  } else {
                    actual[0] = 0n;
                  }
                }
                return 0;
              };
            default:
              return () => 0;
          }
        },
      }),
    };

    const hub = macHotkeyHub(native);
    const captureSlot = hub.slot();
    const sizerSlot = hub.slot();
    let captureHits = 0;
    let sizerHits = 0;

    assert.strictEqual(
      await captureSlot.bind('Ctrl+Í', () => {
        captureHits += 1;
      }),
      true,
    );
    assert.strictEqual(
      await sizerSlot.bind('Ctrl+Shift+Í', () => {
        sizerHits += 1;
      }),
      true,
    );

    assert.strictEqual(registered.length, 2);
    assert.deepStrictEqual(
      registered.map(({ keyCode, modifiers, id }) => ({
        keyCode,
        modifiers,
        id,
      })),
      [
        { keyCode: macAnsiGraveKeyCode, modifiers: macModControl, id: 1 },
        {
          keyCode: macAnsiGraveKeyCode,
          modifiers: macModControl | macModShift,
          id: 2,
        },
      ],
    );
    assert.strictEqual(
      released.filter((item) => item === currentSource).length,
      2,
    );
    assert.strictEqual(
      released.filter((item) => item === sourceList).length,
      2,
    );

    assert.ok(installedCallback !== undefined);
    const second = registered[1];
    assert.ok(second !== undefined);
    assert.strictEqual(
      installedCallback(null, { signature: second.signature, id: 2 }, null),
      0,
    );
    assert.strictEqual(
      installedCallback(null, { signature: 0x12345678, id: 2 }, null),
      -9874,
    );
    assert.strictEqual(
      installedCallback(null, { signature: second.signature, id: 99 }, null),
      -9874,
    );
    await new Promise<void>((resolve) => setImmediate(resolve));
    assert.strictEqual(captureHits, 0);
    assert.strictEqual(sizerHits, 1);

    captureSlot.close();
    assert.strictEqual(unregistered.length, 1);
    assert.strictEqual(handlerRemoved, 0);

    sizerSlot.close();
    assert.strictEqual(unregistered.length, 2);
    assert.strictEqual(handlerRemoved, 1);
    assert.strictEqual(callbackUnregistered, 1);

    const lateSlot = hub.slot();
    hub.close();
    assert.strictEqual(await lateSlot.bind('Ctrl+Í', () => {}), false);
    assert.strictEqual(registered.length, 2);
  });
});
