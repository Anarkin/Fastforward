import { codeOf, messageOf } from '../../../lib/shared/errors';
import { type ChildProcess, spawn } from 'node:child_process';
import type { ProcessHolder } from '../../../lib/main/processHold';
import { stopTree } from '../../../lib/main/processTree';

export type OutputStream = 'stdout' | 'stderr';

export type ToSpawner =
  | {
      readonly type: 'spawn';
      readonly id: number;
      readonly command: string;
      readonly args: readonly string[];
      readonly cwd: string;
      readonly env: NodeJS.ProcessEnv;
      readonly detached: boolean;
    }
  | {
      readonly type: 'input';
      readonly id: number;
      readonly data: Uint8Array | undefined;
      readonly end: boolean;
    }
  | {
      readonly type: 'closeOutput' | 'pauseOutput' | 'resumeOutput';
      readonly id: number;
      readonly stream: OutputStream;
    }
  | { readonly type: 'stop'; readonly id: number };

export type FromSpawner =
  | { readonly type: 'spawned'; readonly id: number; readonly pid?: number }
  | {
      readonly type: 'output';
      readonly id: number;
      readonly stream: OutputStream;
      readonly data: Uint8Array;
    }
  | {
      readonly type: 'error';
      readonly id: number;
      readonly message: string;
      readonly code?: string | number;
    }
  | {
      readonly type: 'exit' | 'close';
      readonly id: number;
      readonly code: number | null;
      readonly signal: NodeJS.Signals | null;
    }
  | { readonly type: 'stopped'; readonly id: number };

export interface SpawnerPort {
  postMessage(message: FromSpawner, transfer?: ArrayBuffer[]): void;
  on(event: 'message', listener: (message: ToSpawner) => void): unknown;
}

const quietTimeBeforeClosingOutput = 200;

interface SpawnedChild {
  readonly child: ChildProcess;
  readonly paused: Set<OutputStream>;
  readonly closeOnceQuiet: () => void;
  readonly clearQuietTimer: () => void;
}

export function serveGitSpawns(
  port: SpawnerPort,
  held: ProcessHolder,
  stop: typeof stopTree = stopTree,
): void {
  const children = new Map<number, SpawnedChild>();
  const failed = (id: number, error: unknown) => {
    const code = codeOf(error);
    port.postMessage({
      type: 'error',
      id,
      message: messageOf(error),
      ...(code !== undefined && { code }),
    });
  };
  const started = (message: Extract<ToSpawner, { type: 'spawn' }>) => {
    const { id } = message;
    let child: ChildProcess;
    try {
      child = spawn(message.command, [...message.args], {
        cwd: message.cwd,
        env: message.env,
        windowsHide: true,
        detached: message.detached,
      });
    } catch (error) {
      failed(id, error);
      return;
    }
    const paused = new Set<OutputStream>();
    let exited = false;
    let closingOutput: NodeJS.Timeout | undefined;
    const clearQuietTimer = () => {
      clearTimeout(closingOutput);
      closingOutput = undefined;
    };
    const closeOnceQuiet = () => {
      clearQuietTimer();
      if (!exited || paused.size > 0) {
        return;
      }
      closingOutput = setTimeout(() => {
        child.stdout?.destroy();
        child.stderr?.destroy();
      }, quietTimeBeforeClosingOutput);
      closingOutput.unref();
    };
    children.set(id, { child, paused, closeOnceQuiet, clearQuietTimer });
    port.postMessage({
      type: 'spawned',
      id,
      ...(child.pid === undefined ? {} : { pid: child.pid }),
    });
    for (const stream of ['stdout', 'stderr'] as const) {
      child[stream]?.on('data', (data: Buffer) => {
        closeOnceQuiet();
        const bytes = new Uint8Array(data);
        port.postMessage({ type: 'output', id, stream, data: bytes }, [
          bytes.buffer,
        ]);
      });
    }
    child.stdin?.on('error', () => undefined);
    child.on('error', (error) => {
      clearQuietTimer();
      if (child.pid === undefined) {
        children.delete(id);
      }
      failed(id, error);
    });
    child.on('exit', (code, signal) => {
      exited = true;
      closeOnceQuiet();
      port.postMessage({ type: 'exit', id, code, signal });
    });
    child.on('close', (code, signal) => {
      clearQuietTimer();
      children.delete(id);
      port.postMessage({ type: 'close', id, code, signal });
    });
  };
  const stopped = async (id: number) => {
    const entry = children.get(id);
    try {
      if (entry !== undefined) {
        entry.clearQuietTimer();
        entry.child.stdout?.destroy();
        entry.child.stderr?.destroy();
        await stop(entry.child, process.platform, held);
      }
    } catch {
    } finally {
      port.postMessage({ type: 'stopped', id });
    }
  };
  port.on('message', (message) => {
    switch (message.type) {
      case 'spawn':
        started(message);
        return;
      case 'input': {
        const input = children.get(message.id)?.child.stdin;
        if (message.data !== undefined) {
          input?.write(Buffer.from(message.data));
        }
        if (message.end) {
          input?.end();
        }
        return;
      }
      case 'closeOutput': {
        const entry = children.get(message.id);
        if (entry !== undefined) {
          entry.paused.delete(message.stream);
          entry.child[message.stream]?.destroy();
          entry.closeOnceQuiet();
        }
        return;
      }
      case 'pauseOutput': {
        const entry = children.get(message.id);
        if (entry !== undefined) {
          entry.paused.add(message.stream);
          entry.clearQuietTimer();
          entry.child[message.stream]?.pause();
        }
        return;
      }
      case 'resumeOutput': {
        const entry = children.get(message.id);
        if (entry !== undefined) {
          entry.paused.delete(message.stream);
          entry.child[message.stream]?.resume();
          entry.closeOnceQuiet();
        }
        return;
      }
      case 'stop':
        void stopped(message.id);
        return;
      default:
        message satisfies never;
    }
  });
}
