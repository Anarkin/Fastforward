import { sameRoot } from '../../../lib/main/paths';
import { realTimer, type Timer } from '../../../lib/main/timer';

export function fetchOrder(
  tabs: readonly string[],
  shown: readonly string[],
): string[] {
  const first = tabs.filter((tab) => shown.some((each) => sameRoot(tab, each)));
  return [...first, ...tabs.filter((tab) => !first.includes(tab))];
}

export class AutoFetch {
  private cancel: (() => void) | undefined;
  private running = false;
  private stopped = false;
  private readonly fetching = new Set<string>();
  private readonly stopDeadlines = new Set<() => void>();

  constructor(
    private readonly minutes: () => number,
    private readonly roots: () => readonly string[],
    private readonly fetch: (root: string) => Promise<void>,
    private readonly timer: Timer = realTimer,
    private readonly now: () => number = Date.now,
    private readonly deadline: Timer = realTimer,
  ) {}

  stop(): void {
    this.stopped = true;
    this.cancel?.();
    this.cancel = undefined;
    for (const stop of this.stopDeadlines) {
      stop();
    }
    this.stopDeadlines.clear();
  }

  update(now = false): void {
    if (this.stopped) {
      return;
    }
    this.cancel?.();
    this.cancel = undefined;
    if (now) {
      void this.round();
    } else {
      this.schedule();
    }
  }

  private schedule(roundStarted?: number): void {
    if (this.stopped) {
      return;
    }
    const minutes = this.minutes();
    if (minutes > 0 && !this.running) {
      const since = roundStarted === undefined ? 0 : this.now() - roundStarted;
      this.cancel = this.timer(
        () => void this.round(),
        Math.max(0, minutes * 60_000 - since),
      );
    }
  }

  private async round(): Promise<void> {
    if (this.stopped || this.running || this.minutes() <= 0) {
      return;
    }
    this.running = true;
    const started = this.now();
    try {
      for (const root of this.roots()) {
        const minutes = this.minutes();
        if (this.stopped || minutes <= 0) {
          break;
        }
        if (!this.fetching.has(root)) {
          await this.fetchAtMost(root, minutes * 60_000);
        }
      }
    } finally {
      this.running = false;
      this.schedule(started);
    }
  }

  private fetchAtMost(root: string, ms: number): Promise<void> {
    this.fetching.add(root);
    const fetched = this.fetch(root)
      .catch(() => undefined)
      .finally(() => this.fetching.delete(root));
    return new Promise((resolve) => {
      let done = false;
      const finish = () => {
        if (done) {
          return;
        }
        done = true;
        this.stopDeadlines.delete(finish);
        cancel();
        resolve();
      };
      const cancel = this.deadline(finish, ms);
      this.stopDeadlines.add(finish);
      void fetched.then(finish);
    });
  }
}
