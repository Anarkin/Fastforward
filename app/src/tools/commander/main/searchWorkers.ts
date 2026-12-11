import { workerPool, type PooledTask } from './workerPool';
import { strings } from '../../../lib/shared/strings';
import type { SearchStep, SearchStepped, SearchWalker } from './searchWalk';

export interface SearchWorkerAsk extends SearchStep {
  readonly stop?: SharedArrayBuffer;
}

const nothingSearched: SearchStepped = {
  folders: [],
  walked: 0,
  failed: 0,
  matched: 0,
  skippedOnline: 0,
  rest: [],
};

export function searchWorkers(
  folder: string,
  koffi: string | undefined,
): (SearchWalker & { close(): void }) | undefined {
  const closing = new SharedArrayBuffer(4);
  const closingFlag = new Int32Array(closing);
  const pool = workerPool<SearchWorkerAsk, SearchStepped>(
    folder,
    'searchWorker.js',
    { koffi, closing },
    { cooperative: true, cooperativeShutdown: true },
  );
  if (pool === undefined) {
    return undefined;
  }
  return {
    walk: (step, signal) =>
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
        const task: PooledTask<SearchWorkerAsk, SearchStepped> = {
          asked: { ...step, stop },
          signal,
          answered: (stepped) =>
            finish(() => resolve(signal.aborted ? nothingSearched : stepped)),
          unanswered: (why) =>
            finish(() =>
              why === 'aborted'
                ? resolve(nothingSearched)
                : reject(
                    new Error(
                      why === 'lost'
                        ? strings.errors.searchWorkerStopped
                        : strings.errors.searchWorkersClosed,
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
