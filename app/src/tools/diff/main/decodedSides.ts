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

async function decodedSide(
  file: string,
  copies: string,
  codePage: () => Promise<TextEncoding>,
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
  await placeWholeCopy(copy, decoded.text);
  return { file: copy, encoding: decoded.encoding, bom: decoded.bom };
}

export async function decodedSides(
  read: Compared,
  copies: string,
  codePage: () => Promise<TextEncoding>,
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
    decodedSide(read.old, copies, codePage),
    decodedSide(read.new, copies, codePage),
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
  private stopped = false;

  constructor(private readonly root: string) {}

  open(tab: string): void {
    if (!this.stopped) {
      this.live.add(tab);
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
      void fsPromises
        .rm(dir, { recursive: true, force: true })
        .catch(() => undefined);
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

  private removeIfUnused(dir: string): void {
    for (const held of this.byTab.values()) {
      if (held.has(dir)) {
        return;
      }
    }
    void fsPromises
      .rm(dir, { recursive: true, force: true })
      .catch(() => undefined);
  }
}
