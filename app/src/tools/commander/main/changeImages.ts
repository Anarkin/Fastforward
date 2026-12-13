import { randomBytes } from 'node:crypto';
import * as os from 'node:os';
import * as path from 'node:path';
import {
  heldRetries,
  isHeld,
  KeptBeside,
  saveFile as defaultSaveFile,
  type Saving,
} from '../../../lib/main/fileSaving';
import { fs, type FileHandle } from '../../../lib/main/files';
import { matchesImageFormat } from '../../../lib/main/imageFormat';
import { codeOf } from '../../../lib/shared/errors';
import { maxImageSize } from '../../../lib/shared/images';
import type { Sentence } from '../../../lib/shared/sentences';
import { strings } from '../../../lib/shared/strings';
import type { Page } from '../../../shell/main/toolContract';
import type { ChangeFileInfo, RenamePair } from '../shared/changeFiles';
import { storedSizeOf, type PixelSize } from '../shared/imageHeader';
import {
  exifWritableOutputMime,
  isActionableImagePlanItem,
  planImageChanges,
  sourceImageSpecOf,
  type ImageConfig,
  type ImageOutputMime,
  type ImagePlanItem,
} from '../shared/imagePlan';
import {
  isSafeRelative,
  relativeBaseOf,
  splitStemAndExt,
} from '../shared/renamePaths';
import {
  abortedError,
  isAbort,
  type ChangeImageBroker,
  type SourceSnapshot,
} from './changeImageBroker';
import { setFileTimes } from './fileTimes';
import type { MediaMetadataAccess } from './mediaMetadata';
import { renameUnlessTaken } from './renaming';

const maxConcurrentImageWorkers = 2;
const tempRemoveOptions = { force: true, maxRetries: 5, retryDelay: 100 };

export interface ImageBatchOutcome {
  readonly succeeded: number;
  readonly failed: number;
  readonly dateWarnings: number;
  readonly stopped: boolean;
  readonly beforeBytes: number;
  readonly afterBytes: number;
  readonly touched: readonly string[];
  readonly moved: readonly RenamePair[];
  readonly stranded: readonly string[];
}

export interface RunChangeImagesDeps {
  readonly folder: string;
  readonly tab: string;
  readonly page: Page | (() => Page);
  readonly items: readonly ChangeFileInfo[];
  readonly existingRelatives: readonly string[];
  readonly config: ImageConfig;
  readonly platform: NodeJS.Platform;
  readonly broker: ChangeImageBroker;
  readonly mediaMetadata?: MediaMetadataAccess | undefined;
  readonly saveFile?: (
    file: string,
    bytes: Uint8Array,
    saving?: Saving,
  ) => Promise<unknown>;
  readonly renameFile?: (from: string, to: string) => Promise<void>;
  readonly setTimes?: typeof setFileTimes;
  readonly signal: AbortSignal;
  readonly onProgress: (done: number, total: number, current: string) => void;
}

async function retryWhenHeld<T>(
  platform: NodeJS.Platform,
  action: () => Promise<T>,
): Promise<T> {
  if (platform !== 'win32') {
    return action();
  }
  for (const delay of heldRetries) {
    try {
      return await action();
    } catch (error) {
      if (!isHeld(error)) {
        throw error;
      }
    }
    await new Promise((resolve) => setTimeout(resolve, delay));
  }
  return action();
}

async function writeAllBytes(
  handle: FileHandle,
  bytes: Uint8Array,
): Promise<void> {
  for (let at = 0; at < bytes.length;) {
    const { bytesWritten } = await handle.write(
      bytes,
      at,
      bytes.length - at,
      at,
    );
    if (bytesWritten === 0) {
      throw new Error('Could not finish writing temporary image.');
    }
    at += bytesWritten;
  }
}

async function writeTempImage(
  dir: string,
  dotExt: string,
  bytes: Uint8Array,
): Promise<string> {
  for (let attempt = 0; attempt < 4; attempt++) {
    const candidate = path.join(
      dir,
      `.change-img-${randomBytes(8).toString('hex')}${dotExt}`,
    );
    let handle: FileHandle;
    try {
      handle = await fs.promises.open(candidate, 'wx', 0o600);
    } catch (error) {
      if (codeOf(error) === 'EEXIST' && attempt < 3) {
        continue;
      }
      throw error;
    }
    let open = true;
    try {
      await writeAllBytes(handle, bytes);
      open = false;
      await handle.close();
      return candidate;
    } catch (error) {
      if (open) {
        await handle.close().catch(() => undefined);
      }
      await fs.promises.rm(candidate, tempRemoveOptions).catch(() => undefined);
      throw error;
    }
  }
  throw new Error('Could not create temporary image file.');
}

async function freshTempPath(dir: string, dotExt: string): Promise<string> {
  for (let attempt = 0; attempt < 4; attempt++) {
    const candidate = path.join(
      dir,
      `.change-img-${randomBytes(12).toString('hex')}${dotExt}`,
    );
    if (!(await existsOnDisk(candidate))) {
      return candidate;
    }
  }
  throw new Error('Could not allocate temporary image path.');
}

function hasCompleteStructure(
  bytes: Uint8Array,
  expectedMime: ImageOutputMime,
  expectedSize: PixelSize,
): boolean {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (expectedMime === 'image/jpeg') {
    return (
      bytes.byteLength >= 4 &&
      bytes[bytes.byteLength - 2] === 0xff &&
      bytes[bytes.byteLength - 1] === 0xd9
    );
  }
  if (expectedMime === 'image/png') {
    return (
      bytes.byteLength >= 33 &&
      bytes[bytes.byteLength - 8] === 0x49 &&
      bytes[bytes.byteLength - 7] === 0x45 &&
      bytes[bytes.byteLength - 6] === 0x4e &&
      bytes[bytes.byteLength - 5] === 0x44
    );
  }
  if (expectedMime === 'image/webp') {
    if (bytes.byteLength < 12) {
      return false;
    }
    const riffSize = view.getUint32(4, true);
    return (
      riffSize >= 4 &&
      riffSize + 8 <= bytes.byteLength &&
      bytes.byteLength <= riffSize + 9
    );
  }
  return (
    view.getUint32(14, true) >= 40 &&
    bytes.byteLength >=
      view.getUint32(10, true) + expectedSize.width * expectedSize.height * 4
  );
}

export function verifyEncodedImage(
  bytes: Uint8Array | undefined,
  expectedMime: ImageOutputMime,
  expectedSize: PixelSize,
): Uint8Array {
  if (
    bytes === undefined ||
    bytes.byteLength === 0 ||
    bytes.byteLength > maxImageSize
  ) {
    throw new Error('Encoded image size is out of bounds.');
  }
  if (!matchesImageFormat(bytes, expectedMime)) {
    throw new Error('Encoded image signature does not match target format.');
  }
  const actual = storedSizeOf(bytes);
  if (
    actual === undefined ||
    actual.width !== expectedSize.width ||
    actual.height !== expectedSize.height
  ) {
    throw new Error('Encoded image dimensions do not match target size.');
  }
  if (!hasCompleteStructure(bytes, expectedMime, expectedSize)) {
    throw new Error('Encoded image appears truncated.');
  }
  return bytes;
}

async function readSourceSnapshot(full: string): Promise<SourceSnapshot> {
  const stat = await fs.promises.lstat(full, { bigint: true });
  if (stat.isSymbolicLink() || !stat.isFile()) {
    throw new Error('Source is not a regular file.');
  }
  if (Number(stat.size) > maxImageSize) {
    throw new Error('Source image exceeds maximum supported size.');
  }
  return {
    dev: stat.dev,
    ino: stat.ino,
    nlink: stat.nlink,
    mode: Number(stat.mode) & 0o7777,
    size: stat.size,
    mtimeNs: stat.mtimeNs,
    modifiedMs: Number(stat.mtimeMs),
    createdMs: Number(stat.birthtimeMs),
  };
}

async function assertSnapshotUnchanged(
  full: string,
  expected: SourceSnapshot,
): Promise<void> {
  const current = await fs.promises.lstat(full, { bigint: true });
  if (
    current.isSymbolicLink() ||
    !current.isFile() ||
    current.ino !== expected.ino ||
    current.size !== expected.size ||
    current.mtimeNs !== expected.mtimeNs
  ) {
    throw new Error('Source image changed on disk while resizing.');
  }
}

async function existsOnDisk(file: string): Promise<boolean> {
  try {
    await fs.promises.lstat(file, { bigint: true });
    return true;
  } catch (error) {
    if (codeOf(error) === 'ENOENT') {
      return false;
    }
    throw error;
  }
}

async function attachCopiedMetadata(
  sourceFull: string,
  snapshot: SourceSnapshot,
  encoded: Uint8Array,
  dotExt: string,
  targetMime: ImageOutputMime,
  targetSize: PixelSize,
  copyMetadata: NonNullable<MediaMetadataAccess['copyMetadata']>,
  signal: AbortSignal,
): Promise<Uint8Array> {
  await assertSnapshotUnchanged(sourceFull, snapshot);
  const metaTemp = await writeTempImage(os.tmpdir(), dotExt || '.jpg', encoded);
  try {
    await copyMetadata(sourceFull, metaTemp, targetSize, signal);
    if (signal.aborted) {
      throw abortedError();
    }
    const withMeta = new Uint8Array(await fs.promises.readFile(metaTemp));
    return verifyEncodedImage(withMeta, targetMime, targetSize);
  } finally {
    await fs.promises.rm(metaTemp, tempRemoveOptions).catch(() => undefined);
    await fs.promises
      .rm(`${metaTemp}_exiftool_tmp`, tempRemoveOptions)
      .catch(() => undefined);
  }
}

async function processOneImage(
  item: ImagePlanItem,
  deps: RunChangeImagesDeps,
  claimedHardLinks: Set<string>,
  onCommitted: (relative: string) => void,
  onStranded: (beside: string) => void,
): Promise<{
  readonly beforeBytes: number;
  readonly afterBytes: number;
  readonly dateWarning?: true;
  readonly moved?: RenamePair | undefined;
}> {
  const { folder, tab, config, platform, broker, mediaMetadata, signal } = deps;
  const targetSize = item.targetSize;
  const sourceSize = item.sourceSize;
  const targetMime = item.targetMime;
  if (
    targetSize === undefined ||
    sourceSize === undefined ||
    targetMime === undefined ||
    !isSafeRelative(item.relative, platform) ||
    !isSafeRelative(item.targetRelative, platform)
  ) {
    throw new Error('Invalid image resize target.');
  }
  const spec = sourceImageSpecOf(item.relative);
  if (spec === undefined) {
    throw new Error('Unsupported source image format.');
  }
  const sourceFull = path.join(folder, item.relative);
  const targetFull = path.join(folder, item.targetRelative);
  const snapshot = await readSourceSnapshot(sourceFull);

  if (item.samePath && snapshot.nlink > 1n && snapshot.ino !== 0n) {
    const linkKey = `${snapshot.dev}:${snapshot.ino}`;
    if (claimedHardLinks.has(linkKey)) {
      throw new Error('Duplicate hard-linked image in batch.');
    }
    claimedHardLinks.add(linkKey);
  }

  if (config.outputMode === 'overwrite') {
    await fs.promises.access(sourceFull, fs.constants.W_OK);
  }
  if (!item.samePath && (await existsOnDisk(targetFull))) {
    throw Object.assign(new Error('Target file already exists.'), {
      code: 'EEXIST',
    });
  }

  const activePage = typeof deps.page === 'function' ? deps.page() : deps.page;
  const reply = await broker.request(
    activePage,
    {
      tab,
      sourceFull,
      sourceMime: spec.sourceMime,
      snapshot,
      expectedSourceWidth: sourceSize.width,
      expectedSourceHeight: sourceSize.height,
      ...(item.sourceOrientation !== undefined && {
        sourceOrientation: item.sourceOrientation,
      }),
      targetWidth: targetSize.width,
      targetHeight: targetSize.height,
      mimeType: targetMime,
      quality: item.quality,
    },
    signal,
  );
  if (signal.aborted) {
    throw abortedError();
  }
  if (!reply.ok) {
    throw new Error(reply.error || 'Could not resize image.');
  }
  const encoded = verifyEncodedImage(reply.bytes, targetMime, targetSize);

  const copyMetadata =
    config.keepMetadata && exifWritableOutputMime(targetMime)
      ? mediaMetadata?.copyMetadata
      : undefined;
  const { dotExt } = splitStemAndExt(item.targetName, false);
  const finalBytes =
    copyMetadata !== undefined
      ? await attachCopiedMetadata(
          sourceFull,
          snapshot,
          encoded,
          dotExt,
          targetMime,
          targetSize,
          copyMetadata,
          signal,
        )
      : encoded;

  const targetDir = path.dirname(targetFull);
  const writeTimes = deps.setTimes ?? setFileTimes;
  const applyTimes = async (file: string) => {
    if (!config.keepDates) {
      return;
    }
    await writeTimes(file, {
      modified: snapshot.modifiedMs,
      ...(platform === 'win32' &&
        snapshot.createdMs > 0 && { created: snapshot.createdMs }),
    });
  };
  const save = deps.saveFile ?? defaultSaveFile;

  if (item.samePath) {
    try {
      await save(sourceFull, finalBytes, {
        beforeCommit: async () => {
          if (signal.aborted) {
            throw abortedError();
          }
          await assertSnapshotUnchanged(sourceFull, snapshot);
        },
      });
    } catch (error) {
      if (error instanceof KeptBeside) {
        onStranded(path.basename(error.beside));
      }
      throw error;
    }
    onCommitted(item.relative);
    let dateWarning: true | undefined;
    try {
      await applyTimes(sourceFull);
    } catch {
      dateWarning = true;
    }
    return {
      beforeBytes: Number(snapshot.size),
      afterBytes: finalBytes.byteLength,
      ...(dateWarning !== undefined && { dateWarning }),
    };
  }

  let tempFull: string | undefined;
  try {
    if (signal.aborted) {
      throw abortedError();
    }
    if (config.outputMode === 'overwrite') {
      await assertSnapshotUnchanged(sourceFull, snapshot);
    }
    tempFull = await freshTempPath(targetDir, dotExt || '.jpg');
    try {
      await save(tempFull, finalBytes);
    } catch (error) {
      if (error instanceof KeptBeside) {
        await fs.promises
          .rm(error.beside, tempRemoveOptions)
          .catch(() => undefined);
      }
      throw error;
    }
    if (platform !== 'win32' && config.outputMode === 'overwrite') {
      await fs.promises
        .chmod(tempFull, snapshot.mode & 0o666)
        .catch(() => undefined);
    }
    let dateWarning: true | undefined;
    try {
      await applyTimes(tempFull);
    } catch {
      dateWarning = true;
    }
    if (signal.aborted) {
      throw abortedError();
    }
    if (config.outputMode === 'overwrite') {
      await assertSnapshotUnchanged(sourceFull, snapshot);
    }
    const rawMove =
      deps.renameFile ??
      ((from: string, to: string) => renameUnlessTaken(from, to, platform));
    const readyTemp = tempFull;
    await retryWhenHeld(platform, () => rawMove(readyTemp, targetFull));
    tempFull = undefined;
    onCommitted(item.targetRelative);

    let moved: RenamePair | undefined;
    if (config.outputMode === 'overwrite') {
      await assertSnapshotUnchanged(sourceFull, snapshot);
      try {
        await retryWhenHeld(platform, () => fs.promises.unlink(sourceFull));
      } catch (error) {
        if (codeOf(error) !== 'ENOENT') {
          throw error;
        }
      }
      moved = { from: item.relative, to: item.targetRelative };
    }
    return {
      beforeBytes: Number(snapshot.size),
      afterBytes: finalBytes.byteLength,
      ...(dateWarning !== undefined && { dateWarning }),
      ...(moved !== undefined && { moved }),
    };
  } finally {
    if (tempFull !== undefined) {
      await fs.promises.rm(tempFull, tempRemoveOptions).catch(() => undefined);
    }
  }
}

const emptyOutcome: ImageBatchOutcome = {
  succeeded: 0,
  failed: 0,
  dateWarnings: 0,
  stopped: false,
  beforeBytes: 0,
  afterBytes: 0,
  touched: [],
  moved: [],
  stranded: [],
};

export async function runChangeImages(
  deps: RunChangeImagesDeps,
): Promise<ImageBatchOutcome> {
  const plan = planImageChanges(
    deps.items,
    deps.config,
    deps.platform,
    false,
    new Set(deps.existingRelatives),
  );
  if (plan.errorCount > 0) {
    return emptyOutcome;
  }
  const actionable = plan.items.filter(isActionableImagePlanItem);
  if (actionable.length === 0) {
    return emptyOutcome;
  }

  let nextIndex = 0;
  let completedCount = 0;
  let succeeded = 0;
  let failed = 0;
  let dateWarnings = 0;
  let stopped = false;
  let beforeBytes = 0;
  let afterBytes = 0;
  const touched: string[] = [];
  const moved: RenamePair[] = [];
  const stranded: string[] = [];
  const claimedHardLinks = new Set<string>();

  const worker = async (): Promise<void> => {
    while (true) {
      if (deps.signal.aborted || stopped) {
        stopped = true;
        return;
      }
      const index = nextIndex;
      if (index >= actionable.length) {
        return;
      }
      nextIndex++;
      const item = actionable[index];
      const baseName = relativeBaseOf(item.relative, deps.platform);
      deps.onProgress(completedCount, actionable.length, baseName);
      try {
        const result = await processOneImage(
          item,
          deps,
          claimedHardLinks,
          (relative) => {
            touched.push(relative);
          },
          (beside) => {
            stranded.push(beside);
          },
        );
        succeeded++;
        if (result.dateWarning) {
          dateWarnings++;
        }
        beforeBytes += result.beforeBytes;
        afterBytes += result.afterBytes;
        if (result.moved !== undefined) {
          moved.push(result.moved);
        }
        completedCount++;
        if (!deps.signal.aborted && !stopped) {
          deps.onProgress(completedCount, actionable.length, baseName);
        }
      } catch (error) {
        if (isAbort(error) || deps.signal.aborted) {
          stopped = true;
          return;
        }
        failed++;
        completedCount++;
        if (!deps.signal.aborted && !stopped) {
          deps.onProgress(completedCount, actionable.length, baseName);
        }
      }
    }
  };

  const workerCount = Math.min(maxConcurrentImageWorkers, actionable.length);
  await Promise.all(Array.from({ length: workerCount }, () => worker()));

  return {
    succeeded,
    failed,
    dateWarnings,
    stopped,
    beforeBytes,
    afterBytes,
    touched,
    moved,
    stranded,
  };
}

export function changeImagesNotice(
  outcome: ImageBatchOutcome,
  copy = false,
):
  | { readonly level: 'info' | 'error'; readonly message: string | Sentence }
  | undefined {
  if (outcome.stranded.length > 0) {
    return {
      level: 'error',
      message: strings.commander.changeImagesStranded(
        outcome.succeeded,
        outcome.failed,
        outcome.stranded,
      ),
    };
  }
  if (outcome.stopped) {
    return {
      level: outcome.failed > 0 ? 'error' : 'info',
      message: strings.commander.changeImagesStopped(
        outcome.succeeded,
        outcome.failed,
        copy,
      ),
    };
  }
  if (outcome.failed > 0) {
    return {
      level: 'error',
      message: strings.commander.changeImagesPartial(
        outcome.succeeded,
        outcome.failed,
        copy,
      ),
    };
  }
  if (outcome.dateWarnings > 0 && outcome.succeeded > 0) {
    return {
      level: 'error',
      message: strings.commander.changeImagesDateWarning(
        outcome.succeeded,
        outcome.dateWarnings,
        copy,
      ),
    };
  }
  if (outcome.succeeded > 0) {
    return {
      level: 'info',
      message: strings.commander.changeImagesCount(
        outcome.succeeded,
        outcome.beforeBytes,
        outcome.afterBytes,
        copy,
      ),
    };
  }
  return undefined;
}
