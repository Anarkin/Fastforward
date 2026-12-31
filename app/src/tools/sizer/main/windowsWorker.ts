import {
  parentPort,
  receiveMessageOnPort,
  workerData,
  type MessagePort,
} from 'node:worker_threads';
import { definitionsIn, type Koffi } from '../../../lib/main/koffiDefinitions';
import { loadKoffi } from '../../../lib/main/unpacked';
import type { Box, Size } from '../../../lib/shared/geometry';
import { ownPropertyOf } from '../../../lib/shared/objects';
import {
  clampedWindowOrigin,
  metricsFromPhysical,
  restoredResizeTarget,
} from '../shared/geometry';
import type { ResizeResult, WindowTarget } from './tool';
import {
  sizerWorkerCloseAt,
  sizerWorkerCloseCode,
  sizerWorkerThreadIdAt,
  sizerWorkerWakeCode,
  windowsSizerAskOf,
  type WindowsSizerAnswer,
} from './windowsProtocol';

const gaRoot = 2;
const dwmExtendedFrameBounds = 9;
const monitorNearest = 2;
const mdtEffectiveDpi = 0;
const gwlStyle = -16;
const wsCaption = 0x00c0_0000;
const swRestore = 9;
const swpNoZOrder = 0x0004;
const swpNoActivate = 0x0010;
const winErrorAccessDenied = 5;
const winEventOutOfContext = 0x0000;
const eventMoveSizeStart = 0x000a;
const eventMoveSizeEnd = 0x000b;
const eventObjectLocationChange = 0x800b;
const objIdWindow = 0;
const childIdSelf = 0;
const pmNoRemove = 0x0000;
const maxTrackedHandles = 16;
const resizePasses = 3;
const maxBorderInset = 64;

const ignoredWindowClasses = new Set([
  'Progman',
  'WorkerW',
  'Shell_TrayWnd',
  'Shell_SecondaryTrayWnd',
]);

interface WinRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

interface FrameGeometry {
  readonly outer: WinRect;
  readonly visible: WinRect;
  readonly monitor: Box;
  readonly workArea: Box;
  readonly scaleFactor: number;
}

function send(port: MessagePort, answer: WindowsSizerAnswer): void {
  port.postMessage(answer);
}

function rectWidth(rect: WinRect): number {
  return Math.max(1, rect.right - rect.left);
}

function rectHeight(rect: WinRect): number {
  return Math.max(1, rect.bottom - rect.top);
}

function rectToBox(rect: WinRect): Box {
  return {
    left: rect.left,
    top: rect.top,
    width: rectWidth(rect),
    height: rectHeight(rect),
  };
}

function decodeUtf16Z(buffer: Uint16Array, length: number): string {
  const slice = buffer.subarray(0, Math.max(0, length));
  return String.fromCharCode(...slice);
}

function clampBorder(value: number): number {
  return Math.max(0, Math.min(maxBorderInset, value));
}

function runWorker(
  port: MessagePort,
  koffi: Koffi,
  shared: SharedArrayBuffer,
): void {
  const { structOnce, protoOnce } = definitionsIn(koffi);
  const flags = new Int32Array(shared);
  const threads = new Uint32Array(shared);
  const user32 = koffi.load('user32.dll');
  const kernel32 = koffi.load('kernel32.dll');
  const dwmapi = koffi.load('dwmapi.dll');
  const shcore = (() => {
    try {
      return koffi.load('shcore.dll');
    } catch {
      return undefined;
    }
  })();

  const rectStruct = structOnce('SizerWinRect', {
    left: 'int32_t',
    top: 'int32_t',
    right: 'int32_t',
    bottom: 'int32_t',
  });
  const pointStruct = structOnce('SizerWinPoint', {
    x: 'int32_t',
    y: 'int32_t',
  });
  const monitorInfoStruct = structOnce('SizerWinMonitorInfo', {
    cbSize: 'uint32_t',
    rcMonitor: rectStruct,
    rcWork: rectStruct,
    dwFlags: 'uint32_t',
  });
  const msgStruct = structOnce('SizerWinMessage', {
    hwnd: 'void *',
    code: 'uint32_t',
    wParam: 'uintptr_t',
    lParam: 'intptr_t',
    time: 'uint32_t',
    pt: pointStruct,
    lPrivate: 'uint32_t',
  });
  const winEventProto = protoOnce(
    'void __stdcall SizerWinEventProc(void *hook, uint32_t event, void *hwnd, int32_t idObject, int32_t idChild, uint32_t eventThread, uint32_t eventTime)',
  );

  const monitorInfoBytes = koffi.sizeof(monitorInfoStruct);
  const rectBytes = koffi.sizeof(rectStruct);

  const getCurrentThreadId = kernel32.func('uint32_t GetCurrentThreadId()');
  const setLastError = kernel32.func('void SetLastError(uint32_t code)');
  const getLastError = kernel32.func('uint32_t GetLastError()');
  const peekMessage = user32.func(
    `int PeekMessageW(_Out_ ${msgStruct.name} *message, void *window, uint32_t first, uint32_t last, uint32_t remove)`,
  );
  const getMessage = user32.func(
    `int GetMessageW(_Out_ ${msgStruct.name} *message, void *window, uint32_t first, uint32_t last)`,
  );
  const dispatchMessage = user32.func(
    `intptr_t DispatchMessageW(const ${msgStruct.name} *message)`,
  );
  const getForegroundWindow = user32.func('void *GetForegroundWindow()');
  const setForegroundWindow = user32.func(
    'int SetForegroundWindow(void *hwnd)',
  );
  const getAncestor = user32.func(
    'void *GetAncestor(void *hwnd, uint32_t flags)',
  );
  const isWindow = user32.func('int IsWindow(void *hwnd)');
  const isWindowVisible = user32.func('int IsWindowVisible(void *hwnd)');
  const isIconic = user32.func('int IsIconic(void *hwnd)');
  const isZoomed = user32.func('int IsZoomed(void *hwnd)');
  const isWindowArranged = (() => {
    try {
      return user32.func('int IsWindowArranged(void *hwnd)');
    } catch {
      return undefined;
    }
  })();
  const getWindowLong = user32.func(
    'int32_t GetWindowLongW(void *hwnd, int index)',
  );
  const getWindowText = user32.func(
    'int GetWindowTextW(void *hwnd, _Out_ uint16_t *buffer, int maxCount)',
  );
  const getClassName = user32.func(
    'int GetClassNameW(void *hwnd, _Out_ uint16_t *buffer, int maxCount)',
  );
  const getWindowRect = user32.func(
    `int GetWindowRect(void *hwnd, _Out_ ${rectStruct.name} *rect)`,
  );
  const dwmGetWindowAttribute = dwmapi.func(
    `int32_t DwmGetWindowAttribute(void *hwnd, uint32_t attr, _Out_ ${rectStruct.name} *rect, uint32_t size)`,
  );
  const monitorFromWindow = user32.func(
    'void *MonitorFromWindow(void *hwnd, uint32_t flags)',
  );
  const getMonitorInfo = user32.func(
    `int GetMonitorInfoW(void *monitor, _Inout_ ${monitorInfoStruct.name} *info)`,
  );
  const getDpiForMonitor = (() => {
    try {
      return shcore?.func(
        'int32_t GetDpiForMonitor(void *monitor, int dpiType, _Out_ uint32_t *dpiX, _Out_ uint32_t *dpiY)',
      );
    } catch {
      return undefined;
    }
  })();
  const getDpiForWindow = (() => {
    try {
      return user32.func('uint32_t GetDpiForWindow(void *hwnd)');
    } catch {
      return undefined;
    }
  })();
  const showWindow = user32.func('int ShowWindow(void *hwnd, int cmdShow)');
  const setWindowPos = user32.func(
    'int SetWindowPos(void *hwnd, void *after, int x, int y, int width, int height, uint32_t flags)',
  );
  const setWinEventHook = user32.func(
    `void *SetWinEventHook(uint32_t eventMin, uint32_t eventMax, void *module, ${winEventProto.name} *proc, uint32_t processId, uint32_t threadId, uint32_t flags)`,
  );
  const unhookWinEvent = user32.func('int UnhookWinEvent(void *hook)');

  const textBuffer = new Uint16Array(256);
  const dpiXOut = new Uint32Array(1);
  const dpiYOut = new Uint32Array(1);
  const excludedHandles = new Set<string>();
  const trackedHandles = new Map<string, unknown>();

  const closing = () => Atomics.load(flags, sizerWorkerCloseAt) !== 0;

  const handleKeyOf = (hwnd: unknown): string | undefined => {
    if (hwnd === null || hwnd === undefined) {
      return undefined;
    }
    const addr = koffi.address(hwnd);
    return addr === 0n ? undefined : addr.toString();
  };

  const rememberHandle = (hwnd: unknown): string | undefined => {
    const key = handleKeyOf(hwnd);
    if (key === undefined) {
      return undefined;
    }
    trackedHandles.delete(key);
    trackedHandles.set(key, hwnd);
    while (trackedHandles.size > maxTrackedHandles) {
      const oldest = trackedHandles.keys().next().value;
      if (oldest === undefined) {
        break;
      }
      trackedHandles.delete(oldest);
    }
    return key;
  };

  const classNameOf = (hwnd: unknown): string => {
    const count = Number(getClassName(hwnd, textBuffer, textBuffer.length));
    return count > 0 ? decodeUtf16Z(textBuffer, count) : '';
  };

  const titleOf = (hwnd: unknown): string => {
    const count = Number(getWindowText(hwnd, textBuffer, textBuffer.length));
    return count > 0 ? decodeUtf16Z(textBuffer, count) : '';
  };

  const readGeometry = (hwnd: unknown): FrameGeometry | undefined => {
    const outer: WinRect = { left: 0, top: 0, right: 0, bottom: 0 };
    if (Number(getWindowRect(hwnd, outer)) === 0) {
      return undefined;
    }
    const visible: WinRect = { ...outer };
    if (
      Number(
        dwmGetWindowAttribute(hwnd, dwmExtendedFrameBounds, visible, rectBytes),
      ) !== 0
    ) {
      visible.left = outer.left;
      visible.top = outer.top;
      visible.right = outer.right;
      visible.bottom = outer.bottom;
    }
    const monitorHandle: unknown = monitorFromWindow(hwnd, monitorNearest);
    let monitor = rectToBox(visible);
    let workArea = monitor;
    let dpi = 96;
    if (monitorHandle !== null && monitorHandle !== undefined) {
      const info = {
        cbSize: monitorInfoBytes,
        rcMonitor: { left: 0, top: 0, right: 0, bottom: 0 },
        rcWork: { left: 0, top: 0, right: 0, bottom: 0 },
        dwFlags: 0,
      };
      if (Number(getMonitorInfo(monitorHandle, info)) !== 0) {
        monitor = rectToBox(info.rcMonitor);
        workArea = rectToBox(info.rcWork);
      }
      if (
        getDpiForMonitor !== undefined &&
        Number(
          getDpiForMonitor(monitorHandle, mdtEffectiveDpi, dpiXOut, dpiYOut),
        ) === 0 &&
        (dpiXOut[0] ?? 0) > 0
      ) {
        dpi = dpiXOut[0] ?? 96;
      } else if (getDpiForWindow !== undefined) {
        const winDpi = Number(getDpiForWindow(hwnd));
        if (winDpi > 0) {
          dpi = winDpi;
        }
      }
    }
    return {
      outer,
      visible,
      monitor,
      workArea,
      scaleFactor: dpi / 96,
    };
  };

  const isFullScreenWindow = (
    hwnd: unknown,
    geometry: FrameGeometry,
  ): boolean => {
    if (Number(isZoomed(hwnd)) !== 0) {
      return false;
    }
    const style = Number(getWindowLong(hwnd, gwlStyle));
    if ((style & wsCaption) === wsCaption) {
      return false;
    }
    const { visible, monitor } = geometry;
    return (
      visible.left <= monitor.left &&
      visible.top <= monitor.top &&
      visible.right >= monitor.left + monitor.width &&
      visible.bottom >= monitor.top + monitor.height
    );
  };

  const inspectActive = (): WindowTarget | undefined => {
    const raw: unknown = getForegroundWindow();
    if (raw === null || raw === undefined) {
      return undefined;
    }
    const root: unknown = getAncestor(raw, gaRoot) ?? raw;
    const key = handleKeyOf(root);
    if (
      key === undefined ||
      excludedHandles.has(key) ||
      Number(isWindowVisible(root)) === 0 ||
      Number(isIconic(root)) !== 0 ||
      ignoredWindowClasses.has(classNameOf(root))
    ) {
      return undefined;
    }
    const geometry = readGeometry(root);
    if (geometry === undefined) {
      return undefined;
    }
    const trackedKey = rememberHandle(root);
    if (trackedKey === undefined) {
      return undefined;
    }
    const metrics = metricsFromPhysical(
      {
        width: rectWidth(geometry.visible),
        height: rectHeight(geometry.visible),
      },
      geometry.scaleFactor,
    );
    const workAreaLogical: Box = {
      left: Math.round(geometry.workArea.left / geometry.scaleFactor),
      top: Math.round(geometry.workArea.top / geometry.scaleFactor),
      width: Math.max(
        1,
        Math.round(geometry.workArea.width / geometry.scaleFactor),
      ),
      height: Math.max(
        1,
        Math.round(geometry.workArea.height / geometry.scaleFactor),
      ),
    };
    return {
      id: trackedKey,
      title: titleOf(root),
      physical: metrics.physical,
      logical: metrics.logical,
      scaleFactor: metrics.scaleFactor,
      workAreaPhysical: geometry.workArea,
      workAreaLogical,
      ...(isFullScreenWindow(root, geometry) && { fullScreen: true }),
    };
  };

  const focusTarget = (handleId: string): boolean => {
    const hwnd = trackedHandles.get(handleId);
    if (
      hwnd === undefined ||
      Number(isWindow(hwnd)) === 0 ||
      Number(isWindowVisible(hwnd)) === 0 ||
      Number(isIconic(hwnd)) !== 0
    ) {
      return false;
    }
    const fg: unknown = getForegroundWindow();
    const fgRoot: unknown =
      fg === null || fg === undefined ? null : (getAncestor(fg, gaRoot) ?? fg);
    const fgKey = handleKeyOf(fgRoot);
    if (fgKey === handleId) {
      return true;
    }
    if (fgKey !== undefined && !excludedHandles.has(fgKey)) {
      return false;
    }
    return Number(setForegroundWindow(hwnd)) !== 0;
  };

  const resizeTarget = (handleId: string, physical: Size): ResizeResult => {
    const hwnd = trackedHandles.get(handleId);
    if (hwnd === undefined || Number(isWindow(hwnd)) === 0) {
      return 'gone';
    }
    const initial = readGeometry(hwnd);
    if (initial === undefined) {
      return 'failed';
    }
    if (isFullScreenWindow(hwnd, initial)) {
      return 'fullScreen';
    }
    const zoomed = Number(isZoomed(hwnd)) !== 0;
    const arranged =
      isWindowArranged !== undefined && Number(isWindowArranged(hwnd)) !== 0;
    if (zoomed || arranged) {
      showWindow(hwnd, swRestore);
    }
    let lastVisibleWidth = -1;
    let lastVisibleHeight = -1;
    for (let pass = 0; pass < resizePasses; pass += 1) {
      const current = readGeometry(hwnd);
      if (current === undefined) {
        return 'failed';
      }
      const borderLeft = clampBorder(current.visible.left - current.outer.left);
      const borderTop = clampBorder(current.visible.top - current.outer.top);
      const borderRight = clampBorder(
        current.outer.right - current.visible.right,
      );
      const borderBottom = clampBorder(
        current.outer.bottom - current.visible.bottom,
      );
      const target = restoredResizeTarget(
        {
          visible: { x: initial.visible.left, y: initial.visible.top },
          monitor: initial.monitor,
          workArea: initial.workArea,
        },
        {
          visible: { x: current.visible.left, y: current.visible.top },
          monitor: current.monitor,
          workArea: current.workArea,
        },
        zoomed || arranged,
      );
      const origin = clampedWindowOrigin(
        target.origin,
        physical,
        target.workArea,
      );
      setLastError(0);
      const ok =
        Number(
          setWindowPos(
            hwnd,
            null,
            origin.x - borderLeft,
            origin.y - borderTop,
            physical.width + borderLeft + borderRight,
            physical.height + borderTop + borderBottom,
            swpNoZOrder | swpNoActivate,
          ),
        ) !== 0;
      if (!ok) {
        const errorCode = Number(getLastError());
        return errorCode === winErrorAccessDenied ? 'elevated' : 'failed';
      }
      const after = readGeometry(hwnd);
      if (after === undefined) {
        return 'ok';
      }
      const afterWidth = rectWidth(after.visible);
      const afterHeight = rectHeight(after.visible);
      if (
        (Math.abs(afterWidth - physical.width) <= 1 &&
          Math.abs(afterHeight - physical.height) <= 1) ||
        (afterWidth === lastVisibleWidth && afterHeight === lastVisibleHeight)
      ) {
        return 'ok';
      }
      lastVisibleWidth = afterWidth;
      lastVisibleHeight = afterHeight;
    }
    return 'ok';
  };

  let watchEnabled = false;
  let moveSizeHook: unknown;
  let locationHook: unknown;
  let activeDragKey: string | undefined;
  let activeDragHwnd: unknown;
  let dragStartWidth = 0;
  let dragStartHeight = 0;
  let dragShown = false;
  let lastReportedKey = '';

  const stopLocationHook = (): void => {
    if (locationHook !== undefined && locationHook !== null) {
      unhookWinEvent(locationHook);
      locationHook = undefined;
    }
  };

  const endDrag = (): void => {
    stopLocationHook();
    activeDragKey = undefined;
    activeDragHwnd = undefined;
    lastReportedKey = '';
    if (dragShown) {
      dragShown = false;
      send(port, { type: 'resizeEnd' });
    }
  };

  const emitLocation = (hwnd: unknown): void => {
    const geometry = readGeometry(hwnd);
    if (geometry === undefined) {
      if (Number(isWindow(hwnd)) === 0) {
        endDrag();
      }
      return;
    }
    const width = rectWidth(geometry.visible);
    const height = rectHeight(geometry.visible);
    if (!dragShown && width === dragStartWidth && height === dragStartHeight) {
      return;
    }
    dragShown = true;
    const key = `${geometry.visible.left},${geometry.visible.top},${width},${height},${geometry.scaleFactor}`;
    if (key === lastReportedKey) {
      return;
    }
    lastReportedKey = key;
    const metrics = metricsFromPhysical(
      { width, height },
      geometry.scaleFactor,
    );
    send(port, {
      type: 'resizing',
      physical: metrics.physical,
      logical: metrics.logical,
      scaleFactor: metrics.scaleFactor,
      boundsPhysical: rectToBox(geometry.visible),
      workAreaPhysical: geometry.workArea,
    });
  };

  const eventCallback = koffi.register(
    (
      _hook: unknown,
      event: number,
      hwnd: unknown,
      idObject: number,
      idChild: number,
      eventThread: number,
    ) => {
      if (!watchEnabled || closing()) {
        return;
      }
      if (event === eventMoveSizeStart) {
        endDrag();
        const key = handleKeyOf(hwnd);
        if (
          key === undefined ||
          excludedHandles.has(key) ||
          ignoredWindowClasses.has(classNameOf(hwnd))
        ) {
          return;
        }
        const geometry = readGeometry(hwnd);
        if (geometry === undefined) {
          return;
        }
        activeDragKey = key;
        activeDragHwnd = hwnd;
        dragStartWidth = rectWidth(geometry.visible);
        dragStartHeight = rectHeight(geometry.visible);
        dragShown = false;
        lastReportedKey = '';
        locationHook = setWinEventHook(
          eventObjectLocationChange,
          eventObjectLocationChange,
          null,
          eventCallback,
          0,
          eventThread,
          winEventOutOfContext,
        );
        return;
      }
      if (event === eventMoveSizeEnd) {
        if (
          activeDragKey !== undefined &&
          (handleKeyOf(hwnd) === activeDragKey ||
            (activeDragHwnd !== undefined &&
              Number(isWindow(activeDragHwnd)) === 0))
        ) {
          endDrag();
        }
        return;
      }
      if (
        event === eventObjectLocationChange &&
        activeDragKey !== undefined &&
        idObject === objIdWindow &&
        idChild === childIdSelf &&
        handleKeyOf(hwnd) === activeDragKey
      ) {
        emitLocation(hwnd);
      }
    },
    koffi.pointer(winEventProto),
  );

  const setWatching = (enabled: boolean): void => {
    if (enabled === watchEnabled) {
      return;
    }
    watchEnabled = enabled;
    if (!enabled) {
      endDrag();
      if (moveSizeHook !== undefined && moveSizeHook !== null) {
        unhookWinEvent(moveSizeHook);
        moveSizeHook = undefined;
      }
      return;
    }
    moveSizeHook = setWinEventHook(
      eventMoveSizeStart,
      eventMoveSizeEnd,
      null,
      eventCallback,
      0,
      0,
      winEventOutOfContext,
    );
  };

  const drain = (): void => {
    for (
      let received = closing() ? undefined : receiveMessageOnPort(port);
      received !== undefined;
      received = closing() ? undefined : receiveMessageOnPort(port)
    ) {
      const ask = windowsSizerAskOf(received.message);
      if (ask === undefined) {
        continue;
      }
      if (ask.type === 'exclude') {
        excludedHandles.clear();
        for (const handle of ask.handles) {
          excludedHandles.add(handle);
        }
      } else if (ask.type === 'watch') {
        setWatching(ask.enabled);
      } else if (ask.type === 'active') {
        send(port, { type: 'active', id: ask.id, target: inspectActive() });
      } else if (ask.type === 'focus') {
        send(port, {
          type: 'focus',
          id: ask.id,
          focused: focusTarget(ask.handleId),
        });
      } else if (ask.type === 'resize') {
        send(port, {
          type: 'resize',
          id: ask.id,
          result: resizeTarget(ask.handleId, ask.physical),
        });
      }
    }
  };

  const msg: Record<string, unknown> = {};
  peekMessage(msg, null, 0, 0, pmNoRemove);
  Atomics.store(threads, sizerWorkerThreadIdAt, Number(getCurrentThreadId()));
  drain();
  send(port, { type: 'ready' });

  try {
    while (!closing()) {
      const status = Number(getMessage(msg, null, 0, 0));
      if (status <= 0) {
        break;
      }
      const code = ownPropertyOf(msg, 'code');
      if (code === sizerWorkerCloseCode || closing()) {
        break;
      }
      if (code === sizerWorkerWakeCode) {
        drain();
      } else {
        dispatchMessage(msg);
      }
    }
  } finally {
    Atomics.store(threads, sizerWorkerThreadIdAt, 0);
    setWatching(false);
    koffi.unregister(eventCallback);
  }
}

const koffiPath = ownPropertyOf(workerData, 'koffi');
const shared = ownPropertyOf(workerData, 'shared');
if (
  parentPort !== null &&
  typeof koffiPath === 'string' &&
  shared instanceof SharedArrayBuffer
) {
  runWorker(parentPort, loadKoffi(koffiPath), shared);
}
