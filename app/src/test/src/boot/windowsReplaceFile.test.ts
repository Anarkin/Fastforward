import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import {
  windowsReplaceFile,
  type ReplaceKoffi,
} from '../../../boot/windowsReplaceFile';

function makeNative(
  syncImpl: () => unknown,
  asyncImpl: (...args: unknown[]) => void,
) {
  const fn = () => syncImpl();
  fn.async = asyncImpl;
  return fn;
}

function fakeReplaceKoffi(
  results: readonly { readonly result: number; readonly lastError: number }[],
): {
  readonly koffi: ReplaceKoffi;
  readonly flags: number[];
  readonly calls: () => number;
  readonly loads: () => number;
} {
  const flags: number[] = [];
  let index = 0;
  let lastError = 0;
  let loads = 0;
  const koffi: ReplaceKoffi = {
    load: () => {
      loads += 1;
      return {
        func: (signature: string) => {
          if (signature.includes('GetLastError')) {
            return makeNative(
              () => lastError,
              (...args: unknown[]) => {
                const done = args.at(-1);
                if (typeof done === 'function') {
                  done(null, lastError);
                }
              },
            );
          }
          return makeNative(
            () => 0,
            (...args: unknown[]) => {
              flags.push(Number(args[3]));
              const entry = results[index] ?? { result: 0, lastError: 50 };
              index += 1;
              lastError = entry.lastError;
              const done = args.at(-1);
              if (typeof done === 'function') {
                done(null, entry.result);
              }
            },
          );
        },
      };
    },
  };
  return { koffi, flags, calls: () => index, loads: () => loads };
}

suite('Replacing a file on Windows', () => {
  test('passes merge/ACL-ignore flags, retries held Win32 errors, and stops immediately on non-held errors', async () => {
    const held = fakeReplaceKoffi([
      { result: 0, lastError: 32 },
      { result: 0, lastError: 33 },
      { result: 0, lastError: 5 },
      { result: 1, lastError: 0 },
    ]);
    const replaceHeld = windowsReplaceFile([1, 1, 1], held.koffi);
    assert.strictEqual(await replaceHeld('C:\\a.txt', 'C:\\a.tmp'), true);
    assert.strictEqual(held.calls(), 4);
    assert.deepStrictEqual(held.flags, [0x7, 0x7, 0x7, 0x7]);

    const exhausted = fakeReplaceKoffi([
      { result: 0, lastError: 32 },
      { result: 0, lastError: 33 },
      { result: 0, lastError: 5 },
    ]);
    const replaceExhausted = windowsReplaceFile([1, 1], exhausted.koffi);
    assert.strictEqual(await replaceExhausted('C:\\a.txt', 'C:\\a.tmp'), false);
    assert.strictEqual(exhausted.calls(), 3);

    const moved = fakeReplaceKoffi([{ result: 0, lastError: 1176 }]);
    const replaceMoved = windowsReplaceFile([10, 10], moved.koffi);
    assert.strictEqual(await replaceMoved('C:\\a.txt', 'C:\\a.tmp'), false);
    assert.strictEqual(moved.calls(), 1);

    windowsReplaceFile([1], moved.koffi);
    assert.strictEqual(moved.loads(), 1);
  });
});
