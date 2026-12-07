import * as path from 'node:path';
import koffi from 'koffi';
import { heldRetries, type ReplaceFile } from '../lib/main/fileSaving';
import { messageOf } from '../lib/shared/errors';

const writeThrough = 0x1;
const ignoreMergeErrors = 0x2;
const ignoreAclErrors = 0x4;
const replaceFlags = writeThrough | ignoreMergeErrors | ignoreAclErrors;
const errorAccessDenied = 5;
const errorSharingViolation = 32;
const errorLockViolation = 33;

interface AsyncNative {
  (...args: unknown[]): unknown;
  async(...args: unknown[]): void;
}

export interface ReplaceKoffi {
  readonly load: (name: string) => {
    readonly func: (signature: string) => AsyncNative;
  };
}

function isRetryableReplaceError(errorCode: number): boolean {
  return (
    errorCode === errorAccessDenied ||
    errorCode === errorSharingViolation ||
    errorCode === errorLockViolation
  );
}

function replaceOnce(
  replaceFile: AsyncNative,
  getLastError: () => unknown,
  replaced: string,
  replacement: string,
): Promise<{ readonly ok: boolean; readonly errorCode: number }> {
  return new Promise((resolve, reject) => {
    replaceFile.async(
      path.toNamespacedPath(replaced),
      path.toNamespacedPath(replacement),
      null,
      replaceFlags,
      null,
      null,
      (error: unknown, result: unknown) => {
        if (error !== null) {
          reject(error instanceof Error ? error : new Error(messageOf(error)));
          return;
        }
        const ok = Number(result) !== 0;
        resolve({ ok, errorCode: ok ? 0 : Number(getLastError()) });
      },
    );
  });
}

interface ReplaceBindings {
  readonly replaceFile: AsyncNative;
  readonly getLastError: AsyncNative;
}

const bindings = new WeakMap<ReplaceKoffi, ReplaceBindings>();

function bindingsFor(native: ReplaceKoffi): ReplaceBindings {
  let loaded = bindings.get(native);
  if (loaded === undefined) {
    const kernel32 = native.load('kernel32.dll');
    loaded = {
      replaceFile: kernel32.func(
        'int ReplaceFileW(const char16_t *replaced, const char16_t *replacement, const char16_t *backup, uint32_t flags, void *exclude, void *reserved)',
      ),
      getLastError: kernel32.func('uint32_t GetLastError()'),
    };
    bindings.set(native, loaded);
  }
  return loaded;
}

export function windowsReplaceFile(
  retries: readonly number[] = heldRetries,
  native: ReplaceKoffi = koffi,
): ReplaceFile {
  const { replaceFile, getLastError } = bindingsFor(native);
  return async (replaced, replacement) => {
    for (const delay of retries) {
      const attempt = await replaceOnce(
        replaceFile,
        getLastError,
        replaced,
        replacement,
      );
      if (attempt.ok) {
        return true;
      }
      if (!isRetryableReplaceError(attempt.errorCode)) {
        return false;
      }
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
    return (await replaceOnce(replaceFile, getLastError, replaced, replacement))
      .ok;
  };
}
