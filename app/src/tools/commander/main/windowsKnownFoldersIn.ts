import type { Koffi } from '../../../lib/main/koffiDefinitions';
import { textOf } from '../../../lib/main/nativeCalls';
import { comIn, type Pointer } from './windowsComIn';

const longestPath = 32_768;

export function knownFoldersIn(
  native: Koffi,
): (name: string) => string | undefined {
  const { inApartment } = comIn(native);
  const ole32 = native.load('ole32.dll');
  const shell32 = native.load('shell32.dll');
  const freeMemory = ole32.func('void CoTaskMemFree(void *memory)');
  const parseName = shell32.func(
    'int32_t SHParseDisplayName(const char16_t *name, void *context, _Out_ void **list, uint32_t asked, void *attributes)',
  );
  const pathOf = shell32.func(
    'int SHGetPathFromIDListEx(void *list, void *path, uint32_t length, int32_t options)',
  );
  return (name) =>
    inApartment(() => {
      const list: Pointer[] = [null];
      if (
        Number(parseName(name, null, list, 0, null)) < 0 ||
        list[0] === null
      ) {
        return undefined;
      }
      try {
        const found = Buffer.alloc(longestPath * 2);
        return Number(pathOf(list[0], found, longestPath, 0)) !== 0
          ? textOf(found)
          : undefined;
      } finally {
        freeMemory(list[0]);
      }
    });
}
