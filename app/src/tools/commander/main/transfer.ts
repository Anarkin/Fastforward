import { codeOf, hasCode } from '../../../lib/shared/errors';
import { fs } from '../../../lib/main/files';
import type { BigIntStats, Dirent, FileHandle } from '../../../lib/main/files';
import * as path from 'node:path';
import type { Clash, ClashAnswer, TransferProgress } from '../shared/transfers';
import { strings } from '../../../lib/shared/strings';
import { unlinked, type TransferEnd } from './deletion';
import { linkFolderTest, type LinkFolder } from './linkFolders';
import { reasonOf } from '../../../lib/main/reasons';
import { renameUnlessTaken } from './renaming';
import {
  freeName,
  identityOf,
  ignored,
  lockedAgain,
  ownerWrites,
  partOf,
  partRetries,
  replaceTarget,
  sameItem,
  sideOf,
  statsOf,
  targetStatsOf,
  unchanged,
} from './transferFiles';
import {
  attributesIn,
  copyWindowsMetadata,
  keepAttributes,
  isDirectoryLinkOnWindows,
} from './windowsFileMetadata';

export interface TransferPlan {
  readonly sources: readonly string[];
  readonly target: string;
  readonly move: boolean;
  readonly as?: string;
  readonly deletes?: true;
}

export interface ClashReply {
  readonly answer: ClashAnswer | 'stop';
  readonly all: boolean;
}

export interface TransferEvents {
  readonly progress: (progress: TransferProgress) => void;
  readonly clash: (clash: Clash) => Promise<ClashReply>;
  readonly failed: (name: string, reason: string) => void;
}

export interface TransferOptions {
  readonly stopped: () => boolean;
  readonly rename?: (from: string, to: string) => Promise<void>;
  readonly cloning?: boolean;
  readonly piecesFrom?: number;
  readonly pieceBytes?: number;
  readonly now?: () => number;
  readonly progressEvery?: number;
  readonly linkFolder?: LinkFolder;
  readonly partOf?: (target: string) => string;
}

interface Count {
  readonly files: number;
  readonly bytes: number;
}

const none: Count = { files: 0, bytes: 0 };

class Stopped extends Error {}

class Transfer {
  private readonly counts = new Map<string, Count>();
  private files = 0;
  private bytes = 0;
  private totalFiles = 0;
  private totalBytes = 0;
  private current: string | undefined;
  private reported = Number.NEGATIVE_INFINITY;
  private always: ClashAnswer | undefined;
  private readonly made = new Set<string>();
  private readonly rename: (from: string, to: string) => Promise<void>;
  private readonly renameFree: (from: string, to: string) => Promise<void>;
  private readonly now: () => number;
  private readonly linkFolder: LinkFolder;
  private readonly makePart: (target: string) => string;

  constructor(
    private readonly plan: TransferPlan,
    private readonly events: TransferEvents,
    private readonly options: TransferOptions,
  ) {
    this.rename = options.rename ?? fs.promises.rename;
    this.renameFree = options.rename ?? renameUnlessTaken;
    this.now = options.now ?? Date.now;
    this.linkFolder = options.linkFolder ?? linkFolderTest();
    this.makePart = options.partOf ?? partOf;
  }

  async run(): Promise<TransferEnd> {
    try {
      const left = this.plan.move
        ? await this.renamedWhole()
        : this.plan.sources;
      for (const source of left) {
        if (this.targetOf(source) === undefined) {
          continue;
        }
        const count = await this.count(source);
        this.totalFiles += count.files;
        this.totalBytes += count.bytes;
      }
      this.report(true);
      for (const source of left) {
        const target = this.targetOf(source);
        if (target === undefined) {
          this.events.failed(source, strings.commander.notCopied);
          continue;
        }
        await this.item(source, target, true);
      }
      this.report(true);
      return 'done';
    } catch (error) {
      if (error instanceof Stopped) {
        this.report(true);
        return 'stopped';
      }
      throw error;
    }
  }

  private targetOf(source: string): string | undefined {
    const base = this.plan.as ?? path.parse(source).base;
    if (
      base === '' ||
      base === '.' ||
      base === '..' ||
      base.includes('/') ||
      (process.platform === 'win32' && base.includes('\\'))
    ) {
      return undefined;
    }
    return path.join(this.plan.target, base);
  }

  private nameOf(target: string): string {
    return path.relative(this.plan.target, target);
  }

  private stopIfAsked(): void {
    if (this.options.stopped()) {
      throw new Stopped();
    }
  }

  private report(always = false): void {
    const now = this.now();
    if (!always && now - this.reported < (this.options.progressEvery ?? 100)) {
      return;
    }
    this.reported = now;
    this.events.progress({
      files: this.files,
      totalFiles: this.totalFiles,
      bytes: this.bytes,
      totalBytes: this.totalBytes,
      ...(this.current !== undefined && { current: this.current }),
    });
  }

  private passed({ files, bytes }: Count): void {
    this.files += files;
    this.bytes += bytes;
    this.report();
  }

  private failed(name: string, error: unknown): void {
    this.events.failed(name, reasonOf(error));
  }

  private async renamedWhole(): Promise<string[]> {
    const left: string[] = [];
    for (const source of this.plan.sources) {
      this.stopIfAsked();
      const target = this.targetOf(source);
      if (target === undefined) {
        this.events.failed(source, strings.commander.notCopied);
        continue;
      }
      const there = await targetStatsOf(target).catch(() => 'unknown');
      if (there !== undefined) {
        left.push(source);
        continue;
      }
      try {
        await this.renameFree(source, target);
      } catch (error) {
        if (codeOf(error) === 'EXDEV') {
          left.push(source);
        } else {
          this.failed(this.nameOf(target), error);
        }
      }
    }
    return left;
  }

  private async count(source: string): Promise<Count> {
    const stats = await statsOf(source);
    return stats === undefined ? none : this.countWith(source, stats);
  }

  private async countWith(
    source: string,
    stats: BigIntStats,
    listedAsLink?: boolean,
  ): Promise<Count> {
    if (!stats.isDirectory()) {
      return { files: 1, bytes: stats.isFile() ? Number(stats.size) : 0 };
    }
    if (await this.linkFolder(source, listedAsLink)) {
      return none;
    }
    let entries: Dirent[];
    try {
      entries = await fs.promises.readdir(source, { withFileTypes: true });
    } catch {
      return none;
    }
    const children = entries.map((entry) => path.join(source, entry.name));
    const found = await Promise.all(children.map(statsOf));
    let files = 0;
    let bytes = 0;
    for (const [index, child] of children.entries()) {
      const each = found[index];
      if (each !== undefined) {
        const count = await this.countWith(
          child,
          each,
          entries[index]?.isSymbolicLink(),
        );
        files += count.files;
        bytes += count.bytes;
      }
    }
    const count = { files, bytes };
    this.counts.set(source, count);
    return count;
  }

  private countOf(source: string, stats: BigIntStats): Count {
    if (stats.isDirectory()) {
      return this.counts.get(source) ?? none;
    }
    return { files: 1, bytes: stats.isFile() ? Number(stats.size) : 0 };
  }

  private async answerTo(
    name: string,
    source: BigIntStats,
    target: BigIntStats,
    { itself, keptAs }: { readonly itself: boolean; readonly keptAs: string },
  ): Promise<ClashAnswer> {
    if (this.always !== undefined) {
      return this.always;
    }
    this.stopIfAsked();
    this.report(true);
    const reply = await this.events.clash({
      name,
      source: sideOf(source),
      target: sideOf(target),
      keptAs,
      ...(itself && { itself }),
    });
    this.stopIfAsked();
    if (reply.answer === 'stop') {
      throw new Stopped();
    }
    if (reply.all) {
      this.always = reply.answer;
    }
    return reply.answer;
  }

  private async item(
    source: string,
    target: string,
    renaming: boolean,
    listedAsLink?: boolean,
  ): Promise<void> {
    this.stopIfAsked();
    const name = this.nameOf(target);
    let from: BigIntStats;
    try {
      from = await fs.promises.lstat(source, { bigint: true });
    } catch (error) {
      this.failed(name, error);
      return;
    }
    if (from.isDirectory() && (await this.linkFolder(source, listedAsLink))) {
      this.events.failed(name, strings.commander.mountedFolder);
      return;
    }
    let there: BigIntStats | undefined;
    try {
      there = await targetStatsOf(target);
    } catch (error) {
      this.failed(name, error);
      return;
    }
    let into = target;
    let overwrite = false;
    let unlocked: BigIntStats | undefined;
    if (there !== undefined) {
      const itself = await sameItem(source, target);
      if (itself && this.plan.move) {
        this.itselfThere(name, source, from);
        return;
      }
      if (!itself && from.isDirectory() && there.isDirectory()) {
        await this.merge(source, target, renaming);
        return;
      }
      if (!itself && (from.isDirectory() || there.isDirectory())) {
        this.events.failed(
          name,
          there.isDirectory()
            ? strings.commander.folderThere
            : strings.commander.fileThere,
        );
        this.passed(this.countOf(source, from));
        return;
      }
      const folder = from.isDirectory();
      const answer = await this.answerTo(name, from, there, {
        itself,
        keptAs: this.nameOf(await freeName(target, folder)),
      });
      if (answer === 'skip') {
        this.passed(this.countOf(source, from));
        return;
      }
      if (itself && answer === 'overwrite') {
        this.itselfThere(name, source, from);
        return;
      }
      if (answer === 'keepBoth') {
        into = await freeName(target, folder);
      } else {
        overwrite = true;
        if (
          !there.isSymbolicLink() &&
          (Number(there.mode) & ownerWrites) === 0
        ) {
          await fs.promises
            .chmod(target, Number(there.mode) | ownerWrites)
            .catch(ignored);
          unlocked = there;
        }
      }
    }
    let replaced = false;
    try {
      replaced = await this.placed(
        source,
        target,
        into,
        from,
        overwrite,
        renaming,
      );
    } finally {
      if (unlocked !== undefined && !replaced) {
        await lockedAgain(target, unlocked);
      }
    }
  }

  private itselfThere(name: string, source: string, from: BigIntStats): void {
    this.events.failed(name, strings.commander.itselfThere);
    this.passed(this.countOf(source, from));
  }

  private async placed(
    source: string,
    target: string,
    into: string,
    from: BigIntStats,
    overwrite: boolean,
    renaming: boolean,
  ): Promise<boolean> {
    const name = this.nameOf(target);
    if (this.plan.move && renaming) {
      try {
        await (overwrite
          ? replaceTarget(source, into, this.rename)
          : this.renameFree(source, into));
        this.passed(this.countOf(source, from));
        return true;
      } catch (error) {
        if (codeOf(error) !== 'EXDEV') {
          this.failed(name, error);
          this.passed(this.countOf(source, from));
          return false;
        }
      }
    }
    if (from.isDirectory()) {
      await this.copyFolder(source, into, from);
      return false;
    }
    if (from.isSymbolicLink()) {
      return this.copyLink(source, into, overwrite, name);
    }
    if (from.isFile()) {
      return this.copyFile(source, into, from, overwrite, name);
    }
    this.events.failed(name, strings.commander.notCopied);
    this.passed({ files: 1, bytes: 0 });
    return false;
  }

  private async merge(
    source: string,
    target: string,
    renaming: boolean,
  ): Promise<void> {
    let entries: Dirent[];
    try {
      entries = await fs.promises.readdir(source, { withFileTypes: true });
    } catch (error) {
      this.failed(this.nameOf(target), error);
      return;
    }
    for (const entry of entries) {
      await this.item(
        path.join(source, entry.name),
        path.join(target, entry.name),
        renaming,
        entry.isSymbolicLink(),
      );
    }
    if (this.plan.move) {
      try {
        await fs.promises.rmdir(source);
      } catch (error) {
        if (!hasCode(error, 'ENOTEMPTY', 'EEXIST', 'ENOENT')) {
          this.failed(this.nameOf(target), error);
        }
      }
    }
  }

  private async copyFolder(
    source: string,
    target: string,
    stats: BigIntStats,
  ): Promise<void> {
    const was = await identityOf(source);
    if (was !== undefined && this.made.has(was)) {
      this.events.failed(this.nameOf(target), strings.commander.madeByThisCopy);
      this.passed(this.countOf(source, stats));
      return;
    }
    try {
      await fs.promises.mkdir(target);
      const madeHere = await identityOf(target);
      if (madeHere !== undefined) {
        this.made.add(madeHere);
      }
    } catch (error) {
      this.failed(this.nameOf(target), error);
      this.passed(this.countOf(source, stats));
      return;
    }
    const attributes =
      process.platform === 'win32' ? attributesIn(source) : undefined;
    await this.merge(source, target, false);
    await fs.promises.utimes(target, stats.atime, stats.mtime).catch(ignored);
    if (process.platform === 'win32') {
      keepAttributes(target, attributes);
    } else {
      await fs.promises
        .chmod(target, Number(stats.mode) & 0o7777)
        .catch(ignored);
    }
  }

  private async copyLink(
    source: string,
    target: string,
    overwrite: boolean,
    name: string,
  ): Promise<boolean> {
    let replaced = false;
    try {
      const pointed = await fs.promises.readlink(source);
      const folder =
        (
          await fs.promises.stat(source).catch(() => undefined)
        )?.isDirectory() ?? isDirectoryLinkOnWindows(source);
      for (let attempt = 0; ; attempt++) {
        const into = overwrite ? this.makePart(target) : target;
        let made = false;
        try {
          await fs.promises
            .symlink(pointed, into, folder ? 'dir' : 'file')
            .catch((error: unknown) => {
              if (
                process.platform !== 'win32' ||
                !folder ||
                !path.isAbsolute(pointed) ||
                codeOf(error) !== 'EPERM'
              ) {
                throw error;
              }
              return fs.promises.symlink(pointed, into, 'junction');
            });
          made = true;
          if (into !== target) {
            await replaceTarget(into, target, fs.promises.rename);
            made = false;
          }
          replaced = true;
          break;
        } catch (error) {
          if (into !== target && made) {
            await unlinked(into).catch(ignored);
          }
          if (
            into !== target &&
            !made &&
            codeOf(error) === 'EEXIST' &&
            attempt + 1 < partRetries
          ) {
            continue;
          }
          throw error;
        }
      }
      if (this.plan.move) {
        await unlinked(source);
      }
    } catch (error) {
      this.failed(name, error);
    }
    this.passed({ files: 1, bytes: 0 });
    return replaced;
  }

  private async copyFile(
    source: string,
    target: string,
    stats: BigIntStats,
    overwrite: boolean,
    name: string,
  ): Promise<boolean> {
    this.current = source;
    const bytesBefore = this.bytes;
    const size = Number(stats.size);
    const mode = Number(stats.mode) & 0o7777;
    const readOnly = (mode & ownerWrites) === 0;
    try {
      for (let attempt = 0; ; attempt++) {
        const into = this.makePart(target);
        let created = false;
        try {
          let copiedInPieces = false;
          if (size >= (this.options.piecesFrom ?? 16 * 1024 * 1024)) {
            copiedInPieces = await this.copyLarge(source, into);
            created = true;
          } else {
            try {
              await fs.promises.copyFile(
                source,
                into,
                fs.constants.COPYFILE_FICLONE | fs.constants.COPYFILE_EXCL,
              );
              created = true;
            } catch (copyError) {
              if (codeOf(copyError) !== 'EEXIST') {
                created = true;
              }
              throw copyError;
            }
          }
          if (process.platform === 'win32' && readOnly && !copiedInPieces) {
            await fs.promises.chmod(into, mode | ownerWrites).catch(ignored);
          }
          await fs.promises
            .utimes(into, stats.atime, stats.mtime)
            .catch(ignored);
          if (copiedInPieces || (process.platform === 'win32' && readOnly)) {
            await fs.promises.chmod(into, mode).catch(ignored);
          }
          await (overwrite
            ? replaceTarget(into, target, fs.promises.rename)
            : renameUnlessTaken(into, target));
          created = false;
          break;
        } catch (error) {
          if (created) {
            await unlinked(into).catch(ignored);
          }
          if (
            !created &&
            codeOf(error) === 'EEXIST' &&
            attempt + 1 < partRetries
          ) {
            continue;
          }
          throw error;
        }
      }
    } catch (error) {
      if (error instanceof Stopped) {
        throw error;
      }
      this.failed(name, error);
      this.bytes = bytesBefore;
      this.passed({ files: 1, bytes: size });
      return false;
    }
    this.bytes = bytesBefore;
    this.passed({ files: 1, bytes: size });
    if (this.plan.move) {
      const now = await statsOf(source);
      if (now === undefined) {
        return true;
      }
      if (!unchanged(stats, now)) {
        this.events.failed(name, strings.commander.changedWhileMoved);
        return true;
      }
      await unlinked(source).catch((error: unknown) =>
        this.failed(name, error),
      );
    }
    return true;
  }

  private async copyLarge(source: string, target: string): Promise<boolean> {
    if (this.options.cloning ?? true) {
      try {
        await fs.promises.copyFile(
          source,
          target,
          fs.constants.COPYFILE_FICLONE_FORCE | fs.constants.COPYFILE_EXCL,
        );
        return false;
      } catch (error) {
        if (codeOf(error) === 'EEXIST') {
          throw error;
        }
      }
    }
    await this.copyInPieces(source, target);
    return true;
  }

  private async copyInPieces(source: string, target: string): Promise<void> {
    const pieceBytes = this.options.pieceBytes ?? 1024 * 1024;
    const input = await fs.promises.open(source, 'r');
    let output: FileHandle | undefined;
    let made = false;
    try {
      output = await fs.promises.open(target, 'wx', 0o600);
      made = true;
      const piece = Buffer.allocUnsafe(pieceBytes);
      for (let position = 0; ;) {
        this.stopIfAsked();
        const { bytesRead } = await input.read(piece, 0, pieceBytes, position);
        if (bytesRead === 0) {
          break;
        }
        for (let written = 0; written < bytesRead;) {
          const { bytesWritten } = await output.write(
            piece,
            written,
            bytesRead - written,
            position + written,
          );
          if (bytesWritten === 0) {
            throw new Error(`Could not write ${bytesRead - written} bytes`);
          }
          written += bytesWritten;
        }
        position += bytesRead;
        this.bytes += bytesRead;
        this.report();
      }
      await output.close();
      output = undefined;
      await copyWindowsMetadata(source, target);
    } catch (error) {
      await output?.close().catch(ignored);
      output = undefined;
      if (made) {
        await unlinked(target).catch(ignored);
      }
      throw error;
    } finally {
      await output?.close();
      await input.close();
    }
  }
}

export function runTransfer(
  plan: TransferPlan,
  events: TransferEvents,
  options: TransferOptions,
): Promise<TransferEnd> {
  return new Transfer(plan, events, options).run();
}
