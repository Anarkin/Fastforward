import koffi from 'koffi';

const readAccess = 0x8000_0000;
const sharedWithNone = 0;
const openExisting = 3;
const invalidHandle = 0xffff_ffff_ffff_ffffn;

export function holdAlone(file: string): () => void {
  const kernel32 = koffi.load('kernel32.dll');
  const createFile = kernel32.func(
    'void *CreateFileW(const char16_t *name, uint32_t access, uint32_t share, void *security, uint32_t disposition, uint32_t flags, void *template)',
  );
  const closeHandle = kernel32.func('bool CloseHandle(void *handle)');
  const handle: unknown = createFile(
    file,
    readAccess,
    sharedWithNone,
    null,
    openExisting,
    0,
    null,
  );
  if (handle === null || koffi.address(handle) === invalidHandle) {
    throw new Error(`${file} could not be held`);
  }
  let held = true;
  return () => {
    if (held) {
      held = false;
      closeHandle(handle);
    }
  };
}
