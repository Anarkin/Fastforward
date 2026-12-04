import { definitionsIn, type Koffi } from '../../../lib/main/koffiDefinitions';

export type Pointer = unknown;

const apartmentThreaded = 0x2;
const changedMode = 0x80010106 | 0;

export const pointerSize = 8;

export function guid(text: string): Buffer {
  const hex = text.replaceAll('-', '');
  const bytes = Buffer.alloc(16);
  bytes.writeUInt32LE(Number.parseInt(hex.slice(0, 8), 16), 0);
  bytes.writeUInt16LE(Number.parseInt(hex.slice(8, 12), 16), 4);
  bytes.writeUInt16LE(Number.parseInt(hex.slice(12, 16), 16), 6);
  Buffer.from(hex.slice(16), 'hex').copy(bytes, 8);
  return bytes;
}

export function succeeded(result: unknown): boolean {
  return Number(result) >= 0;
}

export interface Com {
  readonly comMethod: (
    object: Pointer,
    index: number,
    proto: ReturnType<Koffi['proto']>,
  ) => (...args: unknown[]) => unknown;
  readonly release: (object: Pointer) => void;
  readonly inApartment: <T>(apply: () => T) => T;
}

export function comIn(koffi: Koffi): Com {
  const created = () => {
    const ole32 = koffi.load('ole32.dll');
    return {
      initialize: ole32.func(
        'int32_t CoInitializeEx(void *reserved, uint32_t flags)',
      ),
      uninitialize: ole32.func('void CoUninitialize()'),
      release: definitionsIn(koffi).protoOnce(
        'uint32_t __stdcall ShellMenuRelease(void *self)',
      ),
    };
  };
  let loaded: ReturnType<typeof created> | undefined;
  const native = () => {
    loaded ??= created();
    return loaded;
  };
  const comMethod: Com['comMethod'] = (object, index, proto) => {
    const table: unknown = koffi.decode(object, 'void *');
    const called: unknown = koffi.decode(table, index * pointerSize, 'void *');
    return (...args) => koffi.call(called, proto, object, ...args);
  };
  return {
    comMethod,
    release: (object) => {
      if (object !== null) {
        comMethod(object, 2, native().release)();
      }
    },
    inApartment: (apply) => {
      const api = native();
      const started = Number(api.initialize(null, apartmentThreaded));
      try {
        return apply();
      } finally {
        if (started !== changedMode) {
          api.uninitialize();
        }
      }
    },
  };
}
