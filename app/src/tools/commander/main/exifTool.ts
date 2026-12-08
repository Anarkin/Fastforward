import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import * as path from 'node:path';
import { messageOf } from '../../../lib/shared/errors';

interface ExifToolRun {
  readonly output: string;
  readonly errors: string;
}

interface ExifToolOptions {
  readonly signal?: AbortSignal | undefined;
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
  settled: boolean;
  onAbort: (() => void) | undefined;
  readonly resolve: (result: ExifToolRun) => void;
  readonly reject: (error: Error) => void;
}

const idleShutdownMilliseconds = 15_000;

function abortedError(): Error {
  return Object.assign(new Error('ExifTool operation aborted.'), {
    name: 'AbortError',
  });
}

function invalidArgument(arg: string): boolean {
  return arg === '--' || /[\r\n\0]/.test(arg) || /^[ \t#]/.test(arg);
}

function killQuietly(child: ChildProcessWithoutNullStreams): void {
  if (child.exitCode === null && child.signalCode === null) {
    try {
      child.kill();
    } catch {}
  }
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
  private child: ChildProcessWithoutNullStreams | undefined;
  private readonly queue: PendingJob[] = [];
  private active: PendingJob | undefined;
  private nextId = 1;
  private stdoutBuffer = '';
  private stderrBuffer = '';
  private idleTimer: ReturnType<typeof setTimeout> | undefined;
  private disposed = false;

  constructor(
    private readonly program: string,
    private readonly idleMilliseconds = idleShutdownMilliseconds,
  ) {}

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

  async dispose(): Promise<void> {
    this.disposed = true;
    this.clearIdle();
    const error = new Error('ExifTool has been disposed.');
    this.failAll(error);
    const running = this.child;
    this.child = undefined;
    if (running === undefined) {
      return;
    }
    await new Promise<void>((resolve) => {
      const done = () => resolve();
      running.once('close', done);
      try {
        running.stdin.end('-stay_open\nFalse\n');
      } catch {
        killQuietly(running);
      }
      setTimeout(() => {
        killQuietly(running);
        resolve();
      }, 1500).unref();
    });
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
    if (this.active !== job) {
      return;
    }
    const running = this.child;
    this.child = undefined;
    this.active = undefined;
    this.stdoutBuffer = '';
    this.stderrBuffer = '';
    if (running !== undefined) {
      killQuietly(running);
    }
    finishJob(job, { ok: false, error: abortedError() });
    this.pump();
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
    try {
      running.stdin.end('-stay_open\nFalse\n');
    } catch {
      killQuietly(running);
    }
    setTimeout(() => killQuietly(running), 1500).unref();
  }

  private ensureChild(): ChildProcessWithoutNullStreams {
    if (this.child !== undefined) {
      return this.child;
    }
    const child = spawn(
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
      let child: ChildProcessWithoutNullStreams;
      try {
        child = this.ensureChild();
      } catch (error) {
        this.failActive(
          error instanceof Error ? error : new Error(messageOf(error)),
        );
        continue;
      }
      const payload = `${[...next.args, `-execute${next.id}`].join('\n')}\n`;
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
    const pattern = new RegExp(`(?:^|\\r?\\n)\\{ready${job.id}\\}\\r?\\n`);
    const match = pattern.exec(this.stdoutBuffer);
    if (match === null) {
      return;
    }
    const lead = match[0].startsWith('{')
      ? 0
      : match[0].startsWith('\r\n')
        ? 2
        : 1;
    const output = this.stdoutBuffer.slice(0, match.index + lead);
    const errors = this.stderrBuffer;
    const remainder = this.stdoutBuffer.slice(match.index + match[0].length);
    this.stdoutBuffer = remainder;
    this.stderrBuffer = '';
    this.active = undefined;
    finishJob(job, { ok: true, result: { output, errors } });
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
  }

  private failAll(error: Error): void {
    this.failActive(error);
    while (this.queue.length > 0) {
      const queued = this.queue.shift();
      if (queued !== undefined) {
        finishJob(queued, { ok: false, error });
      }
    }
  }
}

export function exifToolAt(program: string): ExifToolClient {
  return new PersistentExifTool(program);
}
