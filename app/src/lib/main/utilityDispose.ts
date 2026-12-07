export interface DisposableUtility {
  postMessage(message: unknown): void;
  kill(): boolean;
  once(event: 'exit', listener: (code: number) => void): unknown;
}

const disposeGrace = 1000;
const killGrace = 500;

export function utilityLifecycle(
  child: DisposableUtility,
  stopMessage: unknown,
  onUnexpectedExit: (code: number) => void,
  graceMs = disposeGrace,
): {
  readonly ended: Promise<void>;
  readonly dispose: () => void;
  readonly isDisposed: () => boolean;
} {
  let disposed = false;
  let exited = false;
  let timer: NodeJS.Timeout | undefined;
  let killTimer: NodeJS.Timeout | undefined;
  let finishEnded: (() => void) | undefined;
  const finish = () => {
    clearTimeout(timer);
    clearTimeout(killTimer);
    finishEnded?.();
    finishEnded = undefined;
  };
  const ended = new Promise<void>((resolve) => {
    finishEnded = resolve;
    child.once('exit', (code) => {
      exited = true;
      if (!disposed) {
        onUnexpectedExit(code);
      }
      finish();
    });
  });
  const forceKill = () => {
    clearTimeout(timer);
    if (exited) {
      finish();
      return;
    }
    const signaled = child.kill();
    if (!signaled || exited) {
      finish();
      return;
    }
    killTimer = setTimeout(finish, Math.min(graceMs, killGrace));
    killTimer.unref();
  };
  return {
    ended,
    isDisposed: () => disposed,
    dispose: () => {
      if (disposed) {
        return;
      }
      disposed = true;
      if (exited) {
        finish();
        return;
      }
      timer = setTimeout(forceKill, graceMs);
      timer.unref();
      try {
        child.postMessage(stopMessage);
      } catch {
        forceKill();
      }
    },
  };
}
