import * as path from 'node:path';
import { reasonOf } from '../../../lib/main/reasons';
import {
  madeFolder,
  nextSavePath,
  timestampFileName,
} from '../../../lib/main/saveFolder';
import type { Sentence } from '../../../lib/shared/sentences';
import type { VideoExtension } from '../shared/protocol';

export interface RecordingAccess {
  readonly saveFolder: () => string;
  readonly otherFolders?: () => readonly string[];
  readonly ensureFolder?: (folder: string) => Promise<void>;
  readonly exists?: (file: string) => Promise<boolean>;
  readonly saveFile: (file: string, bytes: Uint8Array) => Promise<unknown>;
}

export interface Footage {
  readonly startedAt: Date;
  readonly chunks: readonly Uint8Array[];
  readonly totalBytes: number;
}

interface FailedSave {
  readonly file: string;
  readonly reason: Sentence;
}

export interface SavedRecording {
  readonly file: string | undefined;
  readonly failed: FailedSave | undefined;
}

const webmStart = [0x1a, 0x45, 0xdf, 0xa3];

export const extensionOf = ({ chunks }: Footage): VideoExtension =>
  webmStart.every((byte, at) => chunks[0]?.[at] === byte) ? 'webm' : 'mp4';

export async function savedRecording(
  access: RecordingAccess,
  { startedAt, chunks, totalBytes }: Footage,
  extension: VideoExtension,
): Promise<SavedRecording> {
  const fileName = timestampFileName(extension, startedAt);
  let primaryFolder: string | undefined;
  let failed: FailedSave | undefined;
  try {
    primaryFolder = access.saveFolder();
  } catch (error) {
    failed = { file: fileName, reason: reasonOf(error) };
  }
  let bytes: Uint8Array;
  try {
    bytes = Buffer.concat(chunks, totalBytes);
  } catch (error) {
    const file =
      primaryFolder === undefined
        ? fileName
        : path.join(primaryFolder, fileName);
    return {
      file: undefined,
      failed: failed ?? { file, reason: reasonOf(error) },
    };
  }
  const tried = new Set<string>();
  const tryFolder = async (folder: string): Promise<string | undefined> => {
    if (tried.has(folder)) {
      return undefined;
    }
    tried.add(folder);
    let file = path.join(folder, fileName);
    try {
      await (access.ensureFolder ?? madeFolder)(folder);
      file = await nextSavePath(folder, extension, {
        at: startedAt,
        ...(access.exists !== undefined && { exists: access.exists }),
      });
      await access.saveFile(file, bytes);
      return file;
    } catch (error) {
      failed ??= { file, reason: reasonOf(error) };
      return undefined;
    }
  };
  if (primaryFolder !== undefined) {
    const saved = await tryFolder(primaryFolder);
    if (saved !== undefined) {
      return { file: saved, failed };
    }
  }
  let others: readonly string[] = [];
  try {
    others = access.otherFolders?.() ?? [];
  } catch (error) {
    failed ??= { file: fileName, reason: reasonOf(error) };
  }
  for (const folder of others) {
    const saved = await tryFolder(folder);
    if (saved !== undefined) {
      return { file: saved, failed };
    }
  }
  return { file: undefined, failed };
}
