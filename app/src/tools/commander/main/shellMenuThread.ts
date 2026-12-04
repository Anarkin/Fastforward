import * as path from 'node:path';
import { Worker } from 'node:worker_threads';
import koffi from 'koffi';
import { appFs } from '../../../lib/main/appFiles';
import {
  closeMessage,
  wakeMessage,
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
  readonly control: Promise<unknown>;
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
      'bool PostMessageW(void *window, uint32_t message, uintptr_t w, intptr_t l)',
    );
  let running: Running | undefined;
  let asked = 0;
  let controlWindow: unknown;
  let closed = false;

  const start = (): Running => {
    const worker = new Worker(appFs.readFileSync(file, 'utf8'), {
      eval: true,
      workerData: { koffi: koffiFile },
    });
    worker.unref();
    const waiting = new Map<number, (failed: string | undefined) => void>();
    const control = new Promise<unknown>((resolve) => {
      const ended = (why: string) => {
        resolve(undefined);
        if (running?.worker === worker) {
          running = undefined;
          controlWindow = undefined;
        }
        for (const done of waiting.values()) {
          done(why);
        }
        waiting.clear();
      };
      worker.on('message', (answer: ShellMenuAnswer) => {
        if ('window' in answer) {
          controlWindow = koffi.decode(Buffer.from(answer.window), 'void *');
          resolve(controlWindow);
          if (closed) {
            postMessage(controlWindow, closeMessage, 0, 0);
          }
          return;
        }
        waiting.get(answer.shown)?.(answer.failed);
        waiting.delete(answer.shown);
      });
      worker.on('error', (error) => ended(error.message));
      worker.on('exit', (code) => ended(`exit ${code}`));
    });
    return { worker, control, waiting };
  };

  return {
    show: async (owner, files, at, extended) => {
      running ??= start();
      const { worker, control, waiting } = running;
      const id = (asked += 1);
      const failed = new Promise<string | undefined>((resolve) => {
        waiting.set(id, resolve);
      });
      const ask: ShellMenuAsk = { id, owner: [...owner], files, at, extended };
      worker.postMessage(ask);
      const window = await control;
      if (window !== undefined) {
        postMessage(window, wakeMessage, 0, 0);
      }
      const why = await failed;
      if (why !== undefined) {
        throw new Error(why);
      }
    },
    close: () => {
      closed = true;
      if (controlWindow !== undefined) {
        postMessage(controlWindow, closeMessage, 0, 0);
      }
    },
  };
}
