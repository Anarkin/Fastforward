import * as path from 'node:path';
import { Worker } from 'node:worker_threads';
import koffi from 'koffi';
import { appFs } from '../../../lib/main/appFiles';
import type { Box } from '../../../lib/shared/geometry';
import type {
  ResizeEvent,
  ResizeResult,
  SizerPlatform,
  WindowTarget,
} from './tool';
import {
  sizerWorkerCloseAt,
  sizerWorkerCloseCode,
  sizerWorkerSharedBytes,
  sizerWorkerThreadIdAt,
  sizerWorkerWakeCode,
  windowsSizerAnswerOf,
  type WindowsSizerAsk,
} from './windowsProtocol';

interface RunningSizerWorker {
  readonly worker: Worker;
  readonly shared: SharedArrayBuffer;
  readonly ready: Promise<boolean>;
  readonly exited: Promise<void>;
  readonly activeWaiting: Map<
    number,
    (target: WindowTarget | undefined) => void
  >;
  readonly focusWaiting: Map<number, (focused: boolean) => void>;
  readonly resizeWaiting: Map<number, (result: ResizeResult) => void>;
}

export interface WindowsSizerPlatform extends SizerPlatform {
  readonly setExcludedHandles: (handles: readonly string[]) => void;
  readonly close: () => void;
}

export function windowsSizerPlatform({
  folder,
  koffiFile,
  physicalToDipBox,
}: {
  readonly folder: string;
  readonly koffiFile: string;
  readonly physicalToDipBox: (box: Box, scaleFactor: number) => Box;
}): WindowsSizerPlatform | undefined {
  const file = path.join(folder, 'resizeWatchWorker.js');
  if (!appFs.existsSync(file)) {
    return undefined;
  }
  const postThreadMessage = koffi
    .load('user32.dll')
    .func(
      'int PostThreadMessageW(uint32_t threadId, uint32_t message, uintptr_t w, intptr_t l)',
    );

  let running: RunningSizerWorker | undefined;
  let exiting: Promise<void> | undefined;
  let generation = 0;
  let nextId = 0;
  let watching = false;
  let excluded: readonly string[] = [];
  let resizeListener: ((event: ResizeEvent) => void) | undefined;

  const postCode = (shared: SharedArrayBuffer, code: number): void => {
    const threadId = Atomics.load(
      new Uint32Array(shared),
      sizerWorkerThreadIdAt,
    );
    if (threadId !== 0) {
      postThreadMessage(threadId, code, 0, 0);
    }
  };

  const closeWorker = (): void => {
    process.off('exit', closeWorker);
    generation += 1;
    resizeListener = undefined;
    watching = false;
    if (running !== undefined) {
      const closing = running;
      const done = closing.exited.finally(() => {
        if (exiting === done) {
          exiting = undefined;
        }
      });
      exiting = done;
      running = undefined;
      Atomics.store(new Int32Array(closing.shared), sizerWorkerCloseAt, 1);
      postCode(closing.shared, sizerWorkerCloseCode);
    }
  };

  const startWorker = (): RunningSizerWorker => {
    const shared = new SharedArrayBuffer(sizerWorkerSharedBytes);
    const worker = new Worker(appFs.readFileSync(file, 'utf8'), {
      eval: true,
      workerData: { koffi: koffiFile, shared },
    });
    worker.unref();
    process.off('exit', closeWorker);
    process.once('exit', closeWorker);
    const activeWaiting = new Map<
      number,
      (target: WindowTarget | undefined) => void
    >();
    const focusWaiting = new Map<number, (focused: boolean) => void>();
    const resizeWaiting = new Map<number, (result: ResizeResult) => void>();
    const exitDone = Promise.withResolvers<void>();
    const ready = new Promise<boolean>((resolve) => {
      const ended = () => {
        resolve(false);
        if (running?.worker === worker) {
          running = undefined;
          process.off('exit', closeWorker);
        }
        for (const done of activeWaiting.values()) {
          done(undefined);
        }
        activeWaiting.clear();
        for (const done of focusWaiting.values()) {
          done(false);
        }
        focusWaiting.clear();
        for (const done of resizeWaiting.values()) {
          done('failed');
        }
        resizeWaiting.clear();
      };
      worker.on('message', (raw: unknown) => {
        const answer = windowsSizerAnswerOf(raw);
        if (answer === undefined) {
          return;
        }
        if (answer.type === 'ready') {
          resolve(true);
        } else if (answer.type === 'active') {
          activeWaiting.get(answer.id)?.(answer.target);
          activeWaiting.delete(answer.id);
        } else if (answer.type === 'focus') {
          focusWaiting.get(answer.id)?.(answer.focused);
          focusWaiting.delete(answer.id);
        } else if (answer.type === 'resize') {
          resizeWaiting.get(answer.id)?.(answer.result);
          resizeWaiting.delete(answer.id);
        } else if (answer.type === 'resizing') {
          resizeListener?.({
            kind: 'resize',
            physical: answer.physical,
            logical: answer.logical,
            scaleFactor: answer.scaleFactor,
            anchorBox: physicalToDipBox(
              answer.boundsPhysical,
              answer.scaleFactor,
            ),
            workArea: physicalToDipBox(
              answer.workAreaPhysical,
              answer.scaleFactor,
            ),
          });
        } else if (answer.type === 'resizeEnd') {
          resizeListener?.({ kind: 'end' });
        }
      });
      worker.on('error', () => ended());
      worker.on('exit', () => {
        ended();
        exitDone.resolve();
      });
    });
    return {
      worker,
      shared,
      ready,
      exited: exitDone.promise,
      activeWaiting,
      focusWaiting,
      resizeWaiting,
    };
  };

  const ensureWorker = async (): Promise<RunningSizerWorker | undefined> => {
    const mine = generation;
    for (let closing = exiting; closing !== undefined; closing = exiting) {
      await closing;
      if (mine !== generation) {
        return undefined;
      }
    }
    if (running === undefined) {
      running = startWorker();
      if (excluded.length > 0) {
        running.worker.postMessage({
          type: 'exclude',
          handles: excluded,
        } satisfies WindowsSizerAsk);
      }
      if (watching) {
        running.worker.postMessage({
          type: 'watch',
          enabled: true,
        } satisfies WindowsSizerAsk);
      }
    }
    return running;
  };

  const syncWatch = async (): Promise<void> => {
    if (!watching && running === undefined) {
      return;
    }
    const current = await ensureWorker();
    if (current === undefined) {
      return;
    }
    current.worker.postMessage({
      type: 'watch',
      enabled: watching,
    } satisfies WindowsSizerAsk);
    if (
      (await current.ready) &&
      running === current &&
      Atomics.load(new Int32Array(current.shared), sizerWorkerCloseAt) === 0
    ) {
      postCode(current.shared, sizerWorkerWakeCode);
    }
  };

  const syncExcluded = async (): Promise<void> => {
    if (running === undefined) {
      return;
    }
    const current = await ensureWorker();
    if (current === undefined) {
      return;
    }
    current.worker.postMessage({
      type: 'exclude',
      handles: excluded,
    } satisfies WindowsSizerAsk);
    if (
      (await current.ready) &&
      running === current &&
      Atomics.load(new Int32Array(current.shared), sizerWorkerCloseAt) === 0
    ) {
      postCode(current.shared, sizerWorkerWakeCode);
    }
  };

  return {
    activeWindow: async () => {
      const current = await ensureWorker();
      if (current === undefined) {
        return undefined;
      }
      const id = ++nextId;
      const result = new Promise<WindowTarget | undefined>((resolve) => {
        current.activeWaiting.set(id, resolve);
      });
      current.worker.postMessage({
        type: 'active',
        id,
      } satisfies WindowsSizerAsk);
      if (
        (await current.ready) &&
        running === current &&
        Atomics.load(new Int32Array(current.shared), sizerWorkerCloseAt) === 0
      ) {
        postCode(current.shared, sizerWorkerWakeCode);
      }
      return result;
    },
    focusWindow: async (handleId) => {
      const current = await ensureWorker();
      if (current === undefined) {
        return false;
      }
      const id = ++nextId;
      const result = new Promise<boolean>((resolve) => {
        current.focusWaiting.set(id, resolve);
      });
      current.worker.postMessage({
        type: 'focus',
        id,
        handleId,
      } satisfies WindowsSizerAsk);
      if (
        (await current.ready) &&
        running === current &&
        Atomics.load(new Int32Array(current.shared), sizerWorkerCloseAt) === 0
      ) {
        postCode(current.shared, sizerWorkerWakeCode);
      }
      return result;
    },
    resizeWindow: async (handleId, target) => {
      const current = await ensureWorker();
      if (current === undefined) {
        return 'failed';
      }
      const id = ++nextId;
      const result = new Promise<ResizeResult>((resolve) => {
        current.resizeWaiting.set(id, resolve);
      });
      current.worker.postMessage({
        type: 'resize',
        id,
        handleId,
        physical: target.physical,
      } satisfies WindowsSizerAsk);
      if (
        (await current.ready) &&
        running === current &&
        Atomics.load(new Int32Array(current.shared), sizerWorkerCloseAt) === 0
      ) {
        postCode(current.shared, sizerWorkerWakeCode);
      }
      return result;
    },
    startResizeWatch: (onEvent) => {
      resizeListener = onEvent;
      watching = true;
      void syncWatch();
      return () => {
        if (resizeListener === onEvent) {
          resizeListener = undefined;
        }
        watching = false;
        void syncWatch();
      };
    },
    setExcludedHandles: (handles) => {
      excluded = [...handles];
      void syncExcluded();
    },
    close: closeWorker,
  };
}
