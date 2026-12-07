import { randomBytes } from 'node:crypto';
import { definitionsIn, type Koffi } from '../../../lib/main/koffiDefinitions';

export type WindowProcedure = (
  window: unknown,
  message: number,
  w: unknown,
  l: unknown,
) => unknown;

export interface WindowClass {
  readonly name: string;
  readonly instance: unknown;
  readonly defaultProcedure: WindowProcedure;
  readonly close: () => void;
}

function created(koffi: Koffi) {
  const { protoOnce, structOnce } = definitionsIn(koffi);
  const user32 = koffi.load('user32.dll');
  const kernel32 = koffi.load('kernel32.dll');
  const procedure = protoOnce(
    'intptr_t __stdcall ClassWindowProcedure(void *window, uint32_t message, uintptr_t w, intptr_t l)',
  );
  const info = structOnce('ClassWindowInfo', {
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
  return {
    procedure,
    info,
    register: user32.func(
      `uint16_t RegisterClassExW(const ${info.name} *info)`,
    ),
    unregister: user32.func(
      'int UnregisterClassW(const char16_t *name, void *instance)',
    ),
    defaultProcedure: user32.func(
      'intptr_t DefWindowProcW(void *window, uint32_t message, uintptr_t w, intptr_t l)',
    ),
    moduleHandle: kernel32.func('void *GetModuleHandleW(const char16_t *name)'),
  };
}

export function registeredClass(
  koffi: Koffi,
  name: string,
  procedure: WindowProcedure,
): WindowClass {
  const api = created(koffi);
  const instance: unknown = api.moduleHandle(null);
  const unique = `${name}-${randomBytes(8).toString('hex')}`;
  const callback = koffi.register(procedure, koffi.pointer(api.procedure));
  const registered = Number(
    api.register({
      cbSize: koffi.sizeof(api.info),
      style: 0,
      lpfnWndProc: callback,
      cbClsExtra: 0,
      cbWndExtra: 0,
      hInstance: instance,
      hIcon: null,
      hCursor: null,
      hbrBackground: null,
      lpszMenuName: null,
      lpszClassName: unique,
      hIconSm: null,
    }),
  );
  if (registered === 0) {
    koffi.unregister(callback);
    throw new Error(`RegisterClassExW failed for ${unique}`);
  }
  let closed = false;
  return {
    name: unique,
    instance,
    defaultProcedure: (window, message, w, l): unknown =>
      api.defaultProcedure(window, message, w, l),
    close: () => {
      if (closed) {
        return;
      }
      if (Number(api.unregister(unique, instance)) !== 0) {
        closed = true;
        koffi.unregister(callback);
      }
    },
  };
}
