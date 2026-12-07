import { strings } from '../lib/shared/strings';
import type { Timer } from '../lib/main/timer';

interface WatchedApp {
  on(event: 'before-quit', listener: () => void): unknown;
  on(event: 'quit', listener: (event: unknown, code: number) => void): unknown;
}

export interface QuitState {
  readonly windows: number;
  readonly pages: readonly string[];
  readonly resources: readonly string[];
}

const every = 2000;

const unrefTimer: Timer = (run, ms) => {
  const timeout = setTimeout(run, ms);
  timeout.unref();
  return () => clearTimeout(timeout);
};

function said(read: () => QuitState, seconds: number): string {
  try {
    const { windows, pages, resources } = read();
    return strings.log.stillQuitting(
      seconds,
      windows,
      pages.join(', '),
      resources.join(', '),
    );
  } catch (error) {
    return strings.log.quitUnreadable(seconds, String(error));
  }
}

function quitSaid(read: () => QuitState, code: number): string {
  try {
    const { windows, resources } = read();
    return strings.log.quit(code, windows, resources.join(', '));
  } catch (error) {
    return strings.log.quitWithoutState(code, String(error));
  }
}

export function watchQuit(
  app: WatchedApp,
  read: () => QuitState,
  say: (line: string) => void,
  timer: Timer = unrefTimer,
): () => void {
  let stop: (() => void) | undefined;
  let ended = false;
  const cancel = () => {
    stop?.();
    stop = undefined;
  };
  const tick = (seconds: number) => {
    stop = timer(() => {
      say(said(read, seconds));
      tick(seconds + every / 1000);
    }, every);
  };
  app.on('before-quit', () => {
    if (stop === undefined && !ended) {
      tick(every / 1000);
    }
  });
  app.on('quit', (_event, code) => {
    ended = true;
    cancel();
    say(quitSaid(read, code));
  });
  return cancel;
}
