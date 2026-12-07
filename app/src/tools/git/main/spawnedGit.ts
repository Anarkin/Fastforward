import { EventEmitter } from 'node:events';
import { appFs } from '../../../lib/main/appFiles';
import { join } from 'node:path';
import { Readable, Writable } from 'node:stream';
import { Worker } from 'node:worker_threads';
import { unpackedKoffi } from '../../../lib/main/unpacked';
import { strings } from '../../../lib/shared/strings';
import {
  serveGitSpawns,
  type FromSpawner,
  type OutputStream,
  type ToSpawner,
} from './gitSpawner';
import { processHolderAt } from './processHold';
import { stopTree } from './processTree';
import { commandOf, timedGit } from './slowGit';

export interface SpawnOptions {
  readonly cwd: string;
  readonly env: NodeJS.ProcessEnv;
  readonly detached: boolean;
}

export class GitChild extends EventEmitter<{
  error: [Error];
  exit: [number | null, NodeJS.Signals | null];
  close: [number | null, NodeJS.Signals | null];
}> {
  pid: number | undefined;
  exitCode: number | null = null;
  signalCode: NodeJS.Signals | null = null;
  readonly stdout: Readable;
  readonly stderr: Readable;
  readonly stdin: Writable;
  private stopping: Promise<void> | undefined;
  private endStopping: (() => void) | undefined;
  private closed = false;
  private stopped = false;
  private readonly started = Promise.withResolvers<void>();

  constructor(
    private readonly id: number,
    private readonly send: (message: ToSpawner) => void,
    private readonly onLost?: (pid: number) => void,
  ) {
    super();
    this.stdout = this.output('stdout');
    this.stderr = this.output('stderr');
    this.stdin = new Writable({
      write: (chunk: Buffer, _encoding, done) => {
        if (!this.closed) {
          send({ type: 'input', id, data: chunk, end: false });
        }
        done();
      },
      final: (done) => {
        if (!this.closed) {
          send({ type: 'input', id, data: undefined, end: true });
        }
        done();
      },
    });
  }

  stop(): Promise<void> {
    this.stopping ??= this.closed
      ? Promise.resolve()
      : new Promise((resolve) => {
          this.endStopping = resolve;
          this.send({ type: 'stop', id: this.id });
        });
    return this.stopping;
  }

  get spawned(): Promise<void> {
    return this.started.promise;
  }

  kill(): boolean {
    void this.stop();
    return true;
  }

  get finished(): boolean {
    return this.closed && (this.stopping === undefined || this.stopped);
  }

  get wasStopped(): boolean {
    return this.stopping !== undefined;
  }

  pauseOutput(stream: OutputStream): void {
    if (!this.closed) {
      this.send({ type: 'pauseOutput', id: this.id, stream });
    }
  }

  resumeOutput(stream: OutputStream): void {
    if (!this.closed) {
      this.send({ type: 'resumeOutput', id: this.id, stream });
    }
  }

  receive(message: FromSpawner): void {
    switch (message.type) {
      case 'spawned':
        this.pid = message.pid;
        this.started.resolve();
        return;
      case 'output': {
        const stream = this[message.stream];
        if (!stream.destroyed) {
          const { buffer, byteOffset, byteLength } = message.data;
          stream.push(Buffer.from(buffer, byteOffset, byteLength));
        }
        return;
      }
      case 'error':
        this.started.resolve();
        if (this.pid === undefined) {
          this.closed = true;
        }
        this.emit(
          'error',
          Object.assign(
            new Error(message.message),
            message.code === undefined ? {} : { code: message.code },
          ),
        );
        return;
      case 'exit':
        this.exitCode = message.code;
        this.signalCode = message.signal;
        this.emit('exit', message.code, message.signal);
        return;
      case 'close':
        this.closed = true;
        this.exitCode = message.code;
        this.signalCode = message.signal;
        for (const stream of [this.stdout, this.stderr]) {
          if (!stream.destroyed) {
            stream.push(null);
          }
        }
        setImmediate(() => this.emit('close', message.code, message.signal));
        return;
      case 'stopped':
        this.stopped = true;
        this.endStopping?.();
        return;
      default:
        message satisfies never;
    }
  }

  lost(): void {
    const orphan =
      !this.closed && this.exitCode === null && this.signalCode === null
        ? this.pid
        : undefined;
    this.closed = true;
    this.stopped = true;
    for (const stream of [this.stdout, this.stderr]) {
      if (!stream.destroyed) {
        stream.push(null);
      }
    }
    this.started.resolve();
    this.endStopping?.();
    if (orphan !== undefined) {
      this.onLost?.(orphan);
    }
    if (this.listenerCount('error') > 0) {
      this.emit('error', new Error(strings.errors.gitStarterStopped));
    }
  }

  private output(stream: OutputStream): Readable {
    return new Readable({
      read: () => undefined,
      destroy: (error, done) => {
        if (!this.closed) {
          this.send({ type: 'closeOutput', id: this.id, stream });
        }
        done(error);
      },
    });
  }
}

interface Connection {
  readonly send: (message: ToSpawner) => void;
}

function inThread(
  koffi: string | undefined,
  receive: (message: FromSpawner) => void,
): Connection {
  const toSpawner = new EventEmitter();
  serveGitSpawns(
    {
      postMessage: (message) => {
        const copy = structuredClone(message);
        setImmediate(() => receive(copy));
      },
      on: (event, listener) => toSpawner.on(event, listener),
    },
    processHolderAt(koffi),
  );
  return {
    send: (message) => {
      const copy = structuredClone(message);
      setImmediate(() => toSpawner.emit('message', copy));
    },
  };
}

function inWorker(
  file: string,
  koffi: string | undefined,
  receive: (message: FromSpawner) => void,
  lost: () => void,
): Connection {
  const worker = new Worker(appFs.readFileSync(file, 'utf8'), {
    eval: true,
    workerData: { koffi },
  });
  worker.unref();
  worker.on('message', receive);
  worker.on('error', lost);
  worker.on('exit', lost);
  return { send: (message) => worker.postMessage(message) };
}

export interface GitStarter {
  readonly threaded: boolean;
  spawn(
    command: string,
    args: readonly string[],
    options: SpawnOptions,
  ): GitChild;
}

const starterFile = 'gitSpawner.js';

const mostThreads = 4;

export function threadFor(starting: readonly number[], most: number): number {
  const idle = starting.indexOf(0);
  if (idle !== -1) {
    return idle;
  }
  if (starting.length < most) {
    return starting.length;
  }
  return starting.indexOf(Math.min(...starting));
}

interface Thread {
  readonly connection: Connection;
  readonly children: Map<number, GitChild>;
  readonly starting: Set<number>;
}

export function koffiOnWindows(): string | undefined {
  return process.platform === 'win32' ? unpackedKoffi() : undefined;
}

export function gitStarter(
  folder: string,
  koffi = koffiOnWindows(),
): GitStarter {
  const file = join(folder, starterFile);
  const threaded = appFs.existsSync(file);
  const held = processHolderAt(koffi);
  const threads: Thread[] = [];
  let lastId = 0;
  const opened = (): Thread => {
    const children = new Map<number, GitChild>();
    const starting = new Set<number>();
    const receive = (message: FromSpawner) => {
      if (message.type === 'spawned' || message.type === 'error') {
        starting.delete(message.id);
      }
      const child = children.get(message.id);
      child?.receive(message);
      if (child?.finished === true) {
        children.delete(message.id);
      }
    };
    const thread: Thread = {
      connection: threaded
        ? inWorker(file, koffi, receive, () => {
            const at = threads.indexOf(thread);
            if (at === -1) {
              return;
            }
            threads.splice(at, 1);
            const orphans = [...children.values()];
            children.clear();
            for (const child of orphans) {
              try {
                child.lost();
              } catch {}
            }
          })
        : inThread(koffi, receive),
      children,
      starting,
    };
    return thread;
  };
  const chosen = (): Thread => {
    const index = threadFor(
      threads.map((thread) => thread.starting.size),
      threaded ? mostThreads : 1,
    );
    const known = threads[index];
    if (known !== undefined) {
      return known;
    }
    const thread = opened();
    threads.push(thread);
    return thread;
  };
  return {
    threaded,
    spawn: (command, args, { cwd, env, detached }) => {
      const id = ++lastId;
      const thread = chosen();
      const { send } = thread.connection;
      const child = new GitChild(id, send, (pid) => {
        void stopTree(
          { pid, exitCode: null, signalCode: null, kill: () => false },
          process.platform,
          held,
          undefined,
          false,
        ).catch(() => undefined);
      });
      thread.children.set(id, child);
      thread.starting.add(id);
      send({ type: 'spawn', id, command, args, cwd, env, detached });
      const number = threads.indexOf(thread) + 1;
      void timedGit(child.spawned, (milliseconds, ended) =>
        strings.log.slowGitStart(
          commandOf(args),
          cwd,
          number,
          milliseconds,
          ended,
        ),
      );
      return child;
    },
  };
}

let starter: GitStarter | undefined;

export function spawnGit(
  command: string,
  args: readonly string[],
  options: SpawnOptions,
): GitChild {
  starter ??= gitStarter(__dirname);
  return starter.spawn(command, args, options);
}
