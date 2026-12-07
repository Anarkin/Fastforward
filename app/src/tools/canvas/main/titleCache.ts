interface CachedTitle {
  readonly title: string | undefined;
  readonly at: number;
}

interface PendingTitle {
  readonly url: string;
  readonly resolve: (title: string | undefined) => void;
}

const maxConcurrentTitles = 4;

const maxCachedTitles = 500;

const negativeTtlMilliseconds = 60_000;

export class TitleCache {
  private readonly cached = new Map<string, CachedTitle>();
  private readonly inFlight = new Map<string, Promise<string | undefined>>();
  private readonly queue: PendingTitle[] = [];
  private active = 0;

  constructor(
    private readonly fetchTitle: (url: string) => Promise<string | undefined>,
    private readonly now: () => number = Date.now,
    private readonly concurrency: number = maxConcurrentTitles,
    private readonly maxEntries: number = maxCachedTitles,
  ) {}

  read(url: string): Promise<string | undefined> {
    const kept = this.cached.get(url);
    if (kept !== undefined) {
      if (
        kept.title !== undefined ||
        this.now() - kept.at < negativeTtlMilliseconds
      ) {
        this.cached.delete(url);
        this.cached.set(url, kept);
        return Promise.resolve(kept.title);
      }
      this.cached.delete(url);
    }
    const running = this.inFlight.get(url);
    if (running !== undefined) {
      return running;
    }
    if (this.queue.length >= this.maxEntries) {
      return Promise.resolve(undefined);
    }
    const { promise, resolve } = Promise.withResolvers<string | undefined>();
    this.inFlight.set(url, promise);
    this.queue.push({ url, resolve });
    this.drain();
    return promise;
  }

  private drain(): void {
    while (this.active < this.concurrency) {
      const next = this.queue.shift();
      if (next === undefined) {
        return;
      }
      this.active += 1;
      void this.run(next);
    }
  }

  private async run({ url, resolve }: PendingTitle): Promise<void> {
    try {
      const title = await this.fetchTitle(url);
      this.store(url, title);
      resolve(title);
    } catch {
      resolve(undefined);
    } finally {
      this.inFlight.delete(url);
      this.active -= 1;
      this.drain();
    }
  }

  private store(url: string, title: string | undefined): void {
    this.cached.delete(url);
    this.cached.set(url, { title, at: this.now() });
    while (this.cached.size > this.maxEntries) {
      const oldest = this.cached.keys().next().value;
      if (oldest === undefined) {
        break;
      }
      this.cached.delete(oldest);
    }
  }
}
