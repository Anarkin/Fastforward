import koffi from 'koffi';

const hidden = 0x2;
const offline = 0x1000;
const invalid = 0xffffffff;

const attributeCalls = () => {
  const kernel32 = koffi.load('kernel32.dll');
  return {
    get: kernel32.func('uint32_t GetFileAttributesW(const char16_t *name)') as (
      name: string,
    ) => number,
    set: kernel32.func(
      'bool SetFileAttributesW(const char16_t *name, uint32_t attributes)',
    ) as (name: string, attributes: number) => boolean,
  };
};

function attributesOf(file: string): number {
  const found = attributeCalls().get(file);
  if (found === invalid) {
    throw new Error(`No attributes of ${file}`);
  }
  return found;
}

function setAttributes(file: string, attributes: number): void {
  if (!attributeCalls().set(file, attributes)) {
    throw new Error(`The attributes of ${file} were not set`);
  }
}

export function markHidden(file: string, marked = true): void {
  const now = attributesOf(file);
  setAttributes(file, marked ? now | hidden : now & ~hidden);
}

export function markOffline(file: string): void {
  setAttributes(file, attributesOf(file) | offline);
}

export function isHidden(file: string): boolean {
  return (attributesOf(file) & hidden) !== 0;
}
