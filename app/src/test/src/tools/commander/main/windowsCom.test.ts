import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import type { Koffi } from '../../../../../lib/main/koffiDefinitions';
import { comIn } from '../../../../../tools/commander/main/windowsComIn';
import { cloudFilesIn } from '../../../../../tools/commander/main/windowsCloudFilesIn';
import { shellMenus } from '../../../../../tools/commander/main/windowsShellMenu';

function runCloudFiles(config: {
  readonly initResult: number;
  readonly createResult: number;
  readonly outPointer: unknown;
  readonly releaseThrows?: boolean;
  readonly createThrows?: boolean;
}) {
  let uninitialized = 0;
  let released = 0;
  let memberCalls = 0;
  const fakeKoffi = {
    load: () => ({
      func: (signature: string) => {
        if (signature.includes('CoInitializeEx')) {
          return () => config.initResult;
        }
        if (signature.includes('CoUninitialize')) {
          return () => {
            uninitialized += 1;
          };
        }
        if (signature.includes('CoCreateInstance')) {
          return (
            _clsid: unknown,
            _outer: unknown,
            _ctx: unknown,
            _iid: unknown,
            out: unknown[],
          ) => {
            out[0] = config.outPointer;
            if (config.createThrows) {
              throw new Error('create threw');
            }
            return config.createResult;
          };
        }
        return () => 0;
      },
    }),
    proto: (signature: string) => ({ signature }),
    pointer: () => ({}),
    struct: () => ({}),
    decode: () => ({ vtbl: true }),
    encode: () => {},
    call: (_fn: unknown, proto: { readonly signature: string }) => {
      if (proto.signature.includes('ShellMenuRelease')) {
        released += 1;
        if (config.releaseThrows) {
          throw new Error('release threw');
        }
        return 0;
      }
      if (proto.signature.includes('OverlayIsMemberOf')) {
        memberCalls += 1;
        return 0;
      }
      return 0;
    },
    register: () => ({}),
    unregister: () => {},
    sizeof: () => 0,
  };
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  const checker = cloudFilesIn(fakeKoffi as unknown as Koffi);
  return {
    checker,
    uninitialized: () => uninitialized,
    released: () => released,
    memberCalls: () => memberCalls,
  };
}

suite('Windows COM and shell menu safety', () => {
  test('calls CoUninitialize only when CoInitializeEx succeeded, never on RPC_E_CHANGED_MODE or other negative HRESULTs', () => {
    const results = [0, 1, 0x80010106 | 0, 0x8007000e | 0];
    let index = 0;
    let uninitialized = 0;
    const fakeKoffi = {
      load: () => ({
        func: (signature: string) => {
          if (signature.includes('CoInitializeEx')) {
            return () => results[index++];
          }
          if (signature.includes('CoUninitialize')) {
            return () => {
              uninitialized += 1;
            };
          }
          return () => 0;
        },
      }),
      proto: () => ({}),
      struct: () => ({}),
      decode: () => ({}),
      call: () => 0,
      register: () => ({}),
      unregister: () => {},
      sizeof: () => 0,
    };
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    const com = comIn(fakeKoffi as unknown as Koffi);
    for (let i = 0; i < results.length; i++) {
      com.inApartment(() => undefined);
    }
    assert.strictEqual(uninitialized, 2);
  });

  test('guards null CreatePopupMenu, failed QueryInterface, and throwing WndProc in shellMenus', () => {
    let queryMenuCalls = 0;
    let queryInterfaceResult = 0x80004002 | 0;
    let createMenuResult: unknown = null;
    let capturedWndProc: ((...args: unknown[]) => unknown) | undefined;
    let defaultProcCalls = 0;
    let handleMessageCalls = 0;
    let handleMessageThrows = false;
    let releaseCalls = 0;
    let trackHook: (() => void) | undefined;

    const fakeKoffi = {
      load: () => ({
        func: (signature: string) => {
          if (signature.includes('CoInitializeEx')) {
            return () => 0;
          }
          if (signature.includes('CreatePopupMenu')) {
            return () => createMenuResult;
          }
          if (signature.includes('DestroyMenu')) {
            return () => 1;
          }
          if (signature.includes('SHParseDisplayName')) {
            return (_p: unknown, _b: unknown, out: unknown[]) => {
              out[0] = { pidl: true };
              return 0;
            };
          }
          if (signature.includes('SHBindToParent')) {
            return (
              _p: unknown,
              _iid: unknown,
              folderOut: unknown[],
              childOut: unknown[],
            ) => {
              folderOut[0] = { folder: true };
              childOut[0] = { child: true };
              return 0;
            };
          }
          if (signature.includes('CreateWindowExW')) {
            return () => ({ hwnd: true });
          }
          if (signature.includes('TrackPopupMenuEx')) {
            return () => {
              trackHook?.();
              return 0;
            };
          }
          if (signature.includes('DefWindowProcW')) {
            return () => {
              defaultProcCalls += 1;
              return 42;
            };
          }
          if (signature.includes('RegisterClassExW')) {
            return () => 1;
          }
          return () => 0;
        },
      }),
      proto: (signature: string) => ({ signature }),
      pointer: (target: unknown) => ({ target }),
      struct: (name: string) => ({ name }),
      decode: (_ptr: unknown, offsetOrType: unknown) =>
        typeof offsetOrType === 'number'
          ? { slot: offsetOrType }
          : { vtbl: true },
      encode: () => {},
      call: (
        _fn: unknown,
        proto: { readonly signature: string },
        ...args: unknown[]
      ) => {
        if (proto.signature.includes('GetUIObjectOf')) {
          const out = args[6];
          if (Array.isArray(out)) {
            out[0] = { menu: true };
          }
          return 0;
        }
        if (proto.signature.includes('QueryContextMenu')) {
          queryMenuCalls += 1;
          return 0;
        }
        if (proto.signature.includes('QueryInterface')) {
          const out = args[2];
          if (Array.isArray(out)) {
            out[0] = { garbageOnError: true };
          }
          return queryInterfaceResult;
        }
        if (proto.signature.includes('HandleMenuMsg2')) {
          handleMessageCalls += 1;
          if (handleMessageThrows) {
            throw new Error('COM callback exploded');
          }
          return 0;
        }
        if (proto.signature.includes('ShellMenuRelease')) {
          releaseCalls += 1;
          return 0;
        }
        return 0;
      },
      register: (fn: (...args: unknown[]) => unknown) => {
        capturedWndProc = fn;
        return { callback: true };
      },
      unregister: () => {},
      sizeof: () => 64,
    };

    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    const menus = shellMenus(fakeKoffi as unknown as Koffi);
    menus.show(Buffer.alloc(8), ['C:\\a.txt'], { x: 1, y: 2 }, false);
    assert.strictEqual(queryMenuCalls, 0);

    createMenuResult = { hmenu: true };
    queryInterfaceResult = 0x80004002 | 0;
    releaseCalls = 0;
    menus.show(Buffer.alloc(8), ['C:\\a.txt'], { x: 1, y: 2 }, false);
    assert.strictEqual(queryMenuCalls, 1);
    assert.strictEqual(releaseCalls, 2);

    queryInterfaceResult = 0;
    handleMessageThrows = true;
    defaultProcCalls = 0;
    handleMessageCalls = 0;
    trackHook = () => {
      assert.ok(capturedWndProc !== undefined);
      assert.strictEqual(capturedWndProc({}, 0x117, 0, 0), 42);
    };
    menus.show(Buffer.alloc(8), ['C:\\a.txt'], { x: 1, y: 2 }, false);
    assert.strictEqual(handleMessageCalls, 1);
    assert.strictEqual(defaultProcCalls, 1);
    menus.close();
  });

  test('balances CoInitializeEx, CoUninitialize, and Release in cloudFilesIn on failure, RPC_E_CHANGED_MODE, and close', () => {
    const missing = runCloudFiles({
      initResult: 0,
      createResult: 0x80040154 | 0,
      outPointer: { garbage: true },
    });
    assert.strictEqual(missing.checker.check('C:\\a.txt'), false);
    assert.strictEqual(missing.released(), 0);
    assert.strictEqual(missing.uninitialized(), 1);
    missing.checker.close();
    assert.strictEqual(missing.uninitialized(), 1);

    const changedMode = runCloudFiles({
      initResult: 0x80010106 | 0,
      createResult: 0,
      outPointer: { com: true },
    });
    assert.strictEqual(changedMode.checker.check('C:\\a.txt'), true);
    assert.strictEqual(changedMode.memberCalls(), 1);
    changedMode.checker.close();
    assert.strictEqual(changedMode.released(), 1);
    assert.strictEqual(changedMode.uninitialized(), 0);
    assert.strictEqual(changedMode.checker.check('C:\\a.txt'), false);

    const throwingRelease = runCloudFiles({
      initResult: 0,
      createResult: 0,
      outPointer: { com: true },
      releaseThrows: true,
    });
    assert.strictEqual(throwingRelease.checker.check('C:\\a.txt'), true);
    assert.throws(() => throwingRelease.checker.close(), /release threw/);
    assert.strictEqual(throwingRelease.released(), 1);
    assert.strictEqual(throwingRelease.uninitialized(), 1);

    const throwingCreate = runCloudFiles({
      initResult: 0,
      createResult: 0,
      outPointer: { garbage: true },
      createThrows: true,
    });
    assert.throws(
      () => throwingCreate.checker.check('C:\\a.txt'),
      /create threw/,
    );
    assert.strictEqual(throwingCreate.released(), 0);
    assert.strictEqual(throwingCreate.uninitialized(), 1);
  });
});
