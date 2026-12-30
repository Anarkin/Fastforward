import {
  defineStructOnce,
  type StructRegistry,
} from '../../../lib/main/koffiDefinitions';
import type { Native } from '../../../lib/main/nativeCalls';

const applicationServicesFramework =
  '/System/Library/Frameworks/ApplicationServices.framework/ApplicationServices';
const coreFoundationFramework =
  '/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation';
const coreGraphicsFramework =
  '/System/Library/Frameworks/CoreGraphics.framework/CoreGraphics';

const pointType = 'SizerMacPoint';
const sizeType = 'SizerMacSize';

type MacNative = Pick<Native, 'async'> & ((...args: unknown[]) => unknown);

export interface MacSizerKoffi extends StructRegistry {
  readonly load: (name: string) => {
    readonly func: (signature: string) => MacNative;
    readonly symbol?: (name: string) => unknown;
  };
  readonly decode?: (value: unknown, type: string) => unknown;
}

interface MacBindings {
  readonly createSystemWide: MacNative;
  readonly createApplication: MacNative;
  readonly copyAttribute: MacNative;
  readonly setAttribute: MacNative;
  readonly performAction: MacNative;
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
  readonly cfBooleanTrue: unknown;
  readonly cfGetTypeId: MacNative;
  readonly cfRelease: MacNative;
  readonly buttonState: MacNative;
}

const bindingsCache = new WeakMap<MacSizerKoffi, MacBindings>();

export function macSizerBindingsFor(native: MacSizerKoffi): MacBindings {
  let loaded = bindingsCache.get(native);
  if (loaded === undefined) {
    defineStructOnce(native, pointType, { x: 'double', y: 'double' });
    defineStructOnce(native, sizeType, { width: 'double', height: 'double' });
    const appServices = native.load(applicationServicesFramework);
    const coreFoundation = native.load(coreFoundationFramework);
    const coreGraphics = native.load(coreGraphicsFramework);
    const cfBooleanTrue: unknown = (() => {
      try {
        const sym = coreFoundation.symbol?.('kCFBooleanTrue');
        return sym !== null && sym !== undefined && native.decode !== undefined
          ? native.decode(sym, 'void *')
          : undefined;
      } catch {
        return undefined;
      }
    })();
    loaded = {
      createSystemWide: appServices.func('void *AXUIElementCreateSystemWide()'),
      createApplication: appServices.func(
        'void *AXUIElementCreateApplication(int32_t pid)',
      ),
      copyAttribute: appServices.func(
        'int32_t AXUIElementCopyAttributeValue(void *element, void *attribute, _Out_ void **value)',
      ),
      setAttribute: appServices.func(
        'int32_t AXUIElementSetAttributeValue(void *element, void *attribute, void *value)',
      ),
      performAction: appServices.func(
        'int32_t AXUIElementPerformAction(void *element, void *action)',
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
      cfBooleanTrue,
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
