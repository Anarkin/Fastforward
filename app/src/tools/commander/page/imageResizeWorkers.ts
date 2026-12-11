import { messageOf } from '../../../lib/shared/errors';
import type {
  FromImageResizeWorker,
  ToImageResizeWorker,
} from './imageResizeCore';

export interface ImageWorkerLike {
  postMessage(message: ToImageResizeWorker): void;
  addEventListener(
    type: 'message' | 'error' | 'messageerror',
    listener: (event: MessageEvent<FromImageResizeWorker>) => void,
  ): void;
  removeEventListener(
    type: 'message' | 'error' | 'messageerror',
    listener: (event: MessageEvent<FromImageResizeWorker>) => void,
  ): void;
  terminate(): void;
}

interface PendingJob {
  readonly message: ToImageResizeWorker;
  readonly resolve: (answer: FromImageResizeWorker) => void;
}

const maxResizeWorkers = 2;
const defaultIdleShutdownMs = 15_000;

export class ImageResizeWorkers {
  private readonly idle: ImageWorkerLike[] = [];
  private readonly queue: PendingJob[] = [];
  private started = 0;
  private busy = 0;
  private nextId = 0;
  private idleTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(
    private readonly create: () => ImageWorkerLike = () =>
      new Worker(new URL('imageResizeWorker.js', location.href), {
        type: 'module',
      }),
    private readonly limit = maxResizeWorkers,
    private readonly idleShutdownMs = defaultIdleShutdownMs,
  ) {}

  resize(job: Omit<ToImageResizeWorker, 'id'>): Promise<FromImageResizeWorker> {
    this.clearIdleTimer();
    const id = ++this.nextId;
    const { promise, resolve } = Promise.withResolvers<FromImageResizeWorker>();
    this.queue.push({
      message: { id, ...job },
      resolve,
    });
    this.assign();
    return promise;
  }

  dispose(): void {
    this.clearIdleTimer();
    while (this.idle.length > 0) {
      const worker = this.idle.pop();
      if (worker !== undefined) {
        worker.terminate();
        this.started--;
      }
    }
  }

  private clearIdleTimer(): void {
    if (this.idleTimer !== undefined) {
      clearTimeout(this.idleTimer);
      this.idleTimer = undefined;
    }
  }

  private scheduleIdleShutdown(): void {
    this.clearIdleTimer();
    if (
      this.busy > 0 ||
      this.queue.length > 0 ||
      this.idle.length === 0 ||
      this.idleShutdownMs <= 0
    ) {
      return;
    }
    this.idleTimer = setTimeout(() => {
      this.idleTimer = undefined;
      if (this.busy === 0 && this.queue.length === 0) {
        this.dispose();
      }
    }, this.idleShutdownMs);
  }

  private assign(): void {
    for (;;) {
      const job = this.queue.shift();
      if (job === undefined) {
        this.scheduleIdleShutdown();
        return;
      }
      let worker = this.idle.pop();
      if (worker === undefined) {
        if (this.started >= this.limit) {
          this.queue.unshift(job);
          return;
        }
        try {
          worker = this.create();
          this.started++;
        } catch (error) {
          job.resolve({
            id: job.message.id,
            ok: false,
            error: messageOf(error),
          });
          continue;
        }
      }
      this.run(worker, job);
    }
  }

  private run(worker: ImageWorkerLike, job: PendingJob): void {
    const { id } = job.message;
    this.busy++;
    let settled = false;
    const finish = (answer: FromImageResizeWorker, crashed = false) => {
      if (settled) {
        return;
      }
      settled = true;
      this.busy--;
      worker.removeEventListener('message', answered);
      worker.removeEventListener('error', failed);
      worker.removeEventListener('messageerror', failed);
      if (crashed) {
        worker.terminate();
        this.started--;
      } else {
        this.idle.push(worker);
      }
      job.resolve(answer);
      this.assign();
    };
    const answered = ({ data }: MessageEvent<FromImageResizeWorker>) => {
      if (data.id === id) {
        finish(data);
      }
    };
    const failed = () =>
      finish({ id, ok: false, error: 'Image worker crashed.' }, true);
    worker.addEventListener('message', answered);
    worker.addEventListener('error', failed);
    worker.addEventListener('messageerror', failed);
    try {
      worker.postMessage(job.message);
    } catch (error) {
      finish({ id, ok: false, error: messageOf(error) }, true);
    }
  }
}

export const imageResizeWorkers = new ImageResizeWorkers();
