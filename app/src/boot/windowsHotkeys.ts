import * as path from 'node:path';
import { Worker } from 'node:worker_threads';
import koffi from 'koffi';
import { appFs } from '../lib/main/appFiles';
import type { GlobalHotkey, GlobalHotkeyHub } from '../lib/main/globalHotkey';
import { windowsHotkeyOf } from '../lib/shared/keymap';
import {
  hotkeyAnswerOf,
  hotkeyCloseAskedAt,
  hotkeyCloseCode,
  hotkeySharedBytes,
  hotkeyThreadIdAt,
  hotkeyWakeCode,
  type HotkeyAsk,
} from './hotkeyProtocol';

interface RunningHotkey {
  readonly worker: Worker;
  readonly shared: SharedArrayBuffer;
  readonly ready: Promise<boolean>;
  readonly exited: Promise<void>;
  readonly waiting: Map<number, (ok: boolean) => void>;
}

export function windowsHotkeyHub(
  folder: string,
  koffiFile: string,
): GlobalHotkeyHub | undefined {
  const file = path.join(folder, 'hotkeyWorker.js');
  if (!appFs.existsSync(file)) {
    return undefined;
  }
  const postThreadMessage = koffi
    .load('user32.dll')
    .func(
      'int PostThreadMessageW(uint32_t threadId, uint32_t message, uintptr_t w, intptr_t l)',
    );

  let running: RunningHotkey | undefined;
  let exiting: Promise<void> | undefined;
  const listeners = new Map<number, () => void>();
  const openSlots = new Map<number, () => void>();
  let generation = 0;
  let nextId = 0;
  let nextSlot = 0;

  const postCode = (shared: SharedArrayBuffer, code: number): void => {
    const threadId = Atomics.load(new Uint32Array(shared), hotkeyThreadIdAt);
    if (threadId !== 0) {
      postThreadMessage(threadId, code, 0, 0);
    }
  };

  const closeWorker = (): void => {
    process.off('exit', closeWorker);
    generation += 1;
    listeners.clear();
    if (running !== undefined) {
      const closing = running;
      const done = closing.exited.finally(() => {
        if (exiting === done) {
          exiting = undefined;
        }
      });
      exiting = done;
      running = undefined;
      Atomics.store(new Int32Array(closing.shared), hotkeyCloseAskedAt, 1);
      postCode(closing.shared, hotkeyCloseCode);
    }
  };

  const start = (): RunningHotkey => {
    const shared = new SharedArrayBuffer(hotkeySharedBytes);
    const worker = new Worker(appFs.readFileSync(file, 'utf8'), {
      eval: true,
      workerData: { koffi: koffiFile, shared },
    });
    worker.unref();
    process.off('exit', closeWorker);
    process.once('exit', closeWorker);
    const waiting = new Map<number, (ok: boolean) => void>();
    const exitDone = Promise.withResolvers<void>();
    const ready = new Promise<boolean>((resolve) => {
      const ended = () => {
        resolve(false);
        if (running?.worker === worker) {
          running = undefined;
          process.off('exit', closeWorker);
        }
        for (const done of waiting.values()) {
          done(false);
        }
        waiting.clear();
      };
      worker.on('message', (raw: unknown) => {
        const answer = hotkeyAnswerOf(raw);
        if (answer === undefined) {
          return;
        }
        if (answer.type === 'ready') {
          resolve(true);
        } else if (answer.type === 'pressed') {
          listeners.get(answer.slot)?.();
        } else {
          waiting.get(answer.id)?.(answer.ok);
          waiting.delete(answer.id);
        }
      });
      worker.on('error', () => ended());
      worker.on('exit', () => {
        ended();
        exitDone.resolve();
      });
    });
    return { worker, shared, ready, exited: exitDone.promise, waiting };
  };

  const sendAsk = async (
    ask: HotkeyAsk,
    stillValid?: () => boolean,
  ): Promise<boolean> => {
    const mine = generation;
    for (let closing = exiting; closing !== undefined; closing = exiting) {
      await closing;
      if (mine !== generation || stillValid?.() === false) {
        return false;
      }
    }
    if (stillValid?.() === false) {
      return false;
    }
    running ??= start();
    const { worker, shared, ready, waiting } = running;
    const answered = new Promise<boolean>((resolve) => {
      waiting.set(ask.id, resolve);
    });
    worker.postMessage(ask);
    if (
      (await ready) &&
      running?.shared === shared &&
      Atomics.load(new Int32Array(shared), hotkeyCloseAskedAt) === 0
    ) {
      postCode(shared, hotkeyWakeCode);
    }
    return answered;
  };

  return {
    slot: (): GlobalHotkey => {
      const slotId = ++nextSlot;
      let closed = false;
      let bindSeq = 0;
      openSlots.set(slotId, () => {
        closed = true;
        bindSeq += 1;
        listeners.delete(slotId);
      });
      return {
        bind: async (shortcut, onPress) => {
          const mine = ++bindSeq;
          if (closed) {
            return false;
          }
          const parsed = windowsHotkeyOf(shortcut);
          if (parsed === undefined) {
            listeners.delete(slotId);
            if (running !== undefined) {
              await sendAsk({ type: 'unbind', id: ++nextId, slot: slotId });
            }
            return false;
          }
          listeners.set(slotId, onPress);
          const ok = await sendAsk(
            {
              type: 'bind',
              id: ++nextId,
              slot: slotId,
              hotkey: parsed,
            },
            () => !closed && mine === bindSeq,
          );
          if (!ok || closed) {
            if (mine === bindSeq) {
              listeners.delete(slotId);
            }
            return false;
          }
          return mine === bindSeq;
        },
        unbind: async () => {
          bindSeq += 1;
          listeners.delete(slotId);
          if (running !== undefined) {
            await sendAsk({ type: 'unbind', id: ++nextId, slot: slotId });
          }
        },
        close: () => {
          if (closed) {
            return;
          }
          closed = true;
          bindSeq += 1;
          listeners.delete(slotId);
          openSlots.delete(slotId);
          if (openSlots.size === 0) {
            closeWorker();
          } else if (running !== undefined) {
            void sendAsk({ type: 'unbind', id: ++nextId, slot: slotId });
          }
        },
      };
    },
    close: () => {
      for (const markClosed of openSlots.values()) {
        markClosed();
      }
      openSlots.clear();
      closeWorker();
    },
  };
}
