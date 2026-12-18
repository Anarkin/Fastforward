import { createHash } from 'node:crypto';
import { fs } from '../../../lib/main/files';
import * as path from 'node:path';

const keyPattern = /^[\da-f]{64}$/;

const largestStore = 256 * 1024 * 1024;

const keptShare = 0.9;

const temporaryEnding = '.tmp';

const askingAtOnce = 16;

let writes = 0;

const recipe = 2;

export function thumbnailKey(
  file: string,
  size: number,
  modified: number,
  box: number,
  pixelRatio: number,
): string {
  return createHash('sha256')
    .update(JSON.stringify([recipe, file, size, modified, box, pixelRatio]))
    .digest('hex');
}

async function eachFew<T, Result>(
  items: readonly T[],
  act: (item: T) => Promise<Result>,
): Promise<Result[]> {
  const results: Result[] = [];
  let next = 0;
  const work = async () => {
    while (next < items.length) {
      const at = next++;
      results[at] = await act(items[at]);
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(askingAtOnce, items.length) }, work),
  );
  return results;
}

export class ThumbnailStore {
  private stored: number | undefined;
  private measuring: Promise<number> | undefined;
  private trimming: Promise<void> | undefined;
  private writeGeneration = 0;
  private readonly writing = new Map<string, Promise<void>>();

  constructor(
    private readonly folder: string,
    private readonly limit: () => number = () => largestStore,
  ) {}

  async has(key: string): Promise<boolean> {
    if (!keyPattern.test(key)) {
      return false;
    }
    try {
      await fs.promises.access(this.fileOf(key));
      return true;
    } catch {
      return false;
    }
  }

  async full(): Promise<boolean> {
    return (await this.storedNow()) >= this.limit();
  }

  async trimToLimit(): Promise<void> {
    if ((await this.storedNow()) > this.limit()) {
      await this.scheduleTrim();
    }
  }

  private async storedNow(): Promise<number> {
    this.measuring ??= this.measured();
    this.stored ??= await this.measuring;
    return this.stored;
  }

  async read(key: string): Promise<Uint8Array | undefined> {
    if (!keyPattern.test(key)) {
      return undefined;
    }
    const file = this.fileOf(key);
    try {
      const bytes = await fs.promises.readFile(file);
      const now = new Date();
      await fs.promises.utimes(file, now, now).catch(() => undefined);
      return new Uint8Array(bytes);
    } catch {
      return undefined;
    }
  }

  write(key: string, bytes: Uint8Array): Promise<void> {
    if (!keyPattern.test(key)) {
      return Promise.resolve();
    }
    const running = this.writing.get(key);
    if (running !== undefined) {
      return running;
    }
    const written = this.written(key, bytes).finally(() =>
      this.writing.delete(key),
    );
    this.writing.set(key, written);
    return written;
  }

  private async written(key: string, bytes: Uint8Array): Promise<void> {
    await this.storedNow();
    await fs.promises.mkdir(this.folder, { recursive: true });
    const file = this.fileOf(key);
    const before =
      (await fs.promises.stat(file).catch(() => undefined))?.size ?? 0;
    const temporary = `${file}.${process.pid}.${++writes}${temporaryEnding}`;
    try {
      await fs.promises.writeFile(temporary, bytes);
      await fs.promises.rename(temporary, file);
    } catch (error) {
      await fs.promises.rm(temporary, { force: true }).catch(() => undefined);
      throw error;
    }
    this.writeGeneration++;
    this.stored = Math.max(0, (this.stored ?? 0) + bytes.length - before);
    if (this.stored > this.limit()) {
      await this.scheduleTrim();
    }
  }

  private fileOf(key: string): string {
    return path.join(this.folder, `${key}.webp`);
  }

  private async kept(): Promise<
    {
      readonly key: string;
      readonly file: string;
      readonly size: number;
      readonly used: number;
    }[]
  > {
    const names = await fs.promises.readdir(this.folder).catch(() => []);
    const kept = await eachFew(
      names.filter((name) => name.endsWith('.webp')),
      async (name) => {
        const file = path.join(this.folder, name);
        const stats = await fs.promises.stat(file).catch(() => undefined);
        return (
          stats && {
            key: name.slice(0, -'.webp'.length),
            file,
            size: stats.size,
            used: stats.mtimeMs,
          }
        );
      },
    );
    return kept.filter((each) => each !== undefined);
  }

  private async measured(): Promise<number> {
    const names = await fs.promises.readdir(this.folder).catch(() => []);
    await eachFew(
      names.filter((name) => name.endsWith(temporaryEnding)),
      (name) =>
        fs.promises
          .rm(path.join(this.folder, name), { force: true })
          .catch(() => undefined),
    );
    return (await this.kept()).reduce((sum, each) => sum + each.size, 0);
  }

  private scheduleTrim(): Promise<void> {
    this.trimming ??= this.runTrim();
    return this.trimming;
  }

  private async runTrim(): Promise<void> {
    try {
      while ((this.stored ?? 0) > this.limit()) {
        const generation = this.writeGeneration;
        const removed = await this.trim(generation);
        if (removed === 0 && this.writeGeneration === generation) {
          break;
        }
      }
    } finally {
      this.trimming = undefined;
    }
  }

  private async trim(generation: number): Promise<number> {
    const kept = (await this.kept()).toSorted((a, b) => a.used - b.used);
    let stored = kept.reduce((sum, each) => sum + each.size, 0);
    let removedBytes = 0;
    if (stored > this.limit()) {
      for (const each of kept) {
        if (stored <= this.limit() * keptShare) {
          break;
        }
        if (this.writing.has(each.key)) {
          continue;
        }
        const removed = await fs.promises
          .rm(each.file, { force: true })
          .then(() => true)
          .catch(() => false);
        if (removed) {
          stored -= each.size;
          removedBytes += each.size;
        }
      }
    }
    this.stored =
      this.writeGeneration === generation
        ? stored
        : Math.max(0, (this.stored ?? stored) - removedBytes);
    return removedBytes;
  }
}
