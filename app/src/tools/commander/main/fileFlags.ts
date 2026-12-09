import * as path from 'node:path';
import { fs } from '../../../lib/main/files';
import { loadKoffi, unpackedKoffi } from '../../../lib/main/unpacked';
import type { FileFlags, FlagAction, FlagChanges } from '../shared/mediaTypes';

const readOnlyBit = 0x1;
const hiddenBit = 0x2;
const systemBit = 0x4;
const archiveBit = 0x20;
const invalidAttributes = 0xffff_ffff;

interface WindowsFlagsApi {
  readonly getFileAttributes: (name: string) => unknown;
  readonly setFileAttributes: (name: string, attributes: number) => unknown;
}

let cachedApi: WindowsFlagsApi | null | undefined;

function windowsFlagsApi(): WindowsFlagsApi | undefined {
  if (process.platform !== 'win32') {
    return undefined;
  }
  if (cachedApi !== undefined) {
    return cachedApi ?? undefined;
  }
  try {
    const koffi = loadKoffi(unpackedKoffi(__filename));
    const kernel32 = koffi.load('kernel32.dll');
    cachedApi = {
      getFileAttributes: kernel32.func(
        'uint32_t GetFileAttributesW(const char16_t *name)',
      ),
      setFileAttributes: kernel32.func(
        'int SetFileAttributesW(const char16_t *name, uint32_t attributes)',
      ),
    };
  } catch {
    cachedApi = null;
  }
  return cachedApi ?? undefined;
}

function applyBit(current: number, bit: number, action: FlagAction): number {
  if (action === 'set') {
    return current | bit;
  }
  if (action === 'clear') {
    return current & ~bit;
  }
  return current;
}

export async function readFileFlags(
  file: string,
  platform: NodeJS.Platform = process.platform,
): Promise<FileFlags> {
  if (platform === 'win32') {
    const api = windowsFlagsApi();
    if (api !== undefined) {
      const bits = Number(api.getFileAttributes(path.toNamespacedPath(file)));
      if (bits !== invalidAttributes) {
        return {
          readOnly: (bits & readOnlyBit) !== 0,
          hidden: (bits & hiddenBit) !== 0,
          system: (bits & systemBit) !== 0,
          archive: (bits & archiveBit) !== 0,
        };
      }
    }
  }
  const stat = await fs.promises.lstat(file);
  const mode = stat.mode & 0o777;
  return {
    readOnly: (mode & 0o222) === 0,
    executable: (mode & 0o111) !== 0,
  };
}

export async function writeFileFlags(
  file: string,
  changes: FlagChanges,
  platform: NodeJS.Platform = process.platform,
): Promise<void> {
  if (platform === 'win32') {
    const api = windowsFlagsApi();
    if (api !== undefined) {
      const namespaced = path.toNamespacedPath(file);
      const current = Number(api.getFileAttributes(namespaced));
      if (current === invalidAttributes) {
        throw new Error(`Could not read attributes of ${path.basename(file)}.`);
      }
      let next = current;
      next = applyBit(next, readOnlyBit, changes.readOnly);
      next = applyBit(next, hiddenBit, changes.hidden);
      next = applyBit(next, systemBit, changes.system);
      next = applyBit(next, archiveBit, changes.archive);
      if (next !== current) {
        const ok = Number(api.setFileAttributes(namespaced, next));
        if (ok === 0) {
          throw new Error(
            `Could not set attributes of ${path.basename(file)}.`,
          );
        }
      }
      return;
    }
  }
  const stat = await fs.promises.lstat(file);
  if (stat.isSymbolicLink()) {
    throw new Error(
      `Cannot change permissions on symbolic link ${path.basename(file)}.`,
    );
  }
  const currentMode = stat.mode & 0o7777;
  let mode = currentMode;
  if (changes.readOnly === 'set') {
    mode &= ~0o222;
  } else if (changes.readOnly === 'clear') {
    mode |= 0o200;
  }
  if (changes.executable === 'set') {
    mode |= (mode & 0o444) >> 2 || 0o100;
  } else if (changes.executable === 'clear') {
    mode &= ~0o111;
  }
  if (mode !== currentMode) {
    await fs.promises.chmod(file, mode);
  }
}
