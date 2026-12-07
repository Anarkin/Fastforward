import koffi from 'koffi';
import { definitionsIn, type Koffi } from '../../../lib/main/koffiDefinitions';
import { comIn, guid, succeeded, type Pointer } from './windowsComIn';

const apartmentThreaded = 0x2;
const inProcess = 0x1;
const isMember = 0;

const googleDriveCloudOverlay = guid('A8E52322-8734-481D-A7E2-27B309EF8D56');
const overlayIdentifierId = guid('0C6C4200-C589-11D0-999A-00C04FD655E1');

export interface CloudFileChecker {
  readonly check: (file: string) => boolean;
  readonly close: () => void;
}

export function cloudFilesIn(native: Koffi): CloudFileChecker {
  const { comMethod, release } = comIn(native);
  const { protoOnce } = definitionsIn(native);
  let ready: CloudFileChecker | undefined;
  let closed = false;

  const created = (): CloudFileChecker => {
    const ole32 = native.load('ole32.dll');
    const initialize = ole32.func(
      'int32_t CoInitializeEx(void *reserved, uint32_t flags)',
    );
    const uninitialize = ole32.func('void CoUninitialize()');
    const createInstance = ole32.func(
      'int32_t CoCreateInstance(const void *clsid, void *outer, uint32_t context, const void *iid, _Out_ void **object)',
    );
    const isMemberOf = protoOnce(
      'int32_t __stdcall OverlayIsMemberOf(void *self, const char16_t *path, uint32_t attributes)',
    );
    const started = Number(initialize(null, apartmentThreaded));
    let uninitialized = false;
    const uninit = () => {
      if (!uninitialized && succeeded(started)) {
        uninitialized = true;
        uninitialize();
      }
    };
    const handler: Pointer[] = [null];
    let object: Pointer = null;
    try {
      const result = Number(
        createInstance(
          googleDriveCloudOverlay,
          null,
          inProcess,
          overlayIdentifierId,
          handler,
        ),
      );
      if (result < 0 || handler[0] === null) {
        uninit();
        return { check: () => false, close: () => {} };
      }
      [object] = handler;
      const method = comMethod(object, 3, isMemberOf);
      const held = object;
      let released = false;
      return {
        check: (file) =>
          released ? false : Number(method(file, 0)) === isMember,
        close: () => {
          if (released) {
            return;
          }
          released = true;
          try {
            release(held);
          } finally {
            uninit();
          }
        },
      };
    } catch (error) {
      try {
        if (object !== null) {
          release(object);
        }
      } finally {
        uninit();
      }
      throw error;
    }
  };

  return {
    check: (file) => {
      if (closed) {
        return false;
      }
      ready ??= created();
      return ready.check(file);
    },
    close: () => {
      closed = true;
      const current = ready;
      ready = undefined;
      current?.close();
    },
  };
}

let active: CloudFileChecker | undefined;

export function streamsFromGoogleDrive(file: string): boolean {
  active ??= cloudFilesIn(koffi);
  return active.check(file);
}

export function closeGoogleDriveStreams(): void {
  const current = active;
  active = undefined;
  current?.close();
}
