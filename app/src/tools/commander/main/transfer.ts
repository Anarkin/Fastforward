import { codeOf, hasCode } from '../../../lib/shared/errors';
import { randomBytes } from 'node:crypto';
import { fs } from '../../../lib/main/files';
import type { BigIntStats, Dirent, FileHandle } from '../../../lib/main/files';
import * as path from 'node:path';
import type {
  Clash,
  ClashAnswer,
  ClashSide,
  TransferProgress,
} from '../shared/transfers';
import { strings } from '../../../lib/shared/strings';
import { folderKey } from '../shared/paths';
import { unlinked, type TransferEnd } from './deletion';
import { fileIdOf } from './fileIds';
import { linkFolderTest, type LinkFolder } from './linkFolders';
import { reasonOf } from '../../../lib/main/reasons';
import { renameUnlessTaken } from './renaming';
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
}

interface Count {
  readonly files: number;
  readonly bytes: number;
}

const none: Count = { files: 0, bytes: 0 };

class Stopped extends Error {}

async function statsOf(file: string): Promise<BigIntStats | undefined> {
  try {
    return await fs.promises.lstat(file, { bigint: true });
  } catch {
    return undefined;
  }
}

async function targetStatsOf(file: string): Promise<BigIntStats | undefined> {
  try {
    return await fs.promises.lstat(file, { bigint: true });
  } catch (error) {
    if (hasCode(error, 'ENOENT', 'ENOTDIR')) {
      return undefined;
    }
    throw error;
  }
}

const unchanged = (was: BigIntStats, now: BigIntStats): boolean =>
  was.ino === now.ino &&
  was.dev === now.dev &&
  was.size === now.size &&
  was.mtimeNs === now.mtimeNs;

async function canonicalEntryPath(file: string): Promise<string> {
  const resolved = path.resolve(file);
  const parent = path.dirname(resolved);
  const base = path.basename(resolved);
  const realParent =
    parent === resolved
      ? resolved
      : await fs.promises.realpath(parent).catch(() => parent);
  const full = parent === resolved ? realParent : path.join(realParent, base);
  return folderKey(full, process.platform);
}

async function identityOf(file: string): Promise<string | undefined> {
  try {
    const stats = await fs.promises.lstat(file, { bigint: true });
    return fileIdOf(stats) ?? `path:${await canonicalEntryPath(file)}`;
  } catch {
    return undefined;
  }
}

async function sameItem(source: string, target: string): Promise<boolean> {
  const [from, to] = await Promise.all([
    identityOf(source),
    identityOf(target),
  ]);
  return from !== undefined && from === to;
}

function partOf(target: string): string {
  return path.join(
    path.dirname(target),
    `.${randomBytes(4).toString('hex')}.part`,
  );
}

async function freePartOf(target: string): Promise<string> {
  for (;;) {
    const candidate = partOf(target);
    if ((await targetStatsOf(candidate)) === undefined) {
      return candidate;
    }
  }
}

async function replaceTarget(
  from: string,
  target: string,
  rename: (from: string, to: string) => Promise<void>,
): Promise<void> {
  try {
    await rename(from, target);
    return;
  } catch (error) {
    if (
      process.platform !== 'win32' ||
      !hasCode(error, 'EPERM', 'EACCES', 'EISDIR')
    ) {
      throw error;
    }
    const existing = await statsOf(target);
    if (existing?.isSymbolicLink() !== true) {
      throw error;
    }
    const backup = await freePartOf(target);
    try {
      await renameUnlessTaken(target, backup);
    } catch {
      throw error;
    }
    try {
      await rename(from, target);
    } catch (replaceError) {
      await renameUnlessTaken(backup, target).catch(ignored);
      throw replaceError;
    }
    await unlinked(backup).catch(ignored);
  }
}

const ownerWrites = 0o200;

function sideOf(stats: BigIntStats): ClashSide {
  return {
    size: stats.isDirectory() ? undefined : Number(stats.size),
    modified: Number(stats.mtimeMs),
    ...((Number(stats.mode) & ownerWrites) === 0 && { readOnly: true }),
  };
}

async function freeName(file: string, folder: boolean): Promise<string> {
  const { dir, base, name, ext } = path.parse(file);
  for (let number = 2; ; number++) {
    const candidate = path.join(
      dir,
      folder ? `${base} (${number})` : `${name} (${number})${ext}`,
    );
    if ((await targetStatsOf(candidate)) === undefined) {
      return candidate;
    }
  }
}

const ignored = () => undefined;

async function lockedAgain(target: string, was: BigIntStats): Promise<void> {
  const now = await statsOf(target);
  if (now !== undefined && now.ino === was.ino && now.dev === was.dev) {
    await fs.promises.chmod(target, Number(was.mode)).catch(ignored);
  }
}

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

  constructor(
    private readonly plan: TransferPlan,
    private readonly events: TransferEvents,
    private readonly options: TransferOptions,
  ) {
    this.rename = options.rename ?? fs.promises.rename;
    this.renameFree = options.rename ?? renameUnlessTaken;
    this.now = options.now ?? Date.now;
    this.linkFolder = options.linkFolder ?? linkFolderTest();
  }

  async run(): Promise<TransferEnd> {
    try {
      const left = this.plan.move
        ? await this.renamedWhole()
        : this.plan.sources;
      for (const source of left) {
        const count = await this.count(source);
        this.totalFiles += count.files;
        this.totalBytes += count.bytes;
      }
      this.report(true);
      for (const source of left) {
        await this.item(source, this.targetOf(source), true);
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

  private targetOf(source: string): string {
    return path.join(this.plan.target, this.plan.as ?? path.basename(source));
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
    try {
      await this.placed(source, target, into, from, overwrite, renaming);
    } finally {
      if (unlocked !== undefined) {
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
  ): Promise<void> {
    const name = this.nameOf(target);
    if (this.plan.move && renaming) {
      try {
        await (overwrite
          ? replaceTarget(source, into, this.rename)
          : this.renameFree(source, into));
        this.passed(this.countOf(source, from));
        return;
      } catch (error) {
        if (codeOf(error) !== 'EXDEV') {
          this.failed(name, error);
          this.passed(this.countOf(source, from));
          return;
        }
      }
    }
    if (from.isDirectory()) {
      await this.copyFolder(source, into, from);
    } else if (from.isSymbolicLink()) {
      await this.copyLink(source, into, overwrite, name);
    } else if (from.isFile()) {
      await this.copyFile(source, into, from, overwrite, name);
    } else {
      this.events.failed(name, strings.commander.notCopied);
      this.passed({ files: 1, bytes: 0 });
    }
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
      await fs.promises.rmdir(source).catch(ignored);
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
  ): Promise<void> {
    const into = overwrite ? partOf(target) : target;
    try {
      const pointed = await fs.promises.readlink(source);
      const folder =
        (
          await fs.promises.stat(source).catch(() => undefined)
        )?.isDirectory() ?? isDirectoryLinkOnWindows(source);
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
      if (into !== target) {
        await replaceTarget(into, target, fs.promises.rename);
      }
      if (this.plan.move) {
        await unlinked(source);
      }
    } catch (error) {
      if (into !== target) {
        await unlinked(into).catch(ignored);
      }
      this.failed(name, error);
    }
    this.passed({ files: 1, bytes: 0 });
  }

  private async copyFile(
    source: string,
    target: string,
    stats: BigIntStats,
    overwrite: boolean,
    name: string,
  ): Promise<void> {
    this.current = source;
    const bytesBefore = this.bytes;
    const size = Number(stats.size);
    const into = partOf(target);
    const mode = Number(stats.mode) & 0o7777;
    const readOnly = (mode & ownerWrites) === 0;
    try {
      let copiedInPieces = false;
      if (size >= (this.options.piecesFrom ?? 16 * 1024 * 1024)) {
        copiedInPieces = await this.copyLarge(source, into);
      } else {
        await fs.promises.copyFile(
          source,
          into,
          fs.constants.COPYFILE_FICLONE | fs.constants.COPYFILE_EXCL,
        );
      }
      if (process.platform === 'win32' && readOnly && !copiedInPieces) {
        await fs.promises.chmod(into, mode | ownerWrites).catch(ignored);
      }
      await fs.promises.utimes(into, stats.atime, stats.mtime).catch(ignored);
      if (copiedInPieces || (process.platform === 'win32' && readOnly)) {
        await fs.promises.chmod(into, mode).catch(ignored);
      }
      await (overwrite
        ? replaceTarget(into, target, fs.promises.rename)
        : renameUnlessTaken(into, target));
    } catch (error) {
      await unlinked(into).catch(ignored);
      if (error instanceof Stopped) {
        throw error;
      }
      this.failed(name, error);
      this.bytes = bytesBefore;
      this.passed({ files: 1, bytes: size });
      return;
    }
    this.bytes = bytesBefore;
    this.passed({ files: 1, bytes: size });
    if (this.plan.move) {
      const now = await statsOf(source);
      if (now === undefined) {
        return;
      }
      if (!unchanged(stats, now)) {
        this.events.failed(name, strings.commander.changedWhileMoved);
        return;
      }
      await unlinked(source).catch((error: unknown) =>
        this.failed(name, error),
      );
    }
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
