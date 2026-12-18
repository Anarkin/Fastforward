import * as path from 'node:path';
import { Worker } from 'node:worker_threads';
import { appFs } from '../../../lib/main/appFiles';
import { workerCount } from '../shared/workers';

const idleMillis = 30_000;
const cooperativeCloseMillis = 500;

type Unanswered = 'aborted' | 'lost' | 'closed';

export interface PooledTask<Ask, Answer> {
  readonly asked: Ask;
  readonly signal: AbortSignal;
  readonly answered: (answer: Answer) => void;
  readonly unanswered: (why: Unanswered) => void;
}

export interface WorkerPool<Ask, Answer> {
  readonly run: (task: PooledTask<Ask, Answer>) => void;
  readonly stop: (task: PooledTask<Ask, Answer>) => void;
  readonly close: () => void;
}

export interface WorkerPoolOptions {
  readonly cooperative?: boolean;
  readonly cooperativeShutdown?: boolean;
}

interface Thread<Ask, Answer> {
  readonly worker: Worker;
  task: PooledTask<Ask, Answer> | undefined;
  draining: boolean;
  closeTimer: NodeJS.Timeout | undefined;
}

export function workerPool<Ask, Answer>(
  folder: string,
  workerFile: string,
  workerData?: unknown,
  options: WorkerPoolOptions = {},
): WorkerPool<Ask, Answer> | undefined {
  const file = path.join(folder, workerFile);
  if (!appFs.existsSync(file)) {
    return undefined;
  }
  const cooperative = options.cooperative === true;
  const cooperativeShutdown = options.cooperativeShutdown === true;
  let code: string | undefined;
  const threads: Thread<Ask, Answer>[] = [];
  const queue = new Set<PooledTask<Ask, Answer>>();
  let resting: NodeJS.Timeout | undefined;
  let closed = false;

  const endThread = (thread: Thread<Ask, Answer>) => {
    clearTimeout(thread.closeTimer);
    thread.closeTimer = undefined;
    if (!cooperativeShutdown) {
      void thread.worker.terminate();
      return;
    }
    thread.closeTimer = setTimeout(() => {
      thread.closeTimer = undefined;
      void thread.worker.terminate();
    }, cooperativeCloseMillis);
    thread.closeTimer.unref();
    try {
      thread.worker.postMessage(null);
    } catch {
      clearTimeout(thread.closeTimer);
      thread.closeTimer = undefined;
      void thread.worker.terminate();
    }
  };

  const rest = () => {
    clearTimeout(resting);
    if (
      closed ||
      queue.size > 0 ||
      threads.some((thread) => thread.task !== undefined || thread.draining)
    ) {
      return;
    }
    resting = setTimeout(() => {
      for (const thread of threads.splice(0)) {
        endThread(thread);
      }
    }, idleMillis);
    resting.unref();
  };

  const spawn = (): Thread<Ask, Answer> => {
    code ??= appFs.readFileSync(file, 'utf8');
    const worker = new Worker(code, {
      eval: true,
      ...(workerData !== undefined && { workerData }),
    });
    worker.unref();
    const thread: Thread<Ask, Answer> = {
      worker,
      task: undefined,
      draining: false,
      closeTimer: undefined,
    };
    worker.on('message', (answer: Answer) => {
      if (thread.draining) {
        thread.draining = false;
        clearTimeout(thread.closeTimer);
        thread.closeTimer = undefined;
        if (closed) {
          endThread(thread);
          return;
        }
        next();
        return;
      }
      const { task } = thread;
      thread.task = undefined;
      task?.answered(answer);
      next();
    });
    const lost = () => {
      clearTimeout(thread.closeTimer);
      thread.closeTimer = undefined;
      const at = threads.indexOf(thread);
      if (at !== -1) {
        threads.splice(at, 1);
      }
      const { task } = thread;
      thread.task = undefined;
      thread.draining = false;
      task?.unanswered('lost');
      next();
    };
    worker.on('error', lost);
    worker.on('exit', lost);
    threads.push(thread);
    return thread;
  };

  const next = () => {
    for (const task of queue) {
      if (task.signal.aborted) {
        queue.delete(task);
        task.unanswered('aborted');
        continue;
      }
      const thread =
        threads.find((each) => each.task === undefined && !each.draining) ??
        (threads.length < workerCount && !closed ? spawn() : undefined);
      if (thread === undefined) {
        break;
      }
      queue.delete(task);
      thread.task = task;
      thread.worker.postMessage(task.asked);
    }
    rest();
  };

  return {
    run: (task) => {
      if (closed) {
        task.unanswered('closed');
        return;
      }
      if (task.signal.aborted) {
        task.unanswered('aborted');
        return;
      }
      queue.add(task);
      next();
    },
    stop: (task) => {
      if (queue.delete(task)) {
        task.unanswered('aborted');
        rest();
        return;
      }
      const running = threads.find((thread) => thread.task === task);
      if (running !== undefined) {
        running.task = undefined;
        if (cooperative) {
          running.draining = true;
          clearTimeout(running.closeTimer);
          running.closeTimer = setTimeout(() => {
            if (!running.draining) {
              return;
            }
            running.draining = false;
            running.closeTimer = undefined;
            const at = threads.indexOf(running);
            if (at !== -1) {
              threads.splice(at, 1);
            }
            void running.worker.terminate();
            next();
          }, cooperativeCloseMillis);
          running.closeTimer.unref();
          task.unanswered('aborted');
          next();
          return;
        }
        threads.splice(threads.indexOf(running), 1);
        task.unanswered('aborted');
        void running.worker.terminate();
        next();
      }
    },
    close: () => {
      closed = true;
      clearTimeout(resting);
      const pending = [...queue];
      queue.clear();
      for (const task of pending) {
        task.unanswered('closed');
      }
      for (const thread of threads.splice(0)) {
        const { task } = thread;
        thread.task = undefined;
        const busy = task !== undefined || thread.draining;
        task?.unanswered('closed');
        if (cooperative && busy) {
          thread.draining = true;
          clearTimeout(thread.closeTimer);
          thread.closeTimer = setTimeout(() => {
            void thread.worker.terminate();
          }, cooperativeCloseMillis);
          thread.closeTimer.unref();
        } else {
          endThread(thread);
        }
      }
    },
  };
}
