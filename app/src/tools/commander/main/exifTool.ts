import { spawn } from 'node:child_process';
import * as path from 'node:path';
import type { Readable, Writable } from 'node:stream';
import {
  koffiOnWindows,
  processHolderAt,
  type ProcessHolder,
} from '../../../lib/main/processHold';
import { stopTree } from '../../../lib/main/processTree';
import { messageOf } from '../../../lib/shared/errors';

interface ExifToolProcess {
  readonly pid?: number | undefined;
  readonly exitCode: number | null;
  readonly signalCode: NodeJS.Signals | null;
  readonly stdin: Writable;
  readonly stdout: Readable;
  readonly stderr: Readable;
  kill(signal?: NodeJS.Signals | number): boolean;
  once(event: 'error', listener: (error: Error) => void): unknown;
  once(
    event: 'close',
    listener: (code: number | null, signal: NodeJS.Signals | null) => void,
  ): unknown;
  once(event: 'exit', listener: () => void): unknown;
}

interface ExifToolRun {
  readonly output: string;
  readonly errors: string;
}

interface ExifToolOptions {
  readonly signal?: AbortSignal | undefined;
  readonly uninterruptible?: boolean | undefined;
}

interface ExifToolClientOptions {
  readonly idleMilliseconds?: number | undefined;
  readonly disposeGraceMilliseconds?: number | undefined;
  readonly stopGraceMilliseconds?: number | undefined;
  readonly platform?: NodeJS.Platform | undefined;
  readonly spawnProcess?: (
    command: string,
    args: readonly string[],
    options: {
      readonly stdio: readonly ['pipe', 'pipe', 'pipe'];
      readonly windowsHide: boolean;
      readonly detached: boolean;
    },
  ) => ExifToolProcess;
  readonly stopProcessTree?: (child: ExifToolProcess) => Promise<void>;
}

export interface ExifToolClient {
  readonly run: (
    args: readonly string[],
    options?: ExifToolOptions,
  ) => Promise<ExifToolRun>;
  readonly dispose: () => Promise<void>;
}

export function exifToolProgram(options: {
  readonly packaged: boolean;
  readonly resourcesPath: string;
  readonly appPath: string;
  readonly platform: NodeJS.Platform;
  readonly arch: string;
}): string {
  const folder = options.packaged
    ? path.join(options.resourcesPath, 'exiftool')
    : path.join(
        options.appPath,
        'build',
        'exiftool',
        `${options.platform}-${options.arch}`,
      );
  return path.join(
    folder,
    options.platform === 'win32' ? 'exiftool.exe' : 'exiftool',
  );
}

interface PendingJob {
  readonly id: number;
  readonly args: readonly string[];
  readonly signal: AbortSignal | undefined;
  readonly uninterruptible: boolean;
  settled: boolean;
  onAbort: (() => void) | undefined;
  readonly resolve: (result: ExifToolRun) => void;
  readonly reject: (error: Error) => void;
}

const idleShutdownMilliseconds = 15_000;
const defaultDisposeGraceMilliseconds = 5000;
const defaultStopGraceMilliseconds = 1500;

let defaultHolder: ProcessHolder | undefined;

function processHolder(): ProcessHolder {
  defaultHolder ??= processHolderAt(koffiOnWindows());
  return defaultHolder;
}

function abortedError(): Error {
  return Object.assign(new Error('ExifTool operation aborted.'), {
    name: 'AbortError',
  });
}

function invalidArgument(arg: string): boolean {
  return (
    /^[-\u2212][-\u2212]$/.test(arg) ||
    /[\r\n\0]/.test(arg) ||
    /^[ \t#]/.test(arg)
  );
}

function splitAtReady(
  buffer: string,
  id: number,
): { readonly before: string; readonly after: string } | undefined {
  const pattern = new RegExp(`(?:^|\\r?\\n)\\{ready${id}\\}\\r?\\n`);
  const match = pattern.exec(buffer);
  if (match === null) {
    return undefined;
  }
  const lead = match[0].startsWith('{')
    ? 0
    : match[0].startsWith('\r\n')
      ? 2
      : 1;
  return {
    before: buffer.slice(0, match.index + lead),
    after: buffer.slice(match.index + match[0].length),
  };
}

function finishJob(
  job: PendingJob,
  outcome:
    | { readonly ok: true; readonly result: ExifToolRun }
    | { readonly ok: false; readonly error: Error },
): void {
  if (job.settled) {
    return;
  }
  job.settled = true;
  if (job.signal !== undefined && job.onAbort !== undefined) {
    job.signal.removeEventListener('abort', job.onAbort);
  }
  if (outcome.ok) {
    job.resolve(outcome.result);
  } else {
    job.reject(outcome.error);
  }
}

class PersistentExifTool implements ExifToolClient {
  private child: ExifToolProcess | undefined;
  private readonly queue: PendingJob[] = [];
  private active: PendingJob | undefined;
  private readonly activeWaiters: (() => void)[] = [];
  private readonly stopping = new Set<Promise<void>>();
  private nextId = 1;
  private stdoutBuffer = '';
  private stderrBuffer = '';
  private idleTimer: ReturnType<typeof setTimeout> | undefined;
  private disposed = false;
  private disposePromise: Promise<void> | undefined;
  private readonly idleMilliseconds: number;
  private readonly disposeGraceMilliseconds: number;
  private readonly stopGraceMilliseconds: number;
  private readonly platform: NodeJS.Platform;
  private readonly spawnProcess: NonNullable<
    ExifToolClientOptions['spawnProcess']
  >;
  private readonly stopProcessTree: NonNullable<
    ExifToolClientOptions['stopProcessTree']
  >;

  constructor(
    private readonly program: string,
    options?: ExifToolClientOptions,
  ) {
    this.idleMilliseconds =
      options?.idleMilliseconds ?? idleShutdownMilliseconds;
    this.disposeGraceMilliseconds =
      options?.disposeGraceMilliseconds ?? defaultDisposeGraceMilliseconds;
    this.stopGraceMilliseconds =
      options?.stopGraceMilliseconds ?? defaultStopGraceMilliseconds;
    this.platform = options?.platform ?? process.platform;
    this.spawnProcess =
      options?.spawnProcess ??
      ((command, args, spawnOptions) =>
        spawn(command, args, {
          stdio: ['pipe', 'pipe', 'pipe'],
          windowsHide: spawnOptions.windowsHide,
          detached: spawnOptions.detached,
        }));
    this.stopProcessTree =
      options?.stopProcessTree ??
      ((child) => stopTree(child, this.platform, processHolder()));
  }

  run(
    args: readonly string[],
    options?: ExifToolOptions,
  ): Promise<ExifToolRun> {
    if (this.disposed) {
      return Promise.reject(new Error('ExifTool has been disposed.'));
    }
    if (options?.signal?.aborted === true) {
      return Promise.reject(abortedError());
    }
    if (args.some(invalidArgument)) {
      return Promise.reject(
        new Error('ExifTool argument contains unsupported control characters.'),
      );
    }
    return new Promise((resolve, reject) => {
      const job: PendingJob = {
        id: this.nextId++,
        args,
        signal: options?.signal,
        uninterruptible: options?.uninterruptible === true,
        settled: false,
        onAbort: undefined,
        resolve,
        reject,
      };
      if (job.signal !== undefined) {
        const onAbort = () => this.abortJob(job);
        job.onAbort = onAbort;
        job.signal.addEventListener('abort', onAbort, { once: true });
      }
      this.queue.push(job);
      this.pump();
    });
  }

  dispose(): Promise<void> {
    this.disposePromise ??= this.disposeOnce();
    return this.disposePromise;
  }

  private async disposeOnce(): Promise<void> {
    this.disposed = true;
    this.clearIdle();
    const error = new Error('ExifTool has been disposed.');
    this.failQueued(error);
    let forceKill = false;
    let pendingAbort = false;
    if (this.active !== undefined) {
      if (this.active.uninterruptible) {
        await this.waitForActive(this.disposeGraceMilliseconds);
        if (this.active !== undefined) {
          pendingAbort = true;
          forceKill = true;
        }
      } else {
        pendingAbort = true;
        forceKill = true;
      }
    }
    const running = this.child;
    this.child = undefined;
    this.stdoutBuffer = '';
    this.stderrBuffer = '';
    if (running !== undefined) {
      await this.shutdownChild(running, forceKill);
    }
    if (pendingAbort) {
      this.failActive(error);
    }
    while (this.stopping.size > 0) {
      await Promise.allSettled(this.stopping);
    }
  }

  private trackStopping(work: Promise<void>): Promise<void> {
    this.stopping.add(work);
    return work.finally(() => {
      this.stopping.delete(work);
    });
  }

  private shutdownChild(
    running: ExifToolProcess,
    forceKill: boolean,
  ): Promise<void> {
    if (running.exitCode !== null || running.signalCode !== null) {
      return Promise.resolve();
    }
    if (forceKill) {
      return this.killProcess(running);
    }
    return this.trackStopping(
      new Promise<void>((resolve) => {
        let settled = false;
        let escalating: Promise<void> | undefined;
        const finish = () => {
          if (settled) {
            return;
          }
          settled = true;
          clearTimeout(timer);
          if (escalating !== undefined) {
            void escalating.finally(resolve);
            return;
          }
          resolve();
        };
        const escalate = () => {
          escalating ??= this.killProcess(running);
          void escalating.finally(finish);
        };
        const timer = setTimeout(escalate, this.stopGraceMilliseconds);
        timer.unref();
        running.once('close', finish);
        try {
          running.stdin.end('-stay_open\nFalse\n');
        } catch {
          clearTimeout(timer);
          escalate();
        }
      }),
    );
  }

  private killProcess(child: ExifToolProcess): Promise<void> {
    try {
      child.stdin.destroy();
    } catch {}
    if (child.exitCode !== null || child.signalCode !== null) {
      return Promise.resolve();
    }
    return this.trackStopping(
      this.stopProcessTree(child).catch(() => {
        try {
          child.kill();
        } catch {}
      }),
    );
  }

  private abortJob(job: PendingJob): void {
    if (job.settled) {
      return;
    }
    const queuedAt = this.queue.indexOf(job);
    if (queuedAt !== -1) {
      this.queue.splice(queuedAt, 1);
      finishJob(job, { ok: false, error: abortedError() });
      return;
    }
    if (this.active !== job || job.uninterruptible) {
      return;
    }
    const running = this.child;
    this.child = undefined;
    this.active = undefined;
    this.stdoutBuffer = '';
    this.stderrBuffer = '';
    if (running !== undefined) {
      void this.killProcess(running);
    }
    finishJob(job, { ok: false, error: abortedError() });
    this.notifyActiveSettled();
    this.pump();
  }

  private notifyActiveSettled(): void {
    if (this.active !== undefined || this.activeWaiters.length === 0) {
      return;
    }
    const waiters = this.activeWaiters.splice(0);
    for (const notify of waiters) {
      notify();
    }
  }

  private waitForActive(limitMilliseconds: number): Promise<void> {
    if (this.active === undefined) {
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      const done = () => {
        clearTimeout(timer);
        const index = this.activeWaiters.indexOf(done);
        if (index !== -1) {
          this.activeWaiters.splice(index, 1);
        }
        resolve();
      };
      const timer = setTimeout(done, limitMilliseconds);
      timer.unref();
      this.activeWaiters.push(done);
    });
  }

  private clearIdle(): void {
    if (this.idleTimer !== undefined) {
      clearTimeout(this.idleTimer);
      this.idleTimer = undefined;
    }
  }

  private scheduleIdle(): void {
    this.clearIdle();
    if (
      this.active !== undefined ||
      this.queue.length > 0 ||
      this.child === undefined
    ) {
      return;
    }
    this.idleTimer = setTimeout(() => {
      this.idleTimer = undefined;
      if (this.active === undefined && this.queue.length === 0) {
        this.stopChild();
      }
    }, this.idleMilliseconds);
    this.idleTimer.unref();
  }

  private stopChild(): void {
    const running = this.child;
    this.child = undefined;
    this.stdoutBuffer = '';
    this.stderrBuffer = '';
    if (running === undefined) {
      return;
    }
    void this.shutdownChild(running, false);
  }

  private ensureChild(): ExifToolProcess {
    if (this.child !== undefined) {
      return this.child;
    }
    const child = this.spawnProcess(
      this.program,
      [
        '-stay_open',
        'True',
        '-@',
        '-',
        '-common_args',
        '-charset',
        'filename=UTF8',
        '-api',
        'largefilesupport=1',
      ],
      {
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true,
        detached: this.platform !== 'win32',
      },
    );
    this.child = child;
    this.stdoutBuffer = '';
    this.stderrBuffer = '';
    child.stdin.on('error', () => undefined);
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => {
      if (this.child !== child) {
        return;
      }
      this.stdoutBuffer += chunk;
      this.tryFinish();
    });
    child.stderr.on('data', (chunk: string) => {
      if (this.child !== child) {
        return;
      }
      this.stderrBuffer += chunk;
      this.tryFinish();
    });
    child.once('error', (error) => {
      if (this.child !== child) {
        return;
      }
      this.child = undefined;
      this.failActive(
        error instanceof Error ? error : new Error(messageOf(error)),
      );
      this.pump();
    });
    child.once('close', (code) => {
      if (this.child !== child) {
        return;
      }
      this.child = undefined;
      if (this.active !== undefined) {
        this.failActive(
          new Error(
            this.stderrBuffer.trim() ||
              `ExifTool exited unexpectedly (${code ?? 'signal'}).`,
          ),
        );
      }
      this.pump();
    });
    return child;
  }

  private pump(): void {
    if (this.active !== undefined || this.disposed) {
      return;
    }
    while (this.queue.length > 0) {
      const next = this.queue.shift();
      if (next === undefined || next.settled) {
        continue;
      }
      if (next.signal?.aborted === true) {
        finishJob(next, { ok: false, error: abortedError() });
        continue;
      }
      this.clearIdle();
      this.active = next;
      this.stdoutBuffer = '';
      this.stderrBuffer = '';
      let child: ExifToolProcess;
      try {
        child = this.ensureChild();
      } catch (error) {
        this.failActive(
          error instanceof Error ? error : new Error(messageOf(error)),
        );
        continue;
      }
      const payload = `${[
        '-echo4',
        `{ready${next.id}}`,
        ...next.args,
        `-execute${next.id}`,
      ].join('\n')}\n`;
      child.stdin.write(payload, 'utf8');
      return;
    }
    this.scheduleIdle();
  }

  private tryFinish(): void {
    const job = this.active;
    if (job === undefined) {
      return;
    }
    const out = splitAtReady(this.stdoutBuffer, job.id);
    const err = splitAtReady(this.stderrBuffer, job.id);
    if (out === undefined || err === undefined) {
      return;
    }
    this.stdoutBuffer = out.after;
    this.stderrBuffer = err.after;
    this.active = undefined;
    finishJob(job, {
      ok: true,
      result: { output: out.before, errors: err.before },
    });
    this.notifyActiveSettled();
    this.pump();
  }

  private failActive(error: Error): void {
    const job = this.active;
    this.active = undefined;
    this.stdoutBuffer = '';
    this.stderrBuffer = '';
    if (job !== undefined) {
      finishJob(job, { ok: false, error });
    }
    this.notifyActiveSettled();
  }

  private failQueued(error: Error): void {
    while (this.queue.length > 0) {
      const queued = this.queue.shift();
      if (queued !== undefined) {
        finishJob(queued, { ok: false, error });
      }
    }
  }
}

export function exifToolAt(
  program: string,
  options?: ExifToolClientOptions,
): ExifToolClient {
  return new PersistentExifTool(program, options);
}
