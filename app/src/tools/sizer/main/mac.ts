import koffi from 'koffi';
import {
  defineStructOnce,
  type StructRegistry,
} from '../../../lib/main/koffiDefinitions';
import { called, type Native } from '../../../lib/main/nativeCalls';
import { realTimer, type Timer } from '../../../lib/main/timer';
import type { Box, Point, Size } from '../../../lib/shared/geometry';
import { propertyOf } from '../../../lib/shared/objects';
import { clampedWindowOrigin, metricsFromLogical } from '../shared/geometry';
import type { ResizeEvent, SizerPlatform } from './tool';

const applicationServicesFramework =
  '/System/Library/Frameworks/ApplicationServices.framework/ApplicationServices';
const coreFoundationFramework =
  '/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation';
const coreGraphicsFramework =
  '/System/Library/Frameworks/CoreGraphics.framework/CoreGraphics';

const kCFStringEncodingUTF8 = 0x0800_0100;
const kAXValueCGPointType = 1;
const kAXValueCGSizeType = 2;
const kCGEventSourceStateCombinedSessionState = 0;
const kCGMouseButtonLeft = 0;
const idlePollMs = 100;
const dragPollMs = 33;
const maxTrackedMacWindows = 16;

const pointType = 'SizerMacPoint';
const sizeType = 'SizerMacSize';

type MacNative = Pick<Native, 'async'> & ((...args: unknown[]) => unknown);

export interface MacSizerKoffi extends StructRegistry {
  readonly load: (name: string) => {
    readonly func: (signature: string) => MacNative;
  };
}

interface MacBindings {
  readonly createSystemWide: MacNative;
  readonly copyAttribute: MacNative;
  readonly setAttribute: MacNative;
  readonly getPid: MacNative;
  readonly axValueCreatePoint: MacNative;
  readonly axValueCreateSize: MacNative;
  readonly axValueGetPoint: MacNative;
  readonly axValueGetSize: MacNative;
  readonly cfStringCreate: MacNative;
  readonly cfStringGetCString: MacNative;
  readonly cfStringTypeId: MacNative;
  readonly cfBooleanValue: MacNative;
  readonly cfBooleanTypeId: MacNative;
  readonly cfGetTypeId: MacNative;
  readonly cfRelease: MacNative;
  readonly buttonState: MacNative;
}

const bindingsCache = new WeakMap<MacSizerKoffi, MacBindings>();

function bindingsFor(native: MacSizerKoffi): MacBindings {
  let loaded = bindingsCache.get(native);
  if (loaded === undefined) {
    defineStructOnce(native, pointType, { x: 'double', y: 'double' });
    defineStructOnce(native, sizeType, { width: 'double', height: 'double' });
    const appServices = native.load(applicationServicesFramework);
    const coreFoundation = native.load(coreFoundationFramework);
    const coreGraphics = native.load(coreGraphicsFramework);
    loaded = {
      createSystemWide: appServices.func('void *AXUIElementCreateSystemWide()'),
      copyAttribute: appServices.func(
        'int32_t AXUIElementCopyAttributeValue(void *element, void *attribute, _Out_ void **value)',
      ),
      setAttribute: appServices.func(
        'int32_t AXUIElementSetAttributeValue(void *element, void *attribute, void *value)',
      ),
      getPid: appServices.func(
        'int32_t AXUIElementGetPid(void *element, _Out_ int32_t *pid)',
      ),
      axValueCreatePoint: appServices.func(
        `void *AXValueCreate(int32_t type, const ${pointType} *value)`,
      ),
      axValueCreateSize: appServices.func(
        `void *AXValueCreate(int32_t type, const ${sizeType} *value)`,
      ),
      axValueGetPoint: appServices.func(
        `uint8_t AXValueGetValue(void *value, int32_t type, _Out_ ${pointType} *outValue)`,
      ),
      axValueGetSize: appServices.func(
        `uint8_t AXValueGetValue(void *value, int32_t type, _Out_ ${sizeType} *outValue)`,
      ),
      cfStringCreate: coreFoundation.func(
        'void *CFStringCreateWithCString(void *alloc, const char *str, uint32_t encoding)',
      ),
      cfStringGetCString: coreFoundation.func(
        'uint8_t CFStringGetCString(void *str, _Out_ uint8_t *buffer, intptr_t bufferSize, uint32_t encoding)',
      ),
      cfStringTypeId: coreFoundation.func('uintptr_t CFStringGetTypeID()'),
      cfBooleanValue: coreFoundation.func(
        'uint8_t CFBooleanGetValue(void *boolRef)',
      ),
      cfBooleanTypeId: coreFoundation.func('uintptr_t CFBooleanGetTypeID()'),
      cfGetTypeId: coreFoundation.func('uintptr_t CFGetTypeID(void *cf)'),
      cfRelease: coreFoundation.func('void CFRelease(void *cf)'),
      buttonState: coreGraphics.func(
        'uint8_t CGEventSourceButtonState(int32_t stateId, uint32_t button)',
      ),
    };
    bindingsCache.set(native, loaded);
  }
  return loaded;
}

function pointOf(value: unknown): Point | undefined {
  const x = propertyOf(value, 'x');
  const y = propertyOf(value, 'y');
  return typeof x === 'number' &&
    typeof y === 'number' &&
    Number.isFinite(x) &&
    Number.isFinite(y)
    ? { x, y }
    : undefined;
}

function sizeOf(value: unknown): Size | undefined {
  const width = propertyOf(value, 'width');
  const height = propertyOf(value, 'height');
  return typeof width === 'number' &&
    typeof height === 'number' &&
    Number.isFinite(width) &&
    Number.isFinite(height)
    ? { width, height }
    : undefined;
}

export interface MacDisplayInfo {
  readonly workArea: Box;
  readonly scaleFactor: number;
}

export interface MacSizerPlatform extends SizerPlatform {
  readonly close: () => void;
}

interface FocusedMacWindow {
  readonly element: unknown;
  readonly pid: number;
  readonly box: Box;
  readonly title: string;
  readonly fullScreen: boolean;
}

export function macSizerPlatform({
  displayForBox,
  isOwnOverlay,
  hasPermission,
  requestPermission,
  native = koffi,
  timer = realTimer,
}: {
  readonly displayForBox: (box: Box) => MacDisplayInfo;
  readonly isOwnOverlay?: (pid: number, box: Box) => boolean;
  readonly hasPermission: () => boolean;
  readonly requestPermission: () => boolean;
  readonly native?: MacSizerKoffi;
  readonly timer?: Timer;
}): MacSizerPlatform {
  const bindings = bindingsFor(native);
  const attrCache = new Map<string, unknown>();
  const retained = new Map<string, unknown>();
  let nextToken = 0;
  let closed = false;
  let activeOps = 0;

  const flushClosed = (): void => {
    if (!closed || activeOps > 0) {
      return;
    }
    for (const el of retained.values()) {
      void release(el);
    }
    retained.clear();
    for (const attr of attrCache.values()) {
      void release(attr);
    }
    attrCache.clear();
  };

  const withOp = async <T>(run: () => Promise<T>): Promise<T> => {
    activeOps += 1;
    try {
      return await run();
    } finally {
      activeOps -= 1;
      flushClosed();
    }
  };

  const attrFor = (name: string): unknown => {
    let ref = attrCache.get(name);
    if (ref === undefined) {
      ref = bindings.cfStringCreate(null, name, kCFStringEncodingUTF8);
      if (ref !== null && ref !== undefined) {
        attrCache.set(name, ref);
      }
    }
    return ref;
  };

  const release = async (ref: unknown): Promise<void> => {
    if (ref !== null && ref !== undefined) {
      await called(bindings.cfRelease, ref);
    }
  };

  const copyAttr = async (element: unknown, name: string): Promise<unknown> => {
    const attr = attrFor(name);
    if (attr === undefined) {
      return undefined;
    }
    const out: unknown[] = [null];
    const err = Number(
      await called(bindings.copyAttribute, element, attr, out),
    );
    return err === 0 && out[0] !== null && out[0] !== undefined
      ? out[0]
      : undefined;
  };

  const readPoint = async (element: unknown): Promise<Point | undefined> => {
    const val = await copyAttr(element, 'AXPosition');
    if (val === undefined) {
      return undefined;
    }
    try {
      const point = { x: 0, y: 0 };
      const ok =
        Number(
          await called(
            bindings.axValueGetPoint,
            val,
            kAXValueCGPointType,
            point,
          ),
        ) !== 0;
      return ok ? pointOf(point) : undefined;
    } finally {
      await release(val);
    }
  };

  const readSize = async (element: unknown): Promise<Size | undefined> => {
    const val = await copyAttr(element, 'AXSize');
    if (val === undefined) {
      return undefined;
    }
    try {
      const size = { width: 0, height: 0 };
      const ok =
        Number(
          await called(bindings.axValueGetSize, val, kAXValueCGSizeType, size),
        ) !== 0;
      return ok ? sizeOf(size) : undefined;
    } finally {
      await release(val);
    }
  };

  const readTitle = async (element: unknown): Promise<string> => {
    const val = await copyAttr(element, 'AXTitle');
    if (val === undefined) {
      return '';
    }
    try {
      const typeId = await called(bindings.cfGetTypeId, val);
      const stringType = await called(bindings.cfStringTypeId);
      if (typeId !== stringType) {
        return '';
      }
      const buffer = new Uint8Array(512);
      const ok =
        Number(
          await called(
            bindings.cfStringGetCString,
            val,
            buffer,
            buffer.length,
            kCFStringEncodingUTF8,
          ),
        ) !== 0;
      if (!ok) {
        return '';
      }
      const zero = buffer.indexOf(0);
      return new TextDecoder().decode(
        zero === -1 ? buffer : buffer.subarray(0, zero),
      );
    } finally {
      await release(val);
    }
  };

  const readFullScreen = async (element: unknown): Promise<boolean> => {
    const val = await copyAttr(element, 'AXFullScreen');
    if (val === undefined) {
      return false;
    }
    try {
      const typeId = await called(bindings.cfGetTypeId, val);
      const boolType = await called(bindings.cfBooleanTypeId);
      return (
        typeId === boolType &&
        Number(await called(bindings.cfBooleanValue, val)) !== 0
      );
    } finally {
      await release(val);
    }
  };

  const readPid = async (element: unknown): Promise<number> => {
    const pidOut = new Int32Array(1);
    const err = Number(await called(bindings.getPid, element, pidOut));
    return err === 0 ? (pidOut[0] ?? 0) : 0;
  };

  const readFocusedWindow = async (
    includeTitle: boolean,
  ): Promise<FocusedMacWindow | undefined> => {
    const systemWide = await called(bindings.createSystemWide);
    if (systemWide === null || systemWide === undefined) {
      return undefined;
    }
    let appEl: unknown;
    let winEl: unknown;
    try {
      appEl = await copyAttr(systemWide, 'AXFocusedApplication');
      if (appEl === undefined) {
        return undefined;
      }
      winEl =
        (await copyAttr(appEl, 'AXFocusedWindow')) ??
        (await copyAttr(appEl, 'AXMainWindow'));
      if (winEl === undefined) {
        return undefined;
      }
      const [pos, size, pid, fullScreen, title] = await Promise.all([
        readPoint(winEl),
        readSize(winEl),
        readPid(winEl),
        readFullScreen(winEl),
        includeTitle ? readTitle(winEl) : Promise.resolve(''),
      ]);
      if (
        pos === undefined ||
        size === undefined ||
        size.width < 1 ||
        size.height < 1
      ) {
        await release(winEl);
        return undefined;
      }
      const box: Box = {
        left: Math.round(pos.x),
        top: Math.round(pos.y),
        width: Math.max(1, Math.round(size.width)),
        height: Math.max(1, Math.round(size.height)),
      };
      if (isOwnOverlay?.(pid, box) === true) {
        await release(winEl);
        return undefined;
      }
      return { element: winEl, pid, box, title, fullScreen };
    } finally {
      await release(appEl);
      await release(systemWide);
    }
  };

  const setPoint = async (element: unknown, point: Point): Promise<boolean> => {
    const attr = attrFor('AXPosition');
    if (attr === undefined) {
      return false;
    }
    const axVal = await called(
      bindings.axValueCreatePoint,
      kAXValueCGPointType,
      point,
    );
    if (axVal === null || axVal === undefined) {
      return false;
    }
    try {
      return (
        Number(await called(bindings.setAttribute, element, attr, axVal)) === 0
      );
    } finally {
      await release(axVal);
    }
  };

  const setSize = async (element: unknown, size: Size): Promise<boolean> => {
    const attr = attrFor('AXSize');
    if (attr === undefined) {
      return false;
    }
    const axVal = await called(
      bindings.axValueCreateSize,
      kAXValueCGSizeType,
      size,
    );
    if (axVal === null || axVal === undefined) {
      return false;
    }
    try {
      return (
        Number(await called(bindings.setAttribute, element, attr, axVal)) === 0
      );
    } finally {
      await release(axVal);
    }
  };

  const storeRetained = (element: unknown): string => {
    const id = `mac-${++nextToken}`;
    retained.set(id, element);
    while (retained.size > maxTrackedMacWindows) {
      const oldest = retained.keys().next().value;
      if (oldest === undefined) {
        break;
      }
      const oldEl = retained.get(oldest);
      retained.delete(oldest);
      void release(oldEl);
    }
    return id;
  };

  return {
    hasPermission,
    requestPermission,
    activeWindow: async () => {
      if (closed || !hasPermission()) {
        return undefined;
      }
      return withOp(async () => {
        const focused = await readFocusedWindow(true);
        if (focused === undefined) {
          return undefined;
        }
        if (closed) {
          await release(focused.element);
          return undefined;
        }
        const display = displayForBox(focused.box);
        const metrics = metricsFromLogical(
          { width: focused.box.width, height: focused.box.height },
          display.scaleFactor,
        );
        const workAreaPhysical: Box = {
          left: Math.round(display.workArea.left * display.scaleFactor),
          top: Math.round(display.workArea.top * display.scaleFactor),
          width: Math.max(
            1,
            Math.round(display.workArea.width * display.scaleFactor),
          ),
          height: Math.max(
            1,
            Math.round(display.workArea.height * display.scaleFactor),
          ),
        };
        const id = storeRetained(focused.element);
        return {
          id,
          title: focused.title,
          physical: metrics.physical,
          logical: metrics.logical,
          scaleFactor: metrics.scaleFactor,
          workAreaPhysical,
          workAreaLogical: display.workArea,
          ...(focused.fullScreen && { fullScreen: true }),
        };
      });
    },
    resizeWindow: async (id, target) => {
      if (closed || !hasPermission()) {
        return 'failed';
      }
      return withOp(async () => {
        const element = retained.get(id);
        if (element === undefined) {
          return 'gone';
        }
        const [pos, size, fullScreen] = await Promise.all([
          readPoint(element),
          readSize(element),
          readFullScreen(element),
        ]);
        if (pos === undefined || size === undefined) {
          return 'gone';
        }
        if (fullScreen) {
          return 'fullScreen';
        }
        const currentBox: Box = {
          left: Math.round(pos.x),
          top: Math.round(pos.y),
          width: Math.max(1, Math.round(size.width)),
          height: Math.max(1, Math.round(size.height)),
        };
        const display = displayForBox(currentBox);
        const origin = clampedWindowOrigin(
          { x: currentBox.left, y: currentBox.top },
          target.logical,
          display.workArea,
        );
        const moved =
          origin.x !== currentBox.left || origin.y !== currentBox.top;
        if (moved) {
          await setPoint(element, origin);
        }
        const sized = await setSize(element, target.logical);
        if (!sized) {
          return 'failed';
        }
        if (moved) {
          await setPoint(element, origin);
        }
        return 'ok';
      });
    },
    startResizeWatch: (onEvent: (event: ResizeEvent) => void) => {
      let stopped = false;
      let cancel: (() => void) | undefined;
      let inFlight = false;
      let dragPid: number | undefined;
      let dragElement: unknown;
      let startWidth = 0;
      let startHeight = 0;
      let dragShown = false;
      let lastKey = '';

      const clearDrag = async (): Promise<void> => {
        const old = dragElement;
        dragElement = undefined;
        dragPid = undefined;
        lastKey = '';
        if (dragShown) {
          dragShown = false;
          if (!stopped && !closed) {
            onEvent({ kind: 'end' });
          }
        }
        await release(old);
      };

      const schedule = (delayMs: number): void => {
        if (stopped || closed) {
          return;
        }
        cancel = timer(() => {
          cancel = undefined;
          void tick().catch(() => undefined);
        }, delayMs);
      };

      const tick = async (): Promise<void> => {
        if (stopped || closed || inFlight) {
          return;
        }
        inFlight = true;
        let nextDelay = idlePollMs;
        try {
          await withOp(async () => {
            try {
              if (!hasPermission()) {
                await clearDrag();
                return;
              }
              const down =
                Number(
                  await called(
                    bindings.buttonState,
                    kCGEventSourceStateCombinedSessionState,
                    kCGMouseButtonLeft,
                  ),
                ) !== 0;
              if (!down) {
                await clearDrag();
                return;
              }
              nextDelay = dragPollMs;
              if (dragElement === undefined) {
                const focused = await readFocusedWindow(false);
                if (stopped || closed) {
                  await release(focused?.element);
                  return;
                }
                if (focused === undefined || focused.fullScreen) {
                  await release(focused?.element);
                  return;
                }
                dragElement = focused.element;
                dragPid = focused.pid;
                startWidth = focused.box.width;
                startHeight = focused.box.height;
                dragShown = false;
                lastKey = '';
                return;
              }
              const [pos, size] = await Promise.all([
                readPoint(dragElement),
                readSize(dragElement),
              ]);
              if (stopped || closed) {
                return;
              }
              if (pos === undefined || size === undefined) {
                await clearDrag();
                return;
              }
              const box: Box = {
                left: Math.round(pos.x),
                top: Math.round(pos.y),
                width: Math.max(1, Math.round(size.width)),
                height: Math.max(1, Math.round(size.height)),
              };
              if (
                dragPid !== undefined &&
                isOwnOverlay?.(dragPid, box) === true
              ) {
                await clearDrag();
                return;
              }
              if (
                !dragShown &&
                box.width === startWidth &&
                box.height === startHeight
              ) {
                return;
              }
              dragShown = true;
              const display = displayForBox(box);
              const key = `${box.left},${box.top},${box.width},${box.height},${display.scaleFactor}`;
              if (key === lastKey) {
                return;
              }
              lastKey = key;
              const metrics = metricsFromLogical(
                { width: box.width, height: box.height },
                display.scaleFactor,
              );
              onEvent({
                kind: 'resize',
                physical: metrics.physical,
                logical: metrics.logical,
                scaleFactor: metrics.scaleFactor,
                anchorBox: box,
                workArea: display.workArea,
              });
            } finally {
              if (stopped || closed) {
                await clearDrag();
              }
            }
          });
        } finally {
          inFlight = false;
          schedule(nextDelay);
        }
      };

      schedule(idlePollMs);
      return () => {
        stopped = true;
        cancel?.();
        cancel = undefined;
        if (!inFlight) {
          void clearDrag().catch(() => undefined);
        }
      };
    },
    close: () => {
      closed = true;
      flushClosed();
    },
  };
}
