import { fs } from '../../../lib/main/files';
import type { Dirent, Stats } from '../../../lib/main/files';
import * as path from 'node:path';
import type { SizeRead } from './sizeWalk';
import {
  backupSemantics,
  closeHandleSignature,
  createFileSignature,
  directoryAttribute,
  eachOnPage,
  fullDirectoryInformation,
  invalidHandle,
  isLink,
  listDirectory,
  nameAt,
  noMoreFiles,
  noSuchFile,
  openExisting,
  pageSize,
  queryDirectorySignature,
  record,
  shareAll,
} from './windowsDirectory';

export type FolderReader = (
  folder: string,
  stopped?: () => boolean,
) => SizeRead | undefined;

function statsOf(file: string): Stats | undefined {
  try {
    return fs.lstatSync(file);
  } catch {
    return undefined;
  }
}

export function nodeSizeReader(): FolderReader {
  return (folder, stopped) => {
    if (stopped?.() === true) {
      return undefined;
    }
    let found: Dirent[];
    try {
      found = fs.readdirSync(folder, { withFileTypes: true });
    } catch {
      return undefined;
    }
    let bytes = 0;
    const folders: string[] = [];
    for (const each of found) {
      if (stopped?.() === true) {
        return undefined;
      }
      const inside = path.join(folder, each.name);
      if (each.isDirectory()) {
        folders.push(inside);
      } else if (!each.isSymbolicLink()) {
        const stats = statsOf(inside);
        if (stats?.isDirectory() === true) {
          folders.push(inside);
        } else if (stats !== undefined && !stats.isSymbolicLink()) {
          bytes += stats.size;
        }
      }
    }
    return { bytes, folders };
  };
}

export interface DirectoryKoffi {
  readonly load: (name: string) => {
    readonly func: (signature: string) => (...args: unknown[]) => unknown;
  };
}

export function windowsSizeReader(koffi: DirectoryKoffi): FolderReader {
  const kernel32 = koffi.load('kernel32.dll');
  const ntdll = koffi.load('ntdll.dll');
  const createFile = kernel32.func(createFileSignature);
  const closeHandle = kernel32.func(closeHandleSignature);
  const queryDirectory = ntdll.func(queryDirectorySignature);
  const status = Buffer.alloc(16);
  const page = Buffer.alloc(pageSize);
  return (folder, stopped) => {
    if (stopped?.() === true) {
      return undefined;
    }
    const handle: unknown = createFile(
      path.toNamespacedPath(folder),
      listDirectory,
      shareAll,
      null,
      openExisting,
      backupSemantics,
      null,
    );
    if (handle === null || handle === invalidHandle) {
      return undefined;
    }
    try {
      let bytes = 0;
      const folders: string[] = [];
      for (let restart = true; ; restart = false) {
        if (stopped?.() === true) {
          return undefined;
        }
        status.fill(0);
        const result = Number(
          queryDirectory(
            handle,
            null,
            null,
            null,
            status,
            page,
            page.length,
            fullDirectoryInformation,
            false,
            null,
            restart,
          ),
        );
        if (stopped?.() === true) {
          return undefined;
        }
        if (result === noMoreFiles || result === noSuchFile) {
          return { bytes, folders };
        }
        if (result !== 0) {
          return undefined;
        }
        const bytesWritten = Math.min(
          page.length,
          Number(status.readBigUInt64LE(8)),
        );
        if (bytesWritten < record.name) {
          return { bytes, folders };
        }
        eachOnPage(page, bytesWritten, (start) => {
          const attributes = page.readUInt32LE(start + record.attributes);
          if (
            isLink(attributes, page.readUInt32LE(start + record.reparseTag))
          ) {
            return;
          }
          if ((attributes & directoryAttribute) !== 0) {
            folders.push(path.join(folder, nameAt(page, start, bytesWritten)));
          } else {
            bytes += Number(page.readBigUInt64LE(start + record.size));
          }
        });
      }
    } finally {
      closeHandle(handle);
    }
  };
}
