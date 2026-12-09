import { sameRoot } from '../../../lib/main/paths';
import { strings } from '../../../lib/shared/strings';
import { stopGitByInput } from './gitProcesses';
import { GitOutput } from './gitOutput';
import { commandOf, timedGit } from './slowGit';
import type { GitChild } from './spawnedGit';

const runningGitTimeout = 30_000;

export class RunningGit {
  private queue: Promise<unknown> = Promise.resolve();
  private readonly output: GitOutput;
  private readonly closed: Promise<void>;
  private alive = true;
  private pending = 0;
  private lastAnswered = Date.now();

  constructor(
    private readonly child: GitChild,
    private readonly command = 'git',
    private readonly folder = '',
  ) {
    this.output = new GitOutput(child.stdout);
    const done = Promise.withResolvers<void>();
    this.closed = done.promise;
    child.stderr.resume();
    child.stdin.on('error', () => undefined);
    const ended = () => {
      this.alive = false;
      this.output.end(new Error(strings.errors.runningGitEnded));
      done.resolve();
    };
    child.on('close', ended);
    child.on('error', ended);
  }

  get running(): boolean {
    return this.alive;
  }

  get answering(): boolean {
    return this.pending > 0;
  }

  idleFor(now = Date.now()): number {
    return this.pending > 0 ? 0 : now - this.lastAnswered;
  }

  request<T>(
    input: string,
    read: (output: GitOutput) => Promise<T>,
    {
      signal,
      timeout = runningGitTimeout,
    }: {
      readonly signal?: AbortSignal | undefined;
      readonly timeout?: number | false;
    } = {},
  ): Promise<T> {
    this.pending += 1;
    const turn = Promise.withResolvers<void>();
    void timedGit(turn.promise, (milliseconds, ended) =>
      strings.log.slowKeptGitTurn(
        this.command,
        this.folder,
        milliseconds,
        ended,
      ),
    );
    const answered = this.queue.then(async () => {
      turn.resolve();
      signal?.throwIfAborted();
      if (!this.alive) {
        throw new Error(strings.errors.runningGitEnded);
      }
      const { promise: late, reject } = Promise.withResolvers<never>();
      const timer =
        timeout === false
          ? undefined
          : setTimeout(() => {
              this.stop();
              reject(new Error(strings.errors.runningGitTimedOut));
            }, timeout);
      const stopped = () => {
        this.stop();
        reject(signal?.reason);
      };
      signal?.addEventListener('abort', stopped, { once: true });
      try {
        this.child.stdin.write(input);
        return await timedGit(
          Promise.race([read(this.output), late]),
          (milliseconds, ended) =>
            strings.log.slowKeptGitAnswer(
              this.command,
              this.folder,
              milliseconds,
              ended,
            ),
        );
      } catch (error) {
        this.stop();
        throw signal?.aborted === true ? signal.reason : error;
      } finally {
        clearTimeout(timer);
        signal?.removeEventListener('abort', stopped);
      }
    });
    this.queue = answered.catch(() => undefined);
    void this.queue.then(() => {
      this.pending -= 1;
      this.lastAnswered = Date.now();
    });
    return answered;
  }

  stop(): void {
    void this.stopAndWait();
  }

  stopAndWait(): Promise<void> {
    if (!this.alive) {
      return this.closed;
    }
    this.alive = false;
    this.output.end(new Error(strings.errors.runningGitEnded));
    if (!this.answering) {
      return stopGitByInput(this.child).then(() => this.closed);
    }
    this.child.stdin.end();
    return this.child.stop().then(() => this.closed);
  }
}

const runningGitIdle = 30_000;
const mostKeptGits = 16;

interface Kept {
  readonly cwd: string;
  readonly git: Promise<RunningGit | undefined>;
  started: RunningGit | undefined;
  failed: boolean;
  idle: ReturnType<typeof setTimeout> | undefined;
}

function gone(kept: Kept): boolean {
  return kept.failed || kept.started?.running === false;
}

function busy(kept: Kept): boolean {
  return !kept.failed && kept.started?.answering !== false;
}

export class RunningGits {
  private readonly kept = new Map<string, Kept>();

  constructor(
    private readonly start: (
      gitPath: string,
      cwd: string,
      args: readonly string[],
    ) => Promise<GitChild>,
    private readonly enabled: () => boolean = () => true,
    private readonly idle = runningGitIdle,
    private readonly most = mostKeptGits,
  ) {}

  get count(): number {
    return this.kept.size;
  }

  update(): void {
    if (!this.enabled()) {
      this.stopAll();
    }
  }

  use(
    gitPath: string,
    cwd: string,
    args: readonly string[],
    asOf = '',
  ): Promise<RunningGit | undefined> {
    if (!this.enabled()) {
      this.stopAll();
      return Promise.resolve(undefined);
    }
    const key = [gitPath, cwd, asOf, ...args].join('\0');
    let kept = this.kept.get(key);
    if (kept !== undefined && gone(kept)) {
      this.forget(key);
      kept = undefined;
    }
    if (kept === undefined) {
      kept = this.started(gitPath, cwd, args);
    } else {
      this.kept.delete(key);
    }
    this.kept.set(key, kept);
    this.stopWhenIdle(key, kept, this.idle);
    this.keepAtMost(key);
    return kept.git;
  }

  private started(gitPath: string, cwd: string, args: readonly string[]): Kept {
    const kept: Kept = {
      cwd,
      git: this.start(gitPath, cwd, args).then(
        (child) => {
          kept.started = new RunningGit(child, commandOf(args), cwd);
          return kept.started;
        },
        () => {
          kept.failed = true;
          return undefined;
        },
      ),
      started: undefined,
      failed: false,
      idle: undefined,
    };
    return kept;
  }

  private keepAtMost(used: string): void {
    for (const [key, kept] of this.kept) {
      if (this.kept.size <= this.most) {
        return;
      }
      if (key !== used && !busy(kept)) {
        this.forget(key);
      }
    }
  }

  private stopWhenIdle(key: string, kept: Kept, wait: number): void {
    clearTimeout(kept.idle);
    kept.idle = setTimeout(() => {
      if (this.kept.get(key) !== kept) {
        return;
      }
      void kept.git.then((git) => {
        const idle = git?.idleFor() ?? this.idle;
        if (this.kept.get(key) !== kept) {
          return;
        }
        if (idle >= this.idle) {
          this.forget(key);
        } else {
          this.stopWhenIdle(key, kept, this.idle - idle);
        }
      });
    }, wait);
    kept.idle.unref?.();
  }

  stopAll(): void {
    for (const key of this.kept.keys()) {
      this.forget(key);
    }
  }

  stopIn(cwd: string): void {
    void this.stopInAndWait(cwd);
  }

  stopInAndWait(cwd: string): Promise<void> {
    const stopping: Promise<void>[] = [];
    for (const [key, kept] of this.kept) {
      if (sameRoot(kept.cwd, cwd)) {
        stopping.push(this.forgetAndWait(key));
      }
    }
    return Promise.all(stopping).then(() => undefined);
  }

  private forget(key: string): void {
    void this.forgetAndWait(key);
  }

  private forgetAndWait(key: string): Promise<void> {
    const kept = this.kept.get(key);
    if (kept === undefined) {
      return Promise.resolve();
    }
    this.kept.delete(key);
    clearTimeout(kept.idle);
    if (kept.started !== undefined) {
      return kept.started.stopAndWait();
    }
    return kept.git.then((git) => git?.stopAndWait());
  }
}
