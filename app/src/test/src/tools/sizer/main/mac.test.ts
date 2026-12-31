import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import type { Native } from '../../../../../lib/main/nativeCalls';
import { isRecord, ownPropertyOf } from '../../../../../lib/shared/objects';
import {
  macSizerPlatform,
  type MacSizerKoffi,
} from '../../../../../tools/sizer/main/mac';
import type { ResizeEvent } from '../../../../../tools/sizer/main/tool';

function asyncNative(
  impl: (...args: unknown[]) => unknown,
): Pick<Native, 'async'> & ((...args: unknown[]) => unknown) {
  const fn = (...args: unknown[]) => impl(...args);
  fn.async = (...args: unknown[]) => {
    const callback = args.pop();
    if (typeof callback !== 'function') {
      return;
    }
    try {
      Reflect.apply(callback, undefined, [null, impl(...args)]);
    } catch (error) {
      Reflect.apply(callback, undefined, [error, undefined]);
    }
  };
  return fn;
}

function deferredAsyncNative(
  impl: (...args: unknown[]) => void,
  syncReturn = 0,
): Pick<Native, 'async'> & ((...args: unknown[]) => unknown) {
  const fn = (..._args: unknown[]) => syncReturn;
  fn.async = impl;
  return fn;
}

function attrNameOf(attr: unknown): string | undefined {
  const name = ownPropertyOf(attr, 'str');
  return typeof name === 'string' ? name : undefined;
}

function numField(value: unknown, key: string): number {
  const raw = ownPropertyOf(value, key);
  return typeof raw === 'number' ? raw : 0;
}

suite('macSizerPlatform', () => {
  test('inspects focused window with Retina backing scale, resizes with work-area clamping, and tracks live drag-resizes', async () => {
    const structs = new Set<string>();
    const pos = { x: 900, y: 400 };
    const size = { width: 800, height: 600 };
    let leftDown = false;
    let fullScreen = false;
    let minimized = false;
    let targetGone = false;
    let focusedAppPid = process.pid;
    const setPosCalls: { x: number; y: number }[] = [];
    const setSizeCalls: { width: number; height: number }[] = [];
    const focusEvents: string[] = [];
    const released: unknown[] = [];

    const sysRef = { kind: 'sys' };
    const appRef = { kind: 'app' };
    const appByPidRef = { kind: 'appByPid' };
    const winRef = { kind: 'win' };
    const titleRef = { kind: 'title', text: 'Safari' };
    const fsRef = { kind: 'bool', key: 'fs' };
    const minRef = { kind: 'bool', key: 'min' };
    const cfTrueSym = { kind: 'cfTrueSym' };
    const cfTrueRef = { kind: 'cfTrue' };

    const native: MacSizerKoffi = {
      type: (name) => {
        if (structs.has(name)) {
          return name;
        }
        throw new Error('missing');
      },
      struct: (name) => {
        structs.add(name);
        return name;
      },
      decode: (value) => (value === cfTrueSym ? cfTrueRef : undefined),
      load: () => ({
        symbol: (name) => (name === 'kCFBooleanTrue' ? cfTrueSym : undefined),
        func: (signature) => {
          const name = /\b(\w+)\(/.exec(signature)?.[1] ?? '';
          switch (name) {
            case 'AXUIElementCreateSystemWide':
              return asyncNative(() => sysRef);
            case 'AXUIElementCreateApplication':
              return asyncNative((pid) => {
                focusEvents.push(`app:${String(pid)}`);
                return appByPidRef;
              });
            case 'AXUIElementPerformAction':
              return asyncNative((_el, action) => {
                focusEvents.push(`action:${String(attrNameOf(action))}`);
                return 0;
              });
            case 'CFStringCreateWithCString':
              return asyncNative((_alloc, str) => ({ kind: 'attr', str }));
            case 'AXUIElementCopyAttributeValue':
              return asyncNative((el, attr, out) => {
                if (!Array.isArray(out)) {
                  return -1;
                }
                const attrName = attrNameOf(attr);
                if (el === sysRef && attrName === 'AXFocusedApplication') {
                  out[0] = appRef;
                  return 0;
                }
                if (el === appRef && attrName === 'AXFocusedWindow') {
                  out[0] = winRef;
                  return 0;
                }
                if (el === winRef && attrName === 'AXPosition') {
                  if (targetGone) {
                    return -25204;
                  }
                  out[0] = { kind: 'pos', ...pos };
                  return 0;
                }
                if (el === winRef && attrName === 'AXSize') {
                  if (targetGone) {
                    return -25204;
                  }
                  out[0] = { kind: 'size', ...size };
                  return 0;
                }
                if (el === winRef && attrName === 'AXTitle') {
                  out[0] = titleRef;
                  return 0;
                }
                if (el === winRef && attrName === 'AXFullScreen') {
                  out[0] = fsRef;
                  return 0;
                }
                if (el === winRef && attrName === 'AXMinimized') {
                  out[0] = minRef;
                  return 0;
                }
                return -25212;
              });
            case 'AXUIElementSetAttributeValue':
              return asyncNative((el, attr, val) => {
                const attrName = attrNameOf(attr);
                if (attrName === 'AXPosition' && isRecord(val)) {
                  const x = numField(val, 'x');
                  const y = numField(val, 'y');
                  pos.x = x;
                  pos.y = y;
                  setPosCalls.push({ x, y });
                  return 0;
                }
                if (attrName === 'AXSize' && isRecord(val)) {
                  const width = numField(val, 'width');
                  const height = numField(val, 'height');
                  size.width = width;
                  size.height = height;
                  setSizeCalls.push({ width, height });
                  return 0;
                }
                if (
                  attrName === 'AXFrontmost' &&
                  el === appByPidRef &&
                  val === cfTrueRef
                ) {
                  focusEvents.push('attr:AXFrontmost');
                  return 0;
                }
                if (
                  attrName === 'AXMain' &&
                  el === winRef &&
                  val === cfTrueRef
                ) {
                  focusEvents.push('attr:AXMain');
                  return 0;
                }
                return -1;
              });
            case 'AXUIElementGetPid':
              return asyncNative((el, pidOut) => {
                if (pidOut instanceof Int32Array) {
                  pidOut[0] = el === appRef ? focusedAppPid : 321;
                }
                return 0;
              });
            case 'AXValueCreate':
              return asyncNative((_type, val) =>
                isRecord(val) ? { ...val } : null,
              );
            case 'AXValueGetValue':
              return asyncNative((val, type, out) => {
                if (!isRecord(val) || !isRecord(out)) {
                  return 0;
                }
                if (type === 1) {
                  Reflect.set(out, 'x', numField(val, 'x'));
                  Reflect.set(out, 'y', numField(val, 'y'));
                } else {
                  Reflect.set(out, 'width', numField(val, 'width'));
                  Reflect.set(out, 'height', numField(val, 'height'));
                }
                return 1;
              });
            case 'CFGetTypeID':
              return asyncNative((ref) =>
                ref === titleRef
                  ? 10n
                  : ref === fsRef || ref === minRef
                    ? 20n
                    : 0n,
              );
            case 'CFStringGetTypeID':
              return asyncNative(() => 10n);
            case 'CFBooleanGetTypeID':
              return asyncNative(() => 20n);
            case 'CFBooleanGetValue':
              return asyncNative((ref) =>
                ref === minRef ? (minimized ? 1 : 0) : fullScreen ? 1 : 0,
              );
            case 'CFStringGetCString':
              return asyncNative((_str, buf) => {
                if (buf instanceof Uint8Array) {
                  const bytes = new TextEncoder().encode(titleRef.text);
                  buf.set(bytes, 0);
                  buf[bytes.length] = 0;
                }
                return 1;
              });
            case 'CFRelease':
              return asyncNative((ref) => {
                released.push(ref);
              });
            case 'CGEventSourceButtonState':
              return asyncNative(() => (leftDown ? 1 : 0));
            default:
              return asyncNative(() => 0);
          }
        },
      }),
    };

    const scheduled: (() => void)[] = [];
    const platform = macSizerPlatform({
      displayForBox: () => ({
        workArea: { left: 0, top: 25, width: 1512, height: 957 },
        scaleFactor: 2,
      }),
      hasPermission: () => true,
      requestPermission: () => true,
      native,
      timer: (fn) => {
        scheduled.push(fn);
        return () => undefined;
      },
    });

    const target = await platform.activeWindow();
    assert.ok(target !== undefined);
    assert.strictEqual(target.title, 'Safari');
    assert.deepStrictEqual(target.logical, { width: 800, height: 600 });
    assert.deepStrictEqual(target.physical, { width: 1600, height: 1200 });
    assert.strictEqual(target.scaleFactor, 2);

    assert.strictEqual(await platform.focusWindow('missing'), false);
    assert.strictEqual(await platform.focusWindow(target.id), true);
    assert.deepStrictEqual(focusEvents, [
      'app:321',
      'attr:AXFrontmost',
      'attr:AXMain',
      'action:AXRaise',
    ]);
    assert.ok(released.includes(appByPidRef));

    focusEvents.length = 0;
    focusedAppPid = 999;
    assert.strictEqual(await platform.focusWindow(target.id), false);
    assert.deepStrictEqual(focusEvents, []);
    focusedAppPid = process.pid;

    minimized = true;
    assert.strictEqual(await platform.focusWindow(target.id), false);
    assert.deepStrictEqual(focusEvents, []);
    minimized = false;

    targetGone = true;
    assert.strictEqual(await platform.focusWindow(target.id), false);
    assert.deepStrictEqual(focusEvents, []);
    targetGone = false;

    const res = await platform.resizeWindow(
      target.id,
      {
        physical: { width: 1920, height: 1080 },
        logical: { width: 960, height: 540 },
        scaleFactor: 2,
      },
      'physical',
    );
    assert.strictEqual(res, 'ok');
    assert.deepStrictEqual(setSizeCalls, [{ width: 960, height: 540 }]);
    assert.deepStrictEqual(setPosCalls[0], { x: 552, y: 400 });

    const events: ResizeEvent[] = [];
    const stop = platform.startResizeWatch((event) => events.push(event));

    const flush = async () => {
      const next = scheduled.shift();
      next?.();
      await new Promise((resolve) => setTimeout(resolve, 0));
    };

    leftDown = true;
    await flush();
    pos.x = 500;
    await flush();
    assert.strictEqual(events.length, 0);

    size.width = 1000;
    size.height = 620;
    await flush();
    assert.strictEqual(events.length, 1);
    assert.deepStrictEqual(events[0], {
      kind: 'resize',
      physical: { width: 2000, height: 1240 },
      logical: { width: 1000, height: 620 },
      scaleFactor: 2,
      anchorBox: { left: 500, top: 400, width: 1000, height: 620 },
      workArea: { left: 0, top: 25, width: 1512, height: 957 },
    });

    leftDown = false;
    await flush();
    assert.deepStrictEqual(events[1], { kind: 'end' });

    fullScreen = true;
    assert.strictEqual(
      await platform.resizeWindow(
        target.id,
        {
          physical: { width: 1280, height: 720 },
          logical: { width: 640, height: 360 },
          scaleFactor: 2,
        },
        'physical',
      ),
      'fullScreen',
    );

    stop();
    platform.close();
  });

  test('defers CFRelease of dragElement and cached attributes until in-flight native calls settle on stop and close', async () => {
    const structs = new Set<string>();
    const sysRef = { kind: 'sys' };
    const appRef = { kind: 'app' };
    const winRef = { kind: 'win' };
    const released: unknown[] = [];
    const attrs: unknown[] = [];
    let holdPosition = false;
    let positionGate: PromiseWithResolvers<void> | undefined;

    const native: MacSizerKoffi = {
      type: (name) => {
        if (structs.has(name)) {
          return name;
        }
        throw new Error('missing');
      },
      struct: (name) => {
        structs.add(name);
        return name;
      },
      load: () => ({
        func: (signature) => {
          const name = /\b(\w+)\(/.exec(signature)?.[1] ?? '';
          switch (name) {
            case 'AXUIElementCreateSystemWide':
              return asyncNative(() => sysRef);
            case 'CFStringCreateWithCString':
              return asyncNative((_alloc, str) => {
                const attr = { kind: 'attr', str };
                attrs.push(attr);
                return attr;
              });
            case 'AXUIElementCopyAttributeValue':
              return deferredAsyncNative((...args: unknown[]) => {
                const callback = args.pop();
                if (typeof callback !== 'function') {
                  return;
                }
                const [el, attr, out] = args;
                const attrName = attrNameOf(attr);
                const finish = () => {
                  if (!Array.isArray(out)) {
                    Reflect.apply(callback, undefined, [null, -1]);
                    return;
                  }
                  if (el === sysRef && attrName === 'AXFocusedApplication') {
                    out[0] = appRef;
                    Reflect.apply(callback, undefined, [null, 0]);
                    return;
                  }
                  if (el === appRef && attrName === 'AXFocusedWindow') {
                    out[0] = winRef;
                    Reflect.apply(callback, undefined, [null, 0]);
                    return;
                  }
                  if (el === winRef && attrName === 'AXPosition') {
                    out[0] = { kind: 'pos', x: 100, y: 100 };
                    Reflect.apply(callback, undefined, [null, 0]);
                    return;
                  }
                  if (el === winRef && attrName === 'AXSize') {
                    out[0] = { kind: 'size', width: 900, height: 600 };
                    Reflect.apply(callback, undefined, [null, 0]);
                    return;
                  }
                  Reflect.apply(callback, undefined, [null, -25212]);
                };
                if (
                  holdPosition &&
                  el === winRef &&
                  attrName === 'AXPosition'
                ) {
                  positionGate = Promise.withResolvers<void>();
                  void positionGate.promise.then(finish);
                } else {
                  finish();
                }
              });
            case 'AXUIElementGetPid':
              return asyncNative((_el, pidOut) => {
                if (pidOut instanceof Int32Array) {
                  pidOut[0] = 321;
                }
                return 0;
              });
            case 'AXValueGetValue':
              return asyncNative((val, type, out) => {
                if (!isRecord(val) || !isRecord(out)) {
                  return 0;
                }
                if (type === 1) {
                  Reflect.set(out, 'x', numField(val, 'x'));
                  Reflect.set(out, 'y', numField(val, 'y'));
                } else {
                  Reflect.set(out, 'width', numField(val, 'width'));
                  Reflect.set(out, 'height', numField(val, 'height'));
                }
                return 1;
              });
            case 'CFRelease':
              return asyncNative((cf) => {
                released.push(cf);
              });
            case 'CGEventSourceButtonState':
              return asyncNative(() => 1);
            default:
              return asyncNative(() => 0);
          }
        },
      }),
    };

    const scheduled: (() => void)[] = [];
    const events: ResizeEvent[] = [];
    const platform = macSizerPlatform({
      displayForBox: () => ({
        workArea: { left: 0, top: 25, width: 1512, height: 957 },
        scaleFactor: 2,
      }),
      hasPermission: () => true,
      requestPermission: () => true,
      native,
      timer: (fn) => {
        scheduled.push(fn);
        return () => undefined;
      },
    });

    const stop = platform.startResizeWatch((event) => events.push(event));
    scheduled.shift()?.();
    await new Promise((resolve) => setTimeout(resolve, 0));

    holdPosition = true;
    scheduled.shift()?.();
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.ok(positionGate !== undefined);

    stop();
    platform.close();
    assert.strictEqual(released.includes(winRef), false);
    assert.strictEqual(
      attrs.some((attr) => released.includes(attr)),
      false,
    );

    positionGate.resolve();
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.strictEqual(released.includes(winRef), true);
    assert.strictEqual(
      attrs.every((attr) => released.includes(attr)),
      true,
    );
    assert.deepStrictEqual(events, []);
  });

  test('releases AXUIElementRef when activeWindow throws and when close() is called directly during an idle resize watch', async () => {
    const structs = new Set<string>();
    const sysRef = { kind: 'sys' };
    const appRef = { kind: 'app' };
    const winRef = { kind: 'win' };
    const released: unknown[] = [];
    let failDisplay = true;

    const native: MacSizerKoffi = {
      type: (name) => {
        if (structs.has(name)) {
          return name;
        }
        throw new Error('missing');
      },
      struct: (name) => {
        structs.add(name);
        return name;
      },
      load: () => ({
        func: (signature) => {
          const name = /\b(\w+)\(/.exec(signature)?.[1] ?? '';
          switch (name) {
            case 'AXUIElementCreateSystemWide':
              return asyncNative(() => sysRef);
            case 'CFStringCreateWithCString':
              return asyncNative((_alloc, str) => ({ kind: 'attr', str }));
            case 'AXUIElementCopyAttributeValue':
              return asyncNative((el, attr, out) => {
                if (!Array.isArray(out)) {
                  return -1;
                }
                const attrName = attrNameOf(attr);
                if (el === sysRef && attrName === 'AXFocusedApplication') {
                  out[0] = appRef;
                  return 0;
                }
                if (el === appRef && attrName === 'AXFocusedWindow') {
                  out[0] = winRef;
                  return 0;
                }
                if (el === winRef && attrName === 'AXPosition') {
                  out[0] = { kind: 'pos', x: 100, y: 100 };
                  return 0;
                }
                if (el === winRef && attrName === 'AXSize') {
                  out[0] = { kind: 'size', width: 900, height: 600 };
                  return 0;
                }
                return -25212;
              });
            case 'AXUIElementGetPid':
              return asyncNative((_el, pidOut) => {
                if (pidOut instanceof Int32Array) {
                  pidOut[0] = 321;
                }
                return 0;
              });
            case 'AXValueGetValue':
              return asyncNative((val, type, out) => {
                if (!isRecord(val) || !isRecord(out)) {
                  return 0;
                }
                if (type === 1) {
                  Reflect.set(out, 'x', numField(val, 'x'));
                  Reflect.set(out, 'y', numField(val, 'y'));
                } else {
                  Reflect.set(out, 'width', numField(val, 'width'));
                  Reflect.set(out, 'height', numField(val, 'height'));
                }
                return 1;
              });
            case 'CFRelease':
              return asyncNative((cf) => {
                released.push(cf);
              });
            case 'CGEventSourceButtonState':
              return asyncNative(() => 1);
            default:
              return asyncNative(() => 0);
          }
        },
      }),
    };

    const scheduled: (() => void)[] = [];
    let cancelled = 0;
    const platform = macSizerPlatform({
      displayForBox: () => {
        if (failDisplay) {
          throw new Error('display gone');
        }
        return {
          workArea: { left: 0, top: 25, width: 1512, height: 957 },
          scaleFactor: 2,
        };
      },
      hasPermission: () => true,
      requestPermission: () => true,
      native,
      timer: (fn) => {
        scheduled.push(fn);
        return () => {
          cancelled += 1;
        };
      },
    });

    await assert.rejects(() => platform.activeWindow(), /display gone/);
    assert.strictEqual(released.includes(winRef), true);

    released.length = 0;
    failDisplay = false;
    platform.startResizeWatch(() => undefined);
    scheduled.shift()?.();
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.strictEqual(released.includes(winRef), false);

    platform.close();
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.strictEqual(released.includes(winRef), true);
    assert.ok(cancelled >= 1);
  });
});
