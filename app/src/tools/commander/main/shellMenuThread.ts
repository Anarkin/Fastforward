import * as path from 'node:path';
import { Worker } from 'node:worker_threads';
import koffi from 'koffi';
import { appFs } from '../../../lib/main/appFiles';
import {
  closeAskedAt,
  closeMessage,
  sharedBytes,
  wakeMessage,
  windowAt,
  type ShellMenuAnswer,
  type ShellMenuAsk,
} from './shellMenuAsks';
import type { ScreenPoint } from './windowsShellMenu';

export interface ShellMenuThread {
  show(
    owner: Buffer,
    files: readonly string[],
    at: ScreenPoint,
    extended: boolean,
  ): Promise<void>;
  close(): void;
}

interface Running {
  readonly worker: Worker;
  readonly shared: SharedArrayBuffer;
  readonly ready: Promise<boolean>;
  readonly waiting: Map<number, (failed: string | undefined) => void>;
}

export function shellMenuThread(
  folder: string,
  koffiFile: string,
): ShellMenuThread | undefined {
  const file = path.join(folder, 'shellMenuWorker.js');
  if (!appFs.existsSync(file)) {
    return undefined;
  }
  const postMessage = koffi
    .load('user32.dll')
    .func(
      'bool PostMessageW(intptr_t window, uint32_t message, uintptr_t w, intptr_t l)',
    );
  let running: Running | undefined;
  let asked = 0;

  const post = (shared: SharedArrayBuffer, message: number): void => {
    const window = Atomics.load(new BigInt64Array(shared), windowAt);
    if (window !== 0n) {
      postMessage(window, message, 0, 0);
    }
  };

  const start = (): Running => {
    const shared = new SharedArrayBuffer(sharedBytes);
    const worker = new Worker(appFs.readFileSync(file, 'utf8'), {
      eval: true,
      workerData: { koffi: koffiFile, shared },
    });
    worker.unref();
    const waiting = new Map<number, (failed: string | undefined) => void>();
    const ready = new Promise<boolean>((resolve) => {
      const ended = (why: string) => {
        resolve(false);
        if (running?.worker === worker) {
          running = undefined;
        }
        for (const done of waiting.values()) {
          done(why);
        }
        waiting.clear();
      };
      worker.on('message', (answer: ShellMenuAnswer) => {
        if ('ready' in answer) {
          resolve(true);
          return;
        }
        waiting.get(answer.shown)?.(answer.failed);
        waiting.delete(answer.shown);
      });
      worker.on('error', (error) => ended(error.message));
      worker.on('exit', (code) => ended(`exit ${code}`));
    });
    return { worker, shared, ready, waiting };
  };

  return {
    show: async (owner, files, at, extended) => {
      running ??= start();
      const { worker, shared, ready, waiting } = running;
      const id = (asked += 1);
      const failed = new Promise<string | undefined>((resolve) => {
        waiting.set(id, resolve);
      });
      const ask: ShellMenuAsk = { id, owner: [...owner], files, at, extended };
      worker.postMessage(ask);
      if (await ready) {
        post(shared, wakeMessage);
      }
      const why = await failed;
      if (why !== undefined) {
        throw new Error(why);
      }
    },
    close: () => {
      if (running !== undefined) {
        Atomics.store(new Int32Array(running.shared), closeAskedAt, 1);
        post(running.shared, closeMessage);
        running = undefined;
      }
    },
  };
}
