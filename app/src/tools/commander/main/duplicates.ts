import type { Hashed } from './contentHash';
import { workerCount } from '../shared/workers';

const headBytes = 64 * 1024;
const defaultMaxKnown = 50_000;

export interface Compared {
  readonly key: string;
  readonly file: string;
  readonly size: number;
  readonly modified: number | undefined;
}

export interface ContentReader {
  hash(
    file: string,
    bytes: number | undefined,
    signal: AbortSignal,
  ): Promise<Hashed | undefined>;
}

export interface DuplicatesOptions {
  readonly head?: number;
  readonly skip?: (file: string) => Promise<boolean>;
  readonly parallel?: number;
  readonly maxKnown?: number;
}

type Groups = readonly (readonly string[])[];

interface Known {
  readonly size: number;
  readonly modified: number | undefined;
  skipped?: Promise<boolean> | undefined;
  start?: Promise<Hashed | undefined> | undefined;
  whole?: Promise<Hashed | undefined> | undefined;
}

interface Read {
  readonly compared: Compared;
  readonly hashed: Hashed;
}

function grouped<T>(items: readonly T[], keyOf: (item: T) => string | number) {
  const groups = new Map<string | number, T[]>();
  for (const item of items) {
    const key = keyOf(item);
    const group = groups.get(key);
    if (group === undefined) {
      groups.set(key, [item]);
    } else {
      group.push(item);
    }
  }
  return [...groups.values()];
}

function oncePerFile(reads: readonly Read[]): Read[] {
  const seen = new Set<string>();
  return reads.filter(({ hashed }) => {
    if (hashed.id === undefined) {
      return true;
    }
    if (seen.has(hashed.id)) {
      return false;
    }
    seen.add(hashed.id);
    return true;
  });
}

export class Duplicates {
  private readonly known = new Map<string, Known>();
  private readonly head: number;
  private readonly parallel: number;
  private readonly maxKnown: number;
  private shown: Groups = [];
  private generation = 0;
  private running: Promise<void> = Promise.resolve();
  private busy = false;
  private stopped = false;
  private closed = false;
  private reads = new AbortController();
  private activeHashes = 0;
  private readonly hashWaiters: (() => void)[] = [];

  constructor(
    private readonly reader: ContentReader,
    private readonly onChange: () => void,
    private readonly options: DuplicatesOptions = {},
  ) {
    this.head = options.head ?? headBytes;
    this.parallel = Math.max(1, options.parallel ?? workerCount);
    this.maxKnown = Math.max(1, options.maxKnown ?? defaultMaxKnown);
  }

  get groups(): Groups {
    return this.shown;
  }

  get reading(): boolean {
    return this.busy;
  }

  look(files: readonly Compared[]): void {
    if (this.closed) {
      return;
    }
    const generation = ++this.generation;
    this.busy = !this.stopped;
    this.running = this.run(generation, files);
  }

  stop(): void {
    this.stopped = true;
    this.reads.abort();
  }

  forget(): void {
    this.reads.abort();
    this.known.clear();
    this.stopped = false;
    this.reads = new AbortController();
  }

  close(): void {
    this.closed = true;
    this.generation++;
    this.reads.abort();
    this.shown = [];
    this.busy = false;
  }

  idle(): Promise<void> {
    return this.running;
  }

  private async run(
    generation: number,
    files: readonly Compared[],
  ): Promise<void> {
    if (this.known.size > 0) {
      const present = new Set(files.map((file) => file.file));
      for (const file of this.known.keys()) {
        if (!present.has(file)) {
          this.known.delete(file);
        }
      }
    }
    const found: (readonly string[])[] = [];
    const current = () => generation === this.generation;
    const confirm = (group: readonly string[]) => {
      if (!current()) {
        return;
      }
      found.push(group);
      this.shown = found;
      this.onChange();
    };
    const bySize = grouped(
      files.filter((file) => file.size > 0),
      (file) => file.size,
    ).filter((group) => group.length > 1);
    await this.eachLimited(bySize, current, (group) =>
      this.sameSize(group, current, confirm),
    );
    if (current()) {
      this.shown = found;
      this.busy = false;
      this.onChange();
    }
  }

  private async eachLimited<T>(
    items: readonly T[],
    current: () => boolean,
    act: (item: T) => Promise<void>,
  ): Promise<void> {
    let next = 0;
    const work = async () => {
      while (next < items.length) {
        if (!current() || this.closed) {
          return;
        }
        const at = next++;
        await act(items[at]);
      }
    };
    await Promise.all(
      Array.from({ length: Math.min(this.parallel, items.length) }, work),
    );
  }

  private async sameSize(
    group: readonly Compared[],
    current: () => boolean,
    confirm: (group: readonly string[]) => void,
  ): Promise<void> {
    const starts = await this.readAll(group, 'start', current);
    for (const sameStart of grouped(starts, (read) => read.hashed.hash)) {
      if (!current() || this.closed) {
        return;
      }
      const distinct = oncePerFile(sameStart);
      if (distinct.length < 2) {
        continue;
      }
      if (distinct[0].compared.size <= this.head) {
        confirm(distinct.map((read) => read.compared.key));
        continue;
      }
      const wholes = await this.readAll(
        distinct.map((read) => read.compared),
        'whole',
        current,
      );
      for (const same of grouped(wholes, (read) => read.hashed.hash)) {
        if (same.length > 1) {
          confirm(same.map((read) => read.compared.key));
        }
      }
    }
  }

  private async readAll(
    files: readonly Compared[],
    part: 'start' | 'whole',
    current: () => boolean,
  ): Promise<Read[]> {
    const reads: (Read | undefined)[] = Array.from({ length: files.length });
    await this.eachLimited(
      files.map((compared, index) => ({ compared, index })),
      current,
      async ({ compared, index }) => {
        const hashed = await this.read(compared, part);
        reads[index] = hashed === undefined ? undefined : { compared, hashed };
      },
    );
    return reads.filter((read) => read !== undefined);
  }

  private knownOf(
    file: string,
    size: number,
    modified: number | undefined,
  ): Known | undefined {
    const existing = this.known.get(file);
    if (existing === undefined) {
      return undefined;
    }
    this.known.delete(file);
    if (existing.size !== size || existing.modified !== modified) {
      return undefined;
    }
    this.known.set(file, existing);
    return existing;
  }

  private entryOf(
    file: string,
    size: number,
    modified: number | undefined,
  ): Known {
    const existing = this.knownOf(file, size, modified);
    if (existing !== undefined) {
      return existing;
    }
    const fresh: Known = { size, modified };
    this.known.set(file, fresh);
    while (this.known.size > this.maxKnown) {
      const oldest = this.known.keys().next().value;
      if (oldest === undefined) {
        break;
      }
      this.known.delete(oldest);
    }
    return fresh;
  }

  private acquireHash(signal: AbortSignal): Promise<boolean> {
    if (signal.aborted || this.stopped || this.closed) {
      return Promise.resolve(false);
    }
    if (this.activeHashes < this.parallel) {
      this.activeHashes++;
      return Promise.resolve(true);
    }
    return new Promise<boolean>((resolve) => {
      const onAbort = () => {
        const at = this.hashWaiters.indexOf(wake);
        if (at !== -1) {
          this.hashWaiters.splice(at, 1);
        }
        resolve(false);
      };
      const wake = () => {
        signal.removeEventListener('abort', onAbort);
        if (signal.aborted || this.stopped || this.closed) {
          resolve(false);
          return;
        }
        this.activeHashes++;
        resolve(true);
      };
      signal.addEventListener('abort', onAbort, { once: true });
      this.hashWaiters.push(wake);
    });
  }

  private releaseHash(): void {
    this.activeHashes--;
    while (this.activeHashes < this.parallel && this.hashWaiters.length > 0) {
      this.hashWaiters.shift()?.();
    }
  }

  private async read(
    { file, size, modified }: Compared,
    part: 'start' | 'whole',
  ): Promise<Hashed | undefined> {
    if (this.stopped || this.closed) {
      const existing = this.knownOf(file, size, modified);
      if (existing?.skipped === undefined || (await existing.skipped)) {
        return undefined;
      }
      return existing[part];
    }
    const entry = this.entryOf(file, size, modified);
    if (entry.skipped === undefined) {
      const checking = this.options.skip
        ? this.options.skip(file).then(
            (skipped) => ({ skipped, failed: false }),
            () => ({ skipped: true, failed: true }),
          )
        : Promise.resolve({ skipped: false, failed: false });
      const skipped = checking.then((result) => result.skipped);
      entry.skipped = skipped;
      const result = await checking;
      if (result.failed && entry.skipped === skipped) {
        entry.skipped = undefined;
      }
      if (result.skipped) {
        return undefined;
      }
    } else if (await entry.skipped) {
      return undefined;
    }
    const cached = entry[part];
    if (cached !== undefined) {
      return cached;
    }
    if (this.stopped || this.closed) {
      return undefined;
    }
    const { signal } = this.reads;
    const reading = (async (): Promise<Hashed | undefined> => {
      if (!(await this.acquireHash(signal))) {
        return undefined;
      }
      try {
        return await this.reader
          .hash(file, part === 'start' ? this.head : undefined, signal)
          .catch(() => undefined);
      } finally {
        this.releaseHash();
      }
    })();
    entry[part] = reading;
    const hashed = await reading;
    if ((hashed === undefined || signal.aborted) && entry[part] === reading) {
      entry[part] = undefined;
    }
    return hashed;
  }
}
