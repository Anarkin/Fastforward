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
  const bytes = Buffer.concat(chunks, totalBytes);
  let failed: FailedSave | undefined;
  for (const folder of new Set([
    access.saveFolder(),
    ...(access.otherFolders?.() ?? []),
  ])) {
    let file = path.join(folder, timestampFileName(extension, startedAt));
    try {
      await (access.ensureFolder ?? madeFolder)(folder);
      file = await nextSavePath(folder, extension, {
        at: startedAt,
        ...(access.exists !== undefined && { exists: access.exists }),
      });
      await access.saveFile(file, bytes);
      return { file, failed };
    } catch (error) {
      failed ??= { file, reason: reasonOf(error) };
    }
  }
  return { file: undefined, failed };
}
