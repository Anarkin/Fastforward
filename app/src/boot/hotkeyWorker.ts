import {
  parentPort,
  receiveMessageOnPort,
  workerData,
  type MessagePort,
} from 'node:worker_threads';
import { definitionsIn, type Koffi } from '../lib/main/koffiDefinitions';
import { loadKoffi } from '../lib/main/unpacked';
import type { WindowsHotkey } from '../lib/shared/keymap';
import { ownPropertyOf } from '../lib/shared/objects';
import {
  orderedLayouts,
  resolveWindowsHotkey,
  type ResolvedWindowsHotkey,
} from './hotkeyLayout';
import {
  hotkeyAskOf,
  hotkeyCloseAskedAt,
  hotkeyCloseCode,
  hotkeyThreadIdAt,
  hotkeyWakeCode,
  winModNoRepeat,
  winPmNoRemove,
  wmHotkeyCode,
  type HotkeyAnswer,
} from './hotkeyProtocol';

const toUnicodeKeepDeadKeyState = 0x04;
const maxInstalledLayouts = 64;

function send(port: MessagePort, answer: HotkeyAnswer): void {
  port.postMessage(answer);
}

function bigintHandleOf(raw: unknown): bigint {
  if (typeof raw === 'bigint') {
    return raw;
  }
  if (typeof raw === 'number' && Number.isInteger(raw)) {
    return BigInt(raw);
  }
  return 0n;
}

function runWorker(
  port: MessagePort,
  koffi: Koffi,
  shared: SharedArrayBuffer,
): void {
  const { structOnce } = definitionsIn(koffi);
  const flags = new Int32Array(shared);
  const threads = new Uint32Array(shared);
  const user32 = koffi.load('user32.dll');
  const kernel32 = koffi.load('kernel32.dll');

  const point = structOnce('HotkeyThreadPoint', {
    x: 'int32_t',
    y: 'int32_t',
  });
  const msgStruct = structOnce('HotkeyThreadMessage', {
    hwnd: 'void *',
    code: 'uint32_t',
    wParam: 'uintptr_t',
    lParam: 'intptr_t',
    time: 'uint32_t',
    pt: point,
    lPrivate: 'uint32_t',
  });

  const getCurrentThreadId = kernel32.func('uint32_t GetCurrentThreadId()');
  const peekMessage = user32.func(
    `int PeekMessageW(_Out_ ${msgStruct.name} *message, void *window, uint32_t first, uint32_t last, uint32_t remove)`,
  );
  const getMessage = user32.func(
    `int GetMessageW(_Out_ ${msgStruct.name} *message, void *window, uint32_t first, uint32_t last)`,
  );
  const registerHotKey = user32.func(
    'int RegisterHotKey(void *window, int id, uint32_t modifiers, uint32_t vk)',
  );
  const unregisterHotKey = user32.func(
    'int UnregisterHotKey(void *window, int id)',
  );
  const getForegroundWindow = user32.func('void *GetForegroundWindow()');
  const getWindowThreadProcessId = user32.func(
    'uint32_t GetWindowThreadProcessId(void *window, void *processId)',
  );
  const getKeyboardLayout = user32.func(
    'uint64_t GetKeyboardLayout(uint32_t threadId)',
  );
  const getKeyboardLayoutList = user32.func(
    'int GetKeyboardLayoutList(int count, _Out_ uint64_t *list)',
  );
  const mapVirtualKeyEx = user32.func(
    'uint32_t MapVirtualKeyExW(uint32_t code, uint32_t mapType, uint64_t layout)',
  );
  const toUnicodeEx = user32.func(
    'int ToUnicodeEx(uint32_t vk, uint32_t scanCode, uint8_t *keyState, _Out_ uint16_t *buffer, int bufferSize, uint32_t flags, uint64_t layout)',
  );
  const vkKeyScanEx = user32.func(
    'int16_t VkKeyScanExW(uint16_t ch, uint64_t layout)',
  );

  const emptyKeyState = new Uint8Array(256);
  const unicodeBuffer = new Uint16Array(8);

  const registeredSlots = new Set<number>();
  const closing = () => Atomics.load(flags, hotkeyCloseAskedAt) !== 0;

  const candidateLayouts = (): bigint[] => {
    const foregroundWindow: unknown = getForegroundWindow();
    const foregroundThread =
      foregroundWindow === null
        ? 0
        : Number(getWindowThreadProcessId(foregroundWindow, null));
    const foregroundLayout =
      foregroundThread === 0
        ? 0n
        : bigintHandleOf(getKeyboardLayout(foregroundThread));
    const currentLayout = bigintHandleOf(getKeyboardLayout(0));
    const total = Math.min(
      maxInstalledLayouts,
      Math.max(0, Number(getKeyboardLayoutList(0, null))),
    );
    const list = new BigUint64Array(Math.max(1, total));
    const read = total > 0 ? Number(getKeyboardLayoutList(total, list)) : 0;
    const installed = Array.from(list.subarray(0, Math.max(0, read)));
    return orderedLayouts(foregroundLayout, currentLayout, installed);
  };

  const resolveKey = (
    hotkey: WindowsHotkey,
  ): ResolvedWindowsHotkey | undefined =>
    resolveWindowsHotkey(hotkey, {
      layouts: candidateLayouts(),
      unshiftedCharOf: (vk, layout) => {
        const scanCode = Number(mapVirtualKeyEx(vk, 0, layout));
        if (scanCode === 0) {
          return undefined;
        }
        const length = Number(
          toUnicodeEx(
            vk,
            scanCode,
            emptyKeyState,
            unicodeBuffer,
            unicodeBuffer.length,
            toUnicodeKeepDeadKeyState,
            layout,
          ),
        );
        if (length !== 1) {
          return undefined;
        }
        const ch = unicodeBuffer[0];
        return ch === undefined
          ? undefined
          : String.fromCharCode(ch).toLowerCase().charCodeAt(0);
      },
      scanCharInLayout: (character, layout) =>
        Number(vkKeyScanEx(character, layout)),
    });

  const unbindSlot = (slot: number): void => {
    if (registeredSlots.delete(slot)) {
      unregisterHotKey(null, slot);
    }
  };

  const unbindAll = (): void => {
    for (const slot of registeredSlots) {
      unregisterHotKey(null, slot);
    }
    registeredSlots.clear();
  };

  const drain = (): void => {
    for (
      let received = closing() ? undefined : receiveMessageOnPort(port);
      received !== undefined;
      received = closing() ? undefined : receiveMessageOnPort(port)
    ) {
      const ask = hotkeyAskOf(received.message);
      if (ask === undefined) {
        continue;
      }
      unbindSlot(ask.slot);
      if (ask.type === 'unbind') {
        send(port, { type: 'bound', id: ask.id, ok: true });
        continue;
      }
      const resolved = resolveKey(ask.hotkey);
      if (resolved === undefined) {
        send(port, { type: 'bound', id: ask.id, ok: false });
        continue;
      }
      const ok =
        Number(
          registerHotKey(
            null,
            ask.slot,
            resolved.modifiers | winModNoRepeat,
            resolved.vk,
          ),
        ) !== 0;
      if (ok) {
        registeredSlots.add(ask.slot);
      }
      send(port, { type: 'bound', id: ask.id, ok });
    }
  };

  const msg: Record<string, unknown> = {};
  peekMessage(msg, null, 0, 0, winPmNoRemove);
  Atomics.store(threads, hotkeyThreadIdAt, Number(getCurrentThreadId()));
  drain();
  send(port, { type: 'ready' });

  try {
    while (!closing()) {
      const status = Number(getMessage(msg, null, 0, 0));
      if (status <= 0) {
        break;
      }
      const code = ownPropertyOf(msg, 'code');
      if (code === hotkeyCloseCode || closing()) {
        break;
      }
      if (code === wmHotkeyCode) {
        const slot = Number(ownPropertyOf(msg, 'wParam'));
        if (Number.isInteger(slot) && slot > 0) {
          send(port, { type: 'pressed', slot });
        }
      } else if (code === hotkeyWakeCode) {
        drain();
      }
    }
  } finally {
    Atomics.store(threads, hotkeyThreadIdAt, 0);
    unbindAll();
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
