import { createHash } from 'node:crypto';
import { fsPromises } from '../../../lib/main/files';
import { basename, dirname, isAbsolute, join, relative, sep } from 'node:path';
import type { Compared } from '../../../shell/main/savedTabs';
import type { TextEncoding } from '../../../components/encodings/shared/textEncodings';
import { decodedText } from '../../../components/encodings/main/encodingDetection';
import { placeWholeCopy } from '../../../components/encodings/main/wholeCopy';
import type { ComparedSide } from '../shared/protocol';
import { compareMaxBytes } from './compare';

export interface DecodedSides {
  readonly read: Compared;
  readonly encodings: {
    readonly old?: TextEncoding;
    readonly new?: TextEncoding;
  };
  readonly withBom?: readonly ComparedSide[];
}

interface DecodedSide {
  readonly file: string;
  readonly encoding?: TextEncoding;
  readonly bom?: boolean;
}

type PlaceCopy = (copy: string, text: string) => Promise<void>;

async function decodedSide(
  file: string,
  copies: string,
  codePage: () => Promise<TextEncoding>,
  place: PlaceCopy,
): Promise<DecodedSide> {
  const bytes = await fsPromises.readFile(file);
  const decoded = decodedText(bytes, await codePage());
  if (decoded === undefined || (decoded.encoding === 'utf-8' && !decoded.bom)) {
    return { file };
  }
  const copy = join(
    copies,
    createHash('sha256').update(bytes).digest('hex'),
    basename(file),
  );
  await place(copy, decoded.text);
  return { file: copy, encoding: decoded.encoding, bom: decoded.bom };
}

export async function decodedSides(
  read: Compared,
  copies: string,
  codePage: () => Promise<TextEncoding>,
  place: PlaceCopy = placeWholeCopy,
): Promise<DecodedSides> {
  const [oldStats, newStats] = await Promise.all([
    fsPromises.stat(read.old).catch(() => undefined),
    fsPromises.stat(read.new).catch(() => undefined),
  ]);
  if (
    oldStats?.isFile() !== true ||
    newStats?.isFile() !== true ||
    oldStats.size + newStats.size > compareMaxBytes
  ) {
    return { read, encodings: {} };
  }
  const [old, changed] = await Promise.all([
    decodedSide(read.old, copies, codePage, place),
    decodedSide(read.new, copies, codePage, place),
  ]);
  const withBom = (
    [
      ['old', old],
      ['new', changed],
    ] as const
  )
    .filter(([, side]) => side.encoding === 'utf-8' && side.bom === true)
    .map(([name]) => name);
  return {
    read: { ...read, old: old.file, new: changed.file },
    encodings: {
      ...(old.encoding !== undefined && { old: old.encoding }),
      ...(changed.encoding !== undefined && { new: changed.encoding }),
    },
    ...(withBom.length > 0 && { withBom }),
  };
}

function isInside(root: string, target: string): boolean {
  const rel = relative(root, target);
  return (
    rel !== '' &&
    rel !== '..' &&
    !rel.startsWith(`..${sep}`) &&
    !isAbsolute(rel)
  );
}

export class DecodedCopies {
  private readonly byTab = new Map<string, Set<string>>();
  private readonly live = new Set<string>();
  private readonly inflight = new Map<string, number>();
  private readonly dirOps = new Map<string, Promise<void>>();
  private stopped = false;

  constructor(private readonly root: string) {}

  open(tab: string): void {
    if (!this.stopped) {
      this.live.add(tab);
    }
  }

  async decode(
    read: Compared,
    codePage: () => Promise<TextEncoding>,
  ): Promise<DecodedSides> {
    const reserved = new Set<string>();
    const place: PlaceCopy = async (copy, text) => {
      const dir = dirname(copy);
      if (isInside(this.root, dir) && !reserved.has(dir)) {
        reserved.add(dir);
        this.inflight.set(dir, (this.inflight.get(dir) ?? 0) + 1);
      }
      await this.inDir(dir, () => placeWholeCopy(copy, text));
    };
    try {
      return await decodedSides(read, this.root, codePage, place);
    } catch (error) {
      for (const dir of reserved) {
        this.releaseInflight(dir);
        this.removeIfUnused(dir);
      }
      throw error;
    }
  }

  track(
    tab: string,
    readable: Compared,
    decoded: Compared,
    replace: boolean,
  ): void {
    const dirs = this.copyDirs(readable, decoded);
    if (this.stopped || !this.live.has(tab)) {
      for (const dir of dirs) {
        this.releaseInflight(dir);
        this.removeIfUnused(dir);
      }
      return;
    }
    const next = replace
      ? new Set<string>(dirs)
      : new Set([...(this.byTab.get(tab) ?? []), ...dirs]);
    const previous = this.byTab.get(tab);
    if (next.size === 0) {
      this.byTab.delete(tab);
    } else {
      this.byTab.set(tab, next);
    }
    for (const dir of dirs) {
      this.releaseInflight(dir);
    }
    if (previous !== undefined) {
      for (const dir of previous) {
        if (!next.has(dir)) {
          this.removeIfUnused(dir);
        }
      }
    }
  }

  discard(readable: Compared, decoded: Compared): void {
    for (const dir of this.copyDirs(readable, decoded)) {
      this.releaseInflight(dir);
      this.removeIfUnused(dir);
    }
  }

  release(tab: string): void {
    this.live.delete(tab);
    const previous = this.byTab.get(tab);
    if (previous === undefined) {
      return;
    }
    this.byTab.delete(tab);
    for (const dir of previous) {
      this.removeIfUnused(dir);
    }
  }

  clear(): void {
    this.stopped = true;
    this.live.clear();
    const dirs = new Set<string>();
    for (const held of this.byTab.values()) {
      for (const dir of held) {
        dirs.add(dir);
      }
    }
    this.byTab.clear();
    for (const dir of dirs) {
      this.removeIfUnused(dir);
    }
  }

  private copyDirs(readable: Compared, decoded: Compared): Set<string> {
    const dirs = new Set<string>();
    for (const [before, after] of [
      [readable.old, decoded.old],
      [readable.new, decoded.new],
    ] as const) {
      if (after !== before) {
        const dir = dirname(after);
        if (isInside(this.root, dir)) {
          dirs.add(dir);
        }
      }
    }
    return dirs;
  }

  private inDir(dir: string, work: () => Promise<void>): Promise<void> {
    const prior = this.dirOps.get(dir) ?? Promise.resolve();
    const next = prior.then(work, work);
    const settled = next.then(
      () => undefined,
      () => undefined,
    );
    this.dirOps.set(dir, settled);
    void settled.then(() => {
      if (this.dirOps.get(dir) === settled) {
        this.dirOps.delete(dir);
      }
    });
    return next;
  }

  private releaseInflight(dir: string): void {
    const count = this.inflight.get(dir);
    if (count === undefined) {
      return;
    }
    if (count <= 1) {
      this.inflight.delete(dir);
    } else {
      this.inflight.set(dir, count - 1);
    }
  }

  private isUsed(dir: string): boolean {
    if ((this.inflight.get(dir) ?? 0) > 0) {
      return true;
    }
    for (const held of this.byTab.values()) {
      if (held.has(dir)) {
        return true;
      }
    }
    return false;
  }

  private removeIfUnused(dir: string): void {
    if (this.isUsed(dir)) {
      return;
    }
    void this.inDir(dir, async () => {
      if (!this.isUsed(dir)) {
        await fsPromises
          .rm(dir, { recursive: true, force: true })
          .catch(() => undefined);
      }
    });
  }
}
