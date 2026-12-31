import koffi, { type TypeObject } from 'koffi';
import {
  defineStructOnce,
  type StructRegistry,
} from '../lib/main/koffiDefinitions';
import type { GlobalHotkey, GlobalHotkeyHub } from '../lib/main/globalHotkey';
import { macHotkeyOf, macModShift } from '../lib/shared/keymap';
import { ownPropertyOf } from '../lib/shared/objects';
import { resolveMacHotkey } from './macHotkeyLayout';

const carbonFramework = '/System/Library/Frameworks/Carbon.framework/Carbon';
const coreFoundationFramework =
  '/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation';

const kEventClassKeyboard = 0x6b657962;
const kEventHotKeyPressed = 5;
const kEventParamDirectObject = 0x2d2d2d2d;
const typeEventHotKeyID = 0x686b6964;
const hotkeySignature = 0x484b4944;
const kKeyboardIso = 0x49534f20;
const kUCKeyActionDown = 0;
const kUCKeyTranslateNoDeadKeysMask = 1;
const eventNotHandledErr = -9874;
const shiftedModifierState = macModShift >> 8;

const eventTypeSpecName = 'MacHotkeyEventTypeSpec';
const eventHotKeyIdName = 'MacHotkeyEventHotKeyID';
const eventHandlerProtoName = 'MacHotkeyEventHandler';

type NativeFn = (...args: unknown[]) => unknown;
type EventHandlerCallback = (
  nextHandler: unknown,
  event: unknown,
  userData: unknown,
) => number;

interface MacHotkeyLibrary {
  readonly func: (signature: string) => NativeFn;
  readonly symbol: (name: string) => unknown;
}

export interface MacHotkeyKoffi extends StructRegistry {
  readonly type: (name: string) => TypeObject;
  readonly load: (name: string) => MacHotkeyLibrary;
  readonly proto: (definition: string) => TypeObject;
  readonly pointer: (type: TypeObject) => TypeObject;
  readonly sizeof: (type: string) => number;
  readonly register: (
    callback: EventHandlerCallback,
    type: TypeObject,
  ) => bigint;
  readonly unregister: (callback: bigint) => void;
  readonly decode: (value: unknown, type: string) => unknown;
  readonly address: (value: unknown) => bigint;
}

interface MacBindings {
  readonly eventHotKeyIdBytes: number;
  readonly handlerProto: TypeObject;
  readonly getApplicationEventTarget: NativeFn;
  readonly installEventHandler: NativeFn;
  readonly removeEventHandler: NativeFn;
  readonly registerEventHotKey: NativeFn;
  readonly unregisterEventHotKey: NativeFn;
  readonly getEventParameter: NativeFn;
  readonly lmGetKbdType: NativeFn;
  readonly kbGetLayoutType: NativeFn;
  readonly tisCopyCurrent: NativeFn;
  readonly tisCreateList: NativeFn;
  readonly tisGetProperty: NativeFn;
  readonly unicodeLayoutKey: unknown;
  readonly cfArrayGetCount: NativeFn;
  readonly cfArrayGetValueAtIndex: NativeFn;
  readonly cfDataGetBytePtr: NativeFn;
  readonly cfRelease: NativeFn;
  readonly ucKeyTranslate: NativeFn;
}

const cachedBindings = new WeakMap<MacHotkeyKoffi, MacBindings>();

function defineProtoOnce(
  native: MacHotkeyKoffi,
  name: string,
  definition: string,
): TypeObject {
  try {
    return native.type(name);
  } catch {
    return native.proto(definition);
  }
}

function bindingsFor(native: MacHotkeyKoffi): MacBindings {
  let loaded = cachedBindings.get(native);
  if (loaded === undefined) {
    defineStructOnce(native, eventTypeSpecName, {
      eventClass: 'uint32_t',
      eventKind: 'uint32_t',
    });
    defineStructOnce(native, eventHotKeyIdName, {
      signature: 'uint32_t',
      id: 'uint32_t',
    });
    const handlerProto = defineProtoOnce(
      native,
      eventHandlerProtoName,
      `int32_t ${eventHandlerProtoName}(void *nextHandler, void *event, void *userData)`,
    );
    const carbon = native.load(carbonFramework);
    const coreFoundation = native.load(coreFoundationFramework);
    const keySymbol = carbon.symbol('kTISPropertyUnicodeKeyLayoutData');
    loaded = {
      eventHotKeyIdBytes: native.sizeof(eventHotKeyIdName),
      handlerProto,
      getApplicationEventTarget: carbon.func(
        'void *GetApplicationEventTarget()',
      ),
      installEventHandler: carbon.func(
        `int32_t InstallEventHandler(void *target, ${eventHandlerProtoName} *handler, uintptr_t count, const ${eventTypeSpecName} *list, void *userData, _Out_ void **outRef)`,
      ),
      removeEventHandler: carbon.func('int32_t RemoveEventHandler(void *ref)'),
      registerEventHotKey: carbon.func(
        `int32_t RegisterEventHotKey(uint32_t virtualKey, uint32_t modifiers, ${eventHotKeyIdName} hotKeyId, void *target, uint32_t options, _Out_ void **outRef)`,
      ),
      unregisterEventHotKey: carbon.func(
        'int32_t UnregisterEventHotKey(void *ref)',
      ),
      getEventParameter: carbon.func(
        `int32_t GetEventParameter(void *event, uint32_t name, uint32_t desiredType, void *actualType, uintptr_t bufferSize, void *actualSize, _Out_ ${eventHotKeyIdName} *outData)`,
      ),
      lmGetKbdType: carbon.func('uint8_t LMGetKbdType()'),
      kbGetLayoutType: carbon.func('int32_t KBGetLayoutType(int16_t kbdType)'),
      tisCopyCurrent: carbon.func(
        'void *TISCopyCurrentKeyboardLayoutInputSource()',
      ),
      tisCreateList: carbon.func(
        'void *TISCreateInputSourceList(void *properties, uint8_t includeAllInstalled)',
      ),
      tisGetProperty: carbon.func(
        'void *TISGetInputSourceProperty(void *source, void *propertyKey)',
      ),
      unicodeLayoutKey:
        keySymbol !== null && keySymbol !== undefined
          ? native.decode(keySymbol, 'void *')
          : null,
      cfArrayGetCount: coreFoundation.func(
        'intptr_t CFArrayGetCount(void *array)',
      ),
      cfArrayGetValueAtIndex: coreFoundation.func(
        'void *CFArrayGetValueAtIndex(void *array, intptr_t index)',
      ),
      cfDataGetBytePtr: coreFoundation.func(
        'void *CFDataGetBytePtr(void *data)',
      ),
      cfRelease: coreFoundation.func('void CFRelease(void *cf)'),
      ucKeyTranslate: carbon.func(
        'int32_t UCKeyTranslate(void *layout, uint16_t virtualKey, uint16_t action, uint32_t modifierState, uint32_t kbdType, uint32_t options, _Inout_ uint32_t *deadKeyState, uintptr_t maxLength, _Out_ uintptr_t *actualLength, _Out_ uint16_t *unicodeString)',
      ),
    };
    cachedBindings.set(native, loaded);
  }
  return loaded;
}

function layoutPtrOf(bindings: MacBindings, source: unknown): unknown {
  if (
    source === null ||
    source === undefined ||
    bindings.unicodeLayoutKey === null ||
    bindings.unicodeLayoutKey === undefined
  ) {
    return undefined;
  }
  const data = bindings.tisGetProperty(source, bindings.unicodeLayoutKey);
  if (data === null || data === undefined) {
    return undefined;
  }
  const ptr = bindings.cfDataGetBytePtr(data);
  return ptr !== null && ptr !== undefined ? ptr : undefined;
}

function withLayoutPointers<T>(
  native: Pick<MacHotkeyKoffi, 'address'>,
  bindings: MacBindings,
  run: (layouts: readonly unknown[]) => T,
): T {
  const layouts: unknown[] = [];
  const seen = new Set<bigint>();
  const addSource = (source: unknown): void => {
    const ptr = layoutPtrOf(bindings, source);
    if (ptr === undefined) {
      return;
    }
    const addr = native.address(ptr);
    if (addr !== 0n && !seen.has(addr)) {
      seen.add(addr);
      layouts.push(ptr);
    }
  };
  const current = bindings.tisCopyCurrent();
  const list = bindings.tisCreateList(null, 0);
  try {
    addSource(current);
    if (list !== null && list !== undefined) {
      const count = Math.max(0, Number(bindings.cfArrayGetCount(list)));
      for (let i = 0; i < count; i += 1) {
        addSource(bindings.cfArrayGetValueAtIndex(list, i));
      }
    }
    return run(layouts);
  } finally {
    if (list !== null && list !== undefined) {
      bindings.cfRelease(list);
    }
    if (current !== null && current !== undefined) {
      bindings.cfRelease(current);
    }
  }
}

function realMacKoffi(): MacHotkeyKoffi {
  return {
    type: (name) => koffi.type(name),
    struct: (name, fields) => koffi.struct(name, fields),
    load: (name) => koffi.load(name),
    proto: (definition) => koffi.proto(definition),
    pointer: (type) => koffi.pointer(type),
    sizeof: (type) => koffi.sizeof(type),
    register: (callback, type) => koffi.register(callback, type),
    unregister: (callback) => koffi.unregister(callback),
    decode: (value, type) => {
      const decoded: unknown = koffi.decode(value, type);
      return decoded;
    },
    address: (value) => koffi.address(value),
  };
}

export function macHotkeyHub(
  native: MacHotkeyKoffi = realMacKoffi(),
): GlobalHotkeyHub {
  const bindings = bindingsFor(native);
  const listeners = new Map<number, () => void>();
  const registeredRefs = new Map<number, unknown>();
  const openSlots = new Map<number, () => void>();
  let handlerRef: unknown;
  let callbackToken: bigint | undefined;
  let nextSlot = 0;

  const ensureHandler = (): boolean => {
    if (handlerRef !== undefined) {
      return true;
    }
    const target = bindings.getApplicationEventTarget();
    if (target === null || target === undefined) {
      return false;
    }
    const callback = native.register((_next: unknown, event: unknown) => {
      try {
        const hotKeyId: Record<string, unknown> = { signature: 0, id: 0 };
        const status = Number(
          bindings.getEventParameter(
            event,
            kEventParamDirectObject,
            typeEventHotKeyID,
            null,
            bindings.eventHotKeyIdBytes,
            null,
            hotKeyId,
          ),
        );
        if (
          status === 0 &&
          ownPropertyOf(hotKeyId, 'signature') === hotkeySignature
        ) {
          const slotId = ownPropertyOf(hotKeyId, 'id');
          if (typeof slotId === 'number') {
            const listener = listeners.get(slotId);
            if (listener !== undefined) {
              setImmediate(listener);
              return 0;
            }
          }
        }
      } catch {}
      return eventNotHandledErr;
    }, native.pointer(bindings.handlerProto));
    const outRef: unknown[] = [null];
    const spec = [
      { eventClass: kEventClassKeyboard, eventKind: kEventHotKeyPressed },
    ];
    const status = Number(
      bindings.installEventHandler(target, callback, 1, spec, null, outRef),
    );
    if (status !== 0 || outRef[0] === null || outRef[0] === undefined) {
      native.unregister(callback);
      return false;
    }
    callbackToken = callback;
    handlerRef = outRef[0];
    return true;
  };

  const unbindSlot = (slotId: number): void => {
    listeners.delete(slotId);
    const existing = registeredRefs.get(slotId);
    if (existing !== undefined) {
      registeredRefs.delete(slotId);
      bindings.unregisterEventHotKey(existing);
    }
  };

  const closeAll = (): void => {
    for (const slotId of registeredRefs.keys()) {
      unbindSlot(slotId);
    }
    listeners.clear();
    if (handlerRef !== undefined) {
      bindings.removeEventHandler(handlerRef);
      handlerRef = undefined;
    }
    if (callbackToken !== undefined) {
      native.unregister(callbackToken);
      callbackToken = undefined;
    }
  };

  return {
    slot: (): GlobalHotkey => {
      const slotId = ++nextSlot;
      let closed = false;
      openSlots.set(slotId, () => {
        closed = true;
      });
      return {
        bind: (shortcut, onPress) => {
          unbindSlot(slotId);
          if (closed) {
            return Promise.resolve(false);
          }
          const parsed = macHotkeyOf(shortcut);
          if (parsed === undefined) {
            return Promise.resolve(false);
          }
          const kbdType = Number(bindings.lmGetKbdType());
          const deadState = new Uint32Array(1);
          const actualLength = new BigUint64Array(1);
          const unicode = new Uint16Array(4);
          const resolved = withLayoutPointers(native, bindings, (layouts) =>
            resolveMacHotkey(parsed, {
              layouts,
              isIsoKeyboard: () =>
                Number(bindings.kbGetLayoutType(kbdType)) === kKeyboardIso,
              charOf: (virtualKey, shifted, layout) => {
                deadState[0] = 0;
                actualLength[0] = 0n;
                const status = Number(
                  bindings.ucKeyTranslate(
                    layout,
                    virtualKey,
                    kUCKeyActionDown,
                    shifted ? shiftedModifierState : 0,
                    kbdType,
                    kUCKeyTranslateNoDeadKeysMask,
                    deadState,
                    unicode.length,
                    actualLength,
                    unicode,
                  ),
                );
                if (status !== 0 || Number(actualLength[0]) !== 1) {
                  return undefined;
                }
                const ch = unicode[0];
                return ch === undefined
                  ? undefined
                  : String.fromCharCode(ch).toLowerCase().charCodeAt(0);
              },
            }),
          );
          if (resolved === undefined || !ensureHandler()) {
            return Promise.resolve(false);
          }
          const target = bindings.getApplicationEventTarget();
          const outRef: unknown[] = [null];
          const status = Number(
            bindings.registerEventHotKey(
              resolved.virtualKey,
              resolved.modifiers,
              { signature: hotkeySignature, id: slotId },
              target,
              0,
              outRef,
            ),
          );
          if (status !== 0 || outRef[0] === null || outRef[0] === undefined) {
            return Promise.resolve(false);
          }
          registeredRefs.set(slotId, outRef[0]);
          listeners.set(slotId, onPress);
          return Promise.resolve(true);
        },
        unbind: () => {
          unbindSlot(slotId);
          return Promise.resolve();
        },
        close: () => {
          if (closed) {
            return;
          }
          closed = true;
          unbindSlot(slotId);
          openSlots.delete(slotId);
          if (openSlots.size === 0) {
            closeAll();
          }
        },
      };
    },
    close: () => {
      for (const markClosed of openSlots.values()) {
        markClosed();
      }
      openSlots.clear();
      closeAll();
    },
  };
}
