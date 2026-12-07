import { workerPool, type PooledTask } from './workerPool';
import { strings } from '../../../lib/shared/strings';
import type { SizeWalk, SizeWalked, SizeWalker } from './sizeWalk';

export interface SizeWorkerAsk extends SizeWalk {
  readonly stop?: SharedArrayBuffer;
}

const nothingWalked: SizeWalked = {
  bytes: 0,
  unread: 0,
  unreadable: false,
  rest: [],
};

export function sizeWorkers(
  folder: string,
  koffi: string | undefined,
): (SizeWalker & { close(): void }) | undefined {
  const closing = new SharedArrayBuffer(4);
  const closingFlag = new Int32Array(closing);
  const pool = workerPool<SizeWorkerAsk, SizeWalked>(
    folder,
    'sizeWorker.js',
    { koffi, closing },
    { cooperative: true },
  );
  if (pool === undefined) {
    return undefined;
  }
  return {
    walk: (walk, signal) =>
      new Promise((resolve, reject) => {
        const stop = new SharedArrayBuffer(4);
        const stopFlag = new Int32Array(stop);
        const onAbort = () => {
          Atomics.store(stopFlag, 0, 1);
          pool.stop(task);
        };
        const finish = (settle: () => void) => {
          signal.removeEventListener('abort', onAbort);
          settle();
        };
        const task: PooledTask<SizeWorkerAsk, SizeWalked> = {
          asked: { ...walk, stop },
          signal,
          answered: (walked) =>
            finish(() => resolve(signal.aborted ? nothingWalked : walked)),
          unanswered: (why) =>
            finish(() =>
              why === 'aborted'
                ? resolve(nothingWalked)
                : reject(
                    new Error(
                      why === 'lost'
                        ? strings.errors.sizeWorkerStopped
                        : strings.errors.sizeWorkersClosed,
                    ),
                  ),
            ),
        };
        signal.addEventListener('abort', onAbort, { once: true });
        pool.run(task);
      }),
    close: () => {
      Atomics.store(closingFlag, 0, 1);
      pool.close();
    },
  };
}
