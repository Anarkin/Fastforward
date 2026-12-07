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

type Served =
  | { readonly failed: string | undefined }
  | { readonly ended: string; readonly untaken: boolean };

interface Running {
  readonly worker: Worker;
  readonly shared: SharedArrayBuffer;
  readonly ready: Promise<boolean>;
  readonly exited: Promise<void>;
  readonly waiting: Map<number, (served: Served) => void>;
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
      'int PostMessageW(intptr_t window, uint32_t message, uintptr_t w, intptr_t l)',
    );
  let running: Running | undefined;
  let exiting: Promise<void> | undefined;
  let generation = 0;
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
    const waiting = new Map<number, (served: Served) => void>();
    const exitDone = Promise.withResolvers<void>();
    const ready = new Promise<boolean>((resolve) => {
      const ended = (why: string, untaken: boolean) => {
        resolve(false);
        if (running?.worker === worker) {
          running = undefined;
        }
        for (const done of waiting.values()) {
          done({ ended: why, untaken });
        }
        waiting.clear();
      };
      worker.on('message', (answer: ShellMenuAnswer) => {
        if ('ready' in answer) {
          resolve(true);
          return;
        }
        waiting.get(answer.shown)?.({ failed: answer.failed });
        waiting.delete(answer.shown);
      });
      worker.on('error', (error: Error) => ended(error.message, false));
      worker.on('exit', (code) => {
        ended(
          `exit ${code}`,
          code === 0 &&
            Atomics.load(new Int32Array(shared), closeAskedAt) === 0,
        );
        exitDone.resolve();
      });
    });
    return { worker, shared, ready, exited: exitDone.promise, waiting };
  };

  const serve = async (ask: ShellMenuAsk): Promise<Served> => {
    const mine = generation;
    for (let closing = exiting; closing !== undefined; closing = exiting) {
      await closing;
      if (mine !== generation) {
        return { ended: 'exit 0', untaken: false };
      }
    }
    running ??= start();
    const { worker, shared, ready, waiting } = running;
    const served = new Promise<Served>((resolve) => {
      waiting.set(ask.id, resolve);
    });
    worker.postMessage(ask);
    if (await ready) {
      post(shared, wakeMessage);
    }
    return served;
  };

  return {
    show: async (owner, files, at, extended) => {
      const id = (asked += 1);
      const ask: ShellMenuAsk = { id, owner: [...owner], files, at, extended };
      const first = await serve(ask);
      const served =
        'ended' in first && first.untaken ? await serve(ask) : first;
      const why = 'ended' in served ? served.ended : served.failed;
      if (why !== undefined) {
        throw new Error(why);
      }
    },
    close: () => {
      generation += 1;
      if (running !== undefined) {
        const closing = running;
        const done = closing.exited.finally(() => {
          if (exiting === done) {
            exiting = undefined;
          }
        });
        exiting = done;
        running = undefined;
        Atomics.store(new Int32Array(closing.shared), closeAskedAt, 1);
        post(closing.shared, closeMessage);
      }
    },
  };
}
