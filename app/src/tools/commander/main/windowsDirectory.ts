export const listDirectory = 0x1;
export const shareAll = 0x7;
export const openExisting = 3;
export const backupSemantics = 0x02000000;
export const invalidHandle = 0xffff_ffff_ffff_ffffn;

export const fullDirectoryInformation = 2;
export const noMoreFiles = 0x8000_0006 | 0;
export const noSuchFile = 0xc000_000f | 0;
export const pageSize = 64 * 1024;

export const hiddenAttribute = 0x2;
export const directoryAttribute = 0x10;
export const cloudAttributes = 0x1000 | 0x4_0000 | 0x40_0000;
export const unixEpochInFileTime = 116_444_736_000_000_000n;
export const fileTimeTicksPerMilli = 10_000n;
const reparsePointAttribute = 0x400;
const linkTags: ReadonlySet<number> = new Set([
  0xa000_000c, 0xa000_0003, 0xa000_001d,
]);

export const createFileSignature =
  'void *CreateFileW(const char16_t *name, uint32_t access, uint32_t share, void *security, uint32_t disposition, uint32_t flags, void *template)';
export const closeHandleSignature = 'int CloseHandle(void *handle)';
export const queryDirectorySignature =
  'int32_t NtQueryDirectoryFile(void *handle, void *event, void *apc, void *context, void *status, void *page, uint32_t length, int kind, bool single, void *name, bool restart)';

export const record = {
  next: 0,
  modified: 24,
  size: 40,
  attributes: 56,
  nameLength: 60,
  reparseTag: 64,
  name: 68,
};

const dot = 0x2e;

export function isLink(attributes: number, reparseTag: number): boolean {
  return (attributes & reparsePointAttribute) !== 0 && linkTags.has(reparseTag);
}

export function nameAt(
  page: Buffer,
  start: number,
  limit: number = page.length,
): string {
  const end = Math.min(limit, page.length);
  const nameStart = start + record.name;
  if (start < 0 || nameStart > end) {
    return '';
  }
  const length = page.readUInt32LE(start + record.nameLength);
  const nameEnd = nameStart + length;
  return nameEnd > end ? '' : page.toString('utf16le', nameStart, nameEnd);
}

function isDots(page: Buffer, start: number, end: number): boolean {
  const nameStart = start + record.name;
  const length = page.readUInt32LE(start + record.nameLength);
  if (nameStart + length > end) {
    return false;
  }
  return (
    (length === 2 && page.readUInt16LE(nameStart) === dot) ||
    (length === 4 &&
      page.readUInt16LE(nameStart) === dot &&
      page.readUInt16LE(nameStart + 2) === dot)
  );
}

export function eachOnPage(
  page: Buffer,
  limit: number,
  take: (start: number) => void,
): void {
  const end = Math.min(limit, page.length);
  for (let start = 0; start >= 0 && start + record.name <= end;) {
    const nameLength = page.readUInt32LE(start + record.nameLength);
    if (start + record.name + nameLength > end) {
      return;
    }
    if (!isDots(page, start, end)) {
      take(start);
    }
    const next = page.readUInt32LE(start + record.next);
    if (next === 0 || next < record.name || start + next > end) {
      return;
    }
    start += next;
  }
}
