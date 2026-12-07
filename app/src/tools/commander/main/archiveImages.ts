import { fs } from '../../../lib/main/files';
import * as path from 'node:path';
import { maxImageSize } from '../../../lib/shared/images';
import { isInside } from './archiveFiles';
import { entryParts } from './archiveTree';
import type { ArchiveAccess, OpenedArchive } from './archives';
import { removed } from './workFolders';

type Answer = (bytes: Buffer | undefined) => void;

async function readSafeImage(
  folder: string,
  realFolder: string,
  item: string,
): Promise<Buffer | undefined> {
  const parts = entryParts(item);
  if (
    parts.length === 0 ||
    (process.platform === 'win32' && parts.some((part) => part.includes(':')))
  ) {
    return undefined;
  }
  const resolvedFolder = path.resolve(folder);
  const candidate = path.resolve(path.join(resolvedFolder, ...parts));
  if (!isInside(resolvedFolder, candidate)) {
    return undefined;
  }
  try {
    const stats = await fs.promises.lstat(candidate);
    if (
      stats.isSymbolicLink() ||
      !stats.isFile() ||
      stats.size > maxImageSize
    ) {
      return undefined;
    }
    const realTarget = await fs.promises.realpath(candidate);
    if (!isInside(realFolder, realTarget)) {
      return undefined;
    }
    const bytes = await fs.promises.readFile(realTarget);
    return bytes.length <= maxImageSize ? bytes : undefined;
  } catch {
    return undefined;
  }
}

export class ArchiveImages {
  private readonly waiting = new Map<OpenedArchive, Map<string, Answer[]>>();
  private readonly taking = new Set<OpenedArchive>();

  constructor(private readonly archives: ArchiveAccess) {}

  read(archive: OpenedArchive, item: string): Promise<Buffer | undefined> {
    return new Promise((resolve) => {
      const waiting = this.waiting.get(archive) ?? new Map<string, Answer[]>();
      this.waiting.set(archive, waiting);
      waiting.set(item, [...(waiting.get(item) ?? []), resolve]);
      if (!this.taking.has(archive)) {
        this.taking.add(archive);
        setImmediate(() => void this.takeOut(archive));
      }
    });
  }

  private async takeOut(archive: OpenedArchive): Promise<void> {
    try {
      for (
        let waiting = this.waiting.get(archive);
        waiting !== undefined;
        waiting = this.waiting.get(archive)
      ) {
        this.waiting.delete(archive);
        await this.taken(archive, waiting);
      }
    } finally {
      this.taking.delete(archive);
    }
  }

  private async taken(
    archive: OpenedArchive,
    waiting: ReadonlyMap<string, readonly Answer[]>,
  ): Promise<void> {
    const extracted = await this.archives
      .extract(archive, [...waiting.keys()])
      .catch(() => undefined);
    const folder =
      extracted?.kind === 'extracted' ? extracted.folder : undefined;
    const read: (Buffer | undefined)[] = [];
    if (folder !== undefined) {
      const realFolder = await fs.promises
        .realpath(folder)
        .catch(() => undefined);
      if (realFolder !== undefined) {
        read.push(
          ...(await Promise.all(
            [...waiting.keys()].map((item) =>
              readSafeImage(folder, realFolder, item),
            ),
          )),
        );
      }
      await removed(folder).catch(() => undefined);
    }
    for (const [at, answers] of [...waiting.values()].entries()) {
      for (const answer of answers) {
        answer(read[at]);
      }
    }
  }
}
