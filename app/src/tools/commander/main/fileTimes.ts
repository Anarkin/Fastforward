import * as path from 'node:path';
import { heldRetries } from '../../../lib/main/fileSaving';
import { fs } from '../../../lib/main/files';
import { loadKoffi, unpackedKoffi } from '../../../lib/main/unpacked';
import {
  backupSemantics,
  closeHandleSignature,
  createFileSignature,
  fileTimeTicksPerMilli,
  invalidHandle,
  openExisting,
  shareAll,
  unixEpochInFileTime,
} from './windowsDirectory';

const fileWriteAttributes = 0x0100;
const openReparsePointFlag = 0x0020_0000;

interface WindowsTimeApi {
  readonly address: (handle: unknown) => bigint;
  readonly createFile: (
    name: string,
    access: number,
    share: number,
    security: null,
    disposition: number,
    flags: number,
    template: null,
  ) => unknown;
  readonly setFileTime: (
    handle: unknown,
    creation: Buffer | null,
    access: Buffer | null,
    write: Buffer | null,
  ) => unknown;
  readonly closeHandle: (handle: unknown) => unknown;
}

let cachedApi: WindowsTimeApi | null | undefined;

function windowsTimeApi(): WindowsTimeApi | undefined {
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
      address: (handle) => koffi.address(handle),
      createFile: kernel32.func(createFileSignature),
      setFileTime: kernel32.func(
        'int SetFileTime(void *handle, const void *creation, const void *access, const void *write)',
      ),
      closeHandle: kernel32.func(closeHandleSignature),
    };
  } catch {
    cachedApi = null;
  }
  return cachedApi ?? undefined;
}

function fileTimeBuffer(timestampMs: number): Buffer {
  const ticks =
    BigInt(Math.trunc(timestampMs)) * fileTimeTicksPerMilli +
    unixEpochInFileTime;
  const clamped = ticks < 0n ? 0n : ticks;
  const buffer = Buffer.alloc(8);
  buffer.writeBigUInt64LE(clamped, 0);
  return buffer;
}

function isInvalidHandle(handle: unknown, api: WindowsTimeApi): boolean {
  if (handle === null || handle === undefined) {
    return true;
  }
  if (typeof handle === 'bigint') {
    return handle === invalidHandle || handle === 0n;
  }
  if (typeof handle === 'number') {
    return handle === -1 || handle === 0;
  }
  try {
    const addr = api.address(handle);
    return addr === invalidHandle || addr === 0n;
  } catch {
    return false;
  }
}

export async function setFileTimes(
  file: string,
  times: {
    readonly modified?: number | undefined;
    readonly created?: number | undefined;
  },
): Promise<void> {
  if (times.modified === undefined && times.created === undefined) {
    return;
  }
  if (process.platform === 'win32') {
    const api = windowsTimeApi();
    if (api !== undefined) {
      const openHandle = () =>
        api.createFile(
          path.toNamespacedPath(file),
          fileWriteAttributes,
          shareAll,
          null,
          openExisting,
          backupSemantics | openReparsePointFlag,
          null,
        );
      let handle = openHandle();
      for (
        let i = 0;
        isInvalidHandle(handle, api) && i < heldRetries.length;
        i++
      ) {
        await new Promise((resolve) => setTimeout(resolve, heldRetries[i]));
        handle = openHandle();
      }
      if (isInvalidHandle(handle, api)) {
        throw new Error(
          `Could not open ${path.basename(file)} to set file times.`,
        );
      }
      try {
        const creation =
          times.created === undefined ? null : fileTimeBuffer(times.created);
        const write =
          times.modified === undefined ? null : fileTimeBuffer(times.modified);
        const ok = Number(api.setFileTime(handle, creation, null, write));
        if (ok === 0) {
          throw new Error(
            `Could not set file times on ${path.basename(file)}.`,
          );
        }
        return;
      } finally {
        api.closeHandle(handle);
      }
    }
  }
  if (times.modified !== undefined) {
    const stat = await fs.promises.lstat(file);
    await fs.promises.lutimes(file, stat.atime, new Date(times.modified));
  }
}
