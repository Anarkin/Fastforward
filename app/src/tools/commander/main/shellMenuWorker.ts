import { createRequire } from 'node:module';
import {
  parentPort,
  receiveMessageOnPort,
  workerData,
  type MessagePort,
} from 'node:worker_threads';
import { definitionsIn, type Koffi } from '../../../lib/main/koffiDefinitions';
import { messageOf } from '../../../lib/shared/errors';
import { comIn } from './windowsComIn';
import { shellMenus, type ShowShellMenu } from './windowsShellMenu';
import {
  closeMessage,
  shellMenuAskOf,
  type ShellMenuAnswer,
} from './shellMenuAsks';

const messageOnly = -3;
const controlClass = 'ShellMenuThreadWindow';

function answer(port: MessagePort, answered: ShellMenuAnswer): void {
  port.postMessage(answered);
}

function showAsked(
  port: MessagePort,
  show: ShowShellMenu,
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
      show(Buffer.from(ask.owner), ask.files, ask.at, ask.extended);
      answer(port, { shown: ask.id });
    } catch (error) {
      answer(port, { shown: ask.id, failed: messageOf(error) });
    }
  }
}

function pump(port: MessagePort, koffi: Koffi): void {
  const { protoOnce, structOnce } = definitionsIn(koffi);
  const user32 = koffi.load('user32.dll');
  const kernel32 = koffi.load('kernel32.dll');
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
  const procedure = protoOnce(
    'intptr_t __stdcall ShellMenuThreadProcedure(void *window, uint32_t message, uintptr_t w, intptr_t l)',
  );
  const windowClass = structOnce('ShellMenuThreadClass', {
    cbSize: 'uint32_t',
    style: 'uint32_t',
    lpfnWndProc: koffi.pointer(procedure),
    cbClsExtra: 'int',
    cbWndExtra: 'int',
    hInstance: 'void *',
    hIcon: 'void *',
    hCursor: 'void *',
    hbrBackground: 'void *',
    lpszMenuName: 'void *',
    lpszClassName: 'const char16_t *',
    hIconSm: 'void *',
  });
  const next = user32.func(
    `int GetMessageW(_Out_ ${message.name} *message, void *window, uint32_t first, uint32_t last)`,
  );
  const translate = user32.func(
    `bool TranslateMessage(const ${message.name} *message)`,
  );
  const dispatch = user32.func(
    `intptr_t DispatchMessageW(const ${message.name} *message)`,
  );
  const defaultProcedure = user32.func(
    'intptr_t DefWindowProcW(void *window, uint32_t message, uintptr_t w, intptr_t l)',
  );
  const registerClass = user32.func(
    `uint16_t RegisterClassExW(const ${windowClass.name} *info)`,
  );
  const createWindow = user32.func(
    'void *CreateWindowExW(uint32_t exStyle, const char16_t *className, const char16_t *title, uint32_t style, int x, int y, int width, int height, intptr_t parent, void *menu, void *instance, void *param)',
  );
  const destroyWindow = user32.func('bool DestroyWindow(void *window)');
  const endMenu = user32.func('bool EndMenu()');
  const postQuit = user32.func('void PostQuitMessage(int code)');
  const moduleHandle = kernel32.func(
    'void *GetModuleHandleW(const char16_t *name)',
  );
  const state = { closing: false };
  const control = koffi.register(
    (window: unknown, code: number, w: unknown, l: unknown): unknown => {
      if (code === closeMessage) {
        state.closing = true;
        endMenu();
        postQuit(0);
        return 0;
      }
      return defaultProcedure(window, code, w, l);
    },
    koffi.pointer(procedure),
  );
  registerClass({
    cbSize: koffi.sizeof(windowClass),
    style: 0,
    lpfnWndProc: control,
    cbClsExtra: 0,
    cbWndExtra: 0,
    hInstance: moduleHandle(null),
    hIcon: null,
    hCursor: null,
    hbrBackground: null,
    lpszMenuName: null,
    lpszClassName: controlClass,
    hIconSm: null,
  });
  const window: unknown = createWindow(
    0,
    controlClass,
    null,
    0,
    0,
    0,
    0,
    0,
    messageOnly,
    null,
    moduleHandle(null),
    null,
  );
  const show = shellMenus(koffi);
  const handle = Buffer.alloc(8);
  koffi.encode(handle, 'void *', window);
  answer(port, { window: [...handle] });
  const received: Record<string, unknown> = {};
  try {
    while (!state.closing && Number(next(received, null, 0, 0)) > 0) {
      translate(received);
      dispatch(received);
      showAsked(port, show, () => state.closing);
    }
  } finally {
    destroyWindow(window);
    koffi.unregister(control);
  }
}

if (parentPort !== null) {
  const port = parentPort;
  const where: unknown = Reflect.get(Object(workerData), 'koffi');
  if (typeof where === 'string') {
    const koffi: Koffi = createRequire(where)(where);
    comIn(koffi).inApartment(() => pump(port, koffi));
  }
}
