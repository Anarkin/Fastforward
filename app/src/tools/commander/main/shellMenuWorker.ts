import {
  parentPort,
  receiveMessageOnPort,
  workerData,
  type MessagePort,
} from 'node:worker_threads';
import { definitionsIn, type Koffi } from '../../../lib/main/koffiDefinitions';
import { loadKoffi } from '../../../lib/main/unpacked';
import { messageOf } from '../../../lib/shared/errors';
import { ownPropertyOf } from '../../../lib/shared/objects';
import { shellMenus, type ShellMenus } from './windowsShellMenu';
import { registeredClass } from './windowClasses';
import {
  closeAskedAt,
  closeMessage,
  shellMenuAskOf,
  windowAt,
  type ShellMenuAnswer,
} from './shellMenuAsks';

const messageOnly = -3;
const controlClass = 'ShellMenuThreadWindow';

function answer(port: MessagePort, answered: ShellMenuAnswer): void {
  port.postMessage(answered);
}

function showAsked(
  port: MessagePort,
  menus: ShellMenus,
  closing: () => boolean,
): void {
  for (
    let received = closing() ? undefined : receiveMessageOnPort(port);
    received !== undefined;
    received = closing() ? undefined : receiveMessageOnPort(port)
  ) {
    const ask = shellMenuAskOf(received.message);
    if (ask === undefined) {
      continue;
    }
    try {
      menus.show(Buffer.from(ask.owner), ask.files, ask.at, ask.extended);
      answer(port, { shown: ask.id });
    } catch (error) {
      answer(port, { shown: ask.id, failed: messageOf(error) });
    }
  }
}

function pump(port: MessagePort, koffi: Koffi, shared: SharedArrayBuffer) {
  const { structOnce } = definitionsIn(koffi);
  const flags = new Int32Array(shared);
  const windows = new BigInt64Array(shared);
  const user32 = koffi.load('user32.dll');
  const point = structOnce('ShellMenuThreadPoint', {
    x: 'int32_t',
    y: 'int32_t',
  });
  const message = structOnce('ShellMenuThreadMessage', {
    hwnd: 'void *',
    code: 'uint32_t',
    wParam: 'uintptr_t',
    lParam: 'intptr_t',
    time: 'uint32_t',
    pt: point,
    lPrivate: 'uint32_t',
  });
  const next = user32.func(
    `int GetMessageW(_Out_ ${message.name} *message, void *window, uint32_t first, uint32_t last)`,
  );
  const translate = user32.func(
    `int TranslateMessage(const ${message.name} *message)`,
  );
  const dispatch = user32.func(
    `intptr_t DispatchMessageW(const ${message.name} *message)`,
  );
  const createWindow = user32.func(
    'void *CreateWindowExW(uint32_t exStyle, const char16_t *className, const char16_t *title, uint32_t style, int x, int y, int width, int height, intptr_t parent, void *menu, void *instance, void *param)',
  );
  const destroyWindow = user32.func('int DestroyWindow(void *window)');
  const endMenu = user32.func('int EndMenu()');
  const postQuit = user32.func('void PostQuitMessage(int code)');
  const state = { closing: false };
  const closing = () =>
    state.closing || Atomics.load(flags, closeAskedAt) !== 0;
  const control = registeredClass(koffi, controlClass, (window, code, w, l) => {
    if (code === closeMessage) {
      state.closing = true;
      endMenu();
      postQuit(0);
      return 0;
    }
    return control.defaultProcedure(window, code, w, l);
  });
  const menus = shellMenus(koffi);
  try {
    const window: unknown = createWindow(
      0,
      control.name,
      null,
      0,
      0,
      0,
      0,
      0,
      messageOnly,
      null,
      control.instance,
      null,
    );
    if (window === null) {
      throw new Error('CreateWindowExW failed for the thread of the menu');
    }
    try {
      Atomics.store(windows, windowAt, koffi.address(window));
      answer(port, { ready: true });
      const received: Record<string, unknown> = {};
      while (!closing() && Number(next(received, null, 0, 0)) > 0) {
        translate(received);
        dispatch(received);
        showAsked(port, menus, closing);
      }
    } finally {
      Atomics.store(windows, windowAt, 0n);
      destroyWindow(window);
    }
  } finally {
    menus.close();
    control.close();
  }
}

if (parentPort !== null) {
  const port = parentPort;
  const where = ownPropertyOf(workerData, 'koffi');
  const shared = ownPropertyOf(workerData, 'shared');
  if (typeof where === 'string' && shared instanceof SharedArrayBuffer) {
    const koffi: Koffi = loadKoffi(where);
    const ole32 = koffi.load('ole32.dll');
    const started = Number(
      ole32.func('int32_t OleInitialize(void *reserved)')(null),
    );
    try {
      pump(port, koffi, shared);
    } finally {
      if (started >= 0) {
        ole32.func('void OleUninitialize()')();
      }
    }
  }
}
