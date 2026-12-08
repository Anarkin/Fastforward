import * as path from 'node:path';
import { fs } from '../../../lib/main/files';
import type { Dirent, Stats } from '../../../lib/main/files';
import type { Entry } from '../shared/protocol';
import { anyoneRuns } from './nodeFileSystem';
import type { DirectoryKoffi } from './sizeReaders';
import {
  backupSemantics,
  closeHandleSignature,
  cloudAttributes,
  createFileSignature,
  directoryAttribute,
  eachOnPage,
  fileTimeTicksPerMilli,
  fullDirectoryInformation,
  hiddenAttribute,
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
  unixEpochInFileTime,
} from './windowsDirectory';

export type SearchFolderReader = (
  folder: string,
  stopped?: () => boolean,
) => readonly Entry[] | undefined;

function statsOf(file: string, follow: boolean): Stats | undefined {
  try {
    return follow ? fs.statSync(file) : fs.lstatSync(file);
  } catch {
    return undefined;
  }
}

export function nodeSearchReader(): SearchFolderReader {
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
    const entries: Entry[] = [];
    for (const each of found) {
      if (stopped?.() === true) {
        return undefined;
      }
      const link = each.isSymbolicLink();
      const stats = statsOf(path.join(folder, each.name), link);
      const isFolder = stats?.isDirectory() ?? each.isDirectory();
      const unixFile =
        process.platform !== 'win32' && stats !== undefined && !isFolder;
      entries.push({
        name: each.name,
        folder: isFolder,
        link,
        hidden: each.name.startsWith('.'),
        size: stats === undefined || isFolder ? undefined : stats.size,
        modified: stats?.mtimeMs,
        ...(unixFile &&
          stats.size > 0 &&
          stats.blocks === 0 && { online: true }),
        ...(unixFile &&
          (stats.mode & anyoneRuns) !== 0 && { executable: true }),
      });
    }
    return entries;
  };
}

export function windowsSearchReader(koffi: DirectoryKoffi): SearchFolderReader {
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
      const entries: Entry[] = [];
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
          return entries;
        }
        if (result !== 0) {
          return undefined;
        }
        const bytesWritten = Math.min(
          page.length,
          Number(status.readBigUInt64LE(8)),
        );
        if (bytesWritten < record.name) {
          return entries;
        }
        eachOnPage(page, bytesWritten, (start) => {
          const name = nameAt(page, start, bytesWritten);
          const attributes = page.readUInt32LE(start + record.attributes);
          const reparseTag = page.readUInt32LE(start + record.reparseTag);
          const isFolder = (attributes & directoryAttribute) !== 0;
          const link = isLink(attributes, reparseTag);
          const hidden = (attributes & hiddenAttribute) !== 0;
          const online = (attributes & cloudAttributes) !== 0;
          const size = Number(page.readBigUInt64LE(start + record.size));
          const modified = Number(
            (page.readBigUInt64LE(start + record.modified) -
              unixEpochInFileTime) /
              fileTimeTicksPerMilli,
          );
          if (!link) {
            entries.push({
              name,
              folder: isFolder,
              link,
              hidden,
              size: isFolder ? undefined : size,
              modified,
              ...(online && !isFolder && { online: true }),
            });
            return;
          }
          const target = statsOf(path.join(folder, name), true);
          entries.push({
            name,
            folder: target?.isDirectory() ?? isFolder,
            link,
            hidden,
            size:
              target === undefined || target.isDirectory()
                ? undefined
                : target.size,
            modified: target?.mtimeMs ?? modified,
          });
        });
      }
    } finally {
      closeHandle(handle);
    }
  };
}
