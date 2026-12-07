import * as path from 'node:path';
import koffi from 'koffi';
import type { ReplaceFile } from '../lib/main/fileSaving';
import { called } from '../lib/main/nativeCalls';

const writeThrough = 0x1;

export function windowsReplaceFile(): ReplaceFile {
  const kernel32 = koffi.load('kernel32.dll');
  const replaceFile = kernel32.func(
    'int ReplaceFileW(const char16_t *replaced, const char16_t *replacement, const char16_t *backup, uint32_t flags, void *exclude, void *reserved)',
  );
  return async (replaced, replacement) =>
    Number(
      await called(
        replaceFile,
        path.toNamespacedPath(replaced),
        path.toNamespacedPath(replacement),
        null,
        writeThrough,
        null,
        null,
      ),
    ) !== 0;
}
