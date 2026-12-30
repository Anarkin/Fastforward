import * as path from 'node:path';
import { Worker } from 'node:worker_threads';
import { appFs } from '../../../lib/main/appFiles';
import type { BinSummary } from '../shared/bin';
import type { BinEmptyResult } from './binAccess';
import {
  windowsComAnswerOf,
  type WindowsComAnswer,
  type WindowsComAsk,
  type WindowsComRequest,
} from './windowsComAsks';

const defaultIdleMillis = 30_000;
const defaultCloseWaitMillis = 500;

export interface WindowsComThread {
  knownFolder(name: string): Promise<string | undefined>;
  streamsFromGoogleDrive(file: string): Promise<boolean>;
  queryRecycleBin(): Promise<BinSummary>;
  emptyRecycleBin(): Promise<BinEmptyResult>;
  close(): void;
}

export interface WindowsComThreadOptions {
  readonly idleMillis?: number;
  readonly closeWaitMillis?: number;
}

type Served =
  | { readonly answer: WindowsComAnswer }
  | { readonly ended: true; readonly untaken: boolean };

interface Running {
  readonly worker: Worker;
  readonly waiting: Map<number, (served: Served) => void>;
  ended: boolean;
  retiring: boolean;
  terminateTimer: NodeJS.Timeout | undefined;
}

export function windowsComThread(
  folder: string,
  koffiFile: string,
  options: WindowsComThreadOptions = {},
): WindowsComThread | undefined {
  const file = path.join(folder, 'windowsComWorker.js');
  if (!appFs.existsSync(file)) {
    return undefined;
  }
  const idle = options.idleMillis ?? defaultIdleMillis;
  const closeWait = options.closeWaitMillis ?? defaultCloseWaitMillis;
  let code: string | undefined;
  let running: Running | undefined;
  let resting: NodeJS.Timeout | undefined;
  let closed = false;
  let asked = 0;

  const retire = (instance: Running): void => {
    instance.retiring = true;
    if (running === instance) {
      running = undefined;
    }
    if (instance.ended) {
      return;
    }
    try {
      const closing: WindowsComAsk = { kind: 'close' };
      instance.worker.postMessage(closing);
    } catch {
      void instance.worker.terminate();
      return;
    }
    if (instance.terminateTimer === undefined) {
      instance.terminateTimer = setTimeout(() => {
        if (!instance.ended) {
          void instance.worker.terminate();
        }
      }, closeWait);
      instance.terminateTimer.unref();
    }
  };

  const rest = (): void => {
    clearTimeout(resting);
    resting = undefined;
    const current = running;
    if (closed || current === undefined || current.waiting.size > 0) {
      return;
    }
    resting = setTimeout(() => {
      resting = undefined;
      if (running === current && current.waiting.size === 0) {
        retire(current);
      }
    }, idle);
    resting.unref();
  };

  const start = (): Running => {
    code ??= appFs.readFileSync(file, 'utf8');
    const worker = new Worker(code, {
      eval: true,
      workerData: { koffi: koffiFile },
    });
    worker.unref();
    const instance: Running = {
      worker,
      waiting: new Map(),
      ended: false,
      retiring: false,
      terminateTimer: undefined,
    };
    const finish = (untaken: boolean): void => {
      if (instance.ended) {
        return;
      }
      instance.ended = true;
      clearTimeout(instance.terminateTimer);
      instance.terminateTimer = undefined;
      if (running === instance) {
        running = undefined;
      }
      const pending = [...instance.waiting.values()];
      instance.waiting.clear();
      for (const resolve of pending) {
        resolve({ ended: true, untaken });
      }
    };
    worker.on('message', (raw: unknown) => {
      const answer = windowsComAnswerOf(raw);
      if (answer === undefined) {
        return;
      }
      const resolve = instance.waiting.get(answer.id);
      if (resolve === undefined) {
        return;
      }
      instance.waiting.delete(answer.id);
      resolve({ answer });
      rest();
    });
    worker.on('error', () => finish(false));
    worker.on('exit', (exitCode) =>
      finish(!closed && !instance.retiring && exitCode === 0),
    );
    return instance;
  };

  const sendOnce = (ask: WindowsComRequest): Promise<Served> => {
    if (closed) {
      return Promise.resolve({ ended: true, untaken: false });
    }
    clearTimeout(resting);
    resting = undefined;
    const instance = (running ??= start());
    return new Promise((resolve) => {
      instance.waiting.set(ask.id, resolve);
      try {
        instance.worker.postMessage(ask);
      } catch {
        instance.waiting.delete(ask.id);
        resolve({ ended: true, untaken: false });
      }
    });
  };

  const serve = async (
    ask: WindowsComRequest,
  ): Promise<WindowsComAnswer | undefined> => {
    const first = await sendOnce(ask);
    const served =
      'ended' in first && first.untaken && !closed
        ? await sendOnce(ask)
        : first;
    return 'answer' in served ? served.answer : undefined;
  };

  return {
    knownFolder: async (name) => {
      const answer = await serve({
        id: (asked += 1),
        kind: 'knownFolder',
        name,
      });
      return answer?.kind === 'knownFolder' ? answer.folder : undefined;
    },
    streamsFromGoogleDrive: async (filePath) => {
      const answer = await serve({
        id: (asked += 1),
        kind: 'googleDriveStream',
        file: filePath,
      });
      return answer?.kind === 'googleDriveStream' ? answer.streamed : false;
    },
    queryRecycleBin: async () => {
      const answer = await serve({
        id: (asked += 1),
        kind: 'queryRecycleBin',
      });
      if (answer?.kind === 'queryRecycleBin') {
        return answer.summary;
      }
      throw new Error(
        answer?.kind === 'failed'
          ? answer.message
          : 'Recycle Bin worker stopped.',
      );
    },
    emptyRecycleBin: async () => {
      const answer = await serve({
        id: (asked += 1),
        kind: 'emptyRecycleBin',
      });
      if (answer?.kind === 'emptyRecycleBin') {
        return answer.result;
      }
      throw new Error(
        answer?.kind === 'failed'
          ? answer.message
          : 'Recycle Bin worker stopped.',
      );
    },
    close: () => {
      closed = true;
      clearTimeout(resting);
      resting = undefined;
      const closing = running;
      running = undefined;
      if (closing !== undefined) {
        const pending = [...closing.waiting.values()];
        closing.waiting.clear();
        for (const resolve of pending) {
          resolve({ ended: true, untaken: false });
        }
        retire(closing);
      }
    },
  };
}
