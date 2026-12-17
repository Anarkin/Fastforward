import { strings } from '../lib/shared/strings';

interface QuittingApp {
  on(
    event: 'will-quit',
    listener: (event: { preventDefault(): void }) => void,
  ): unknown;
  quit(): void;
  releaseSingleInstanceLock(): void;
  relaunch(options: {
    readonly args: string[];
    readonly execPath?: string;
  }): void;
}

export interface Quitting {
  readonly startedAgainAfter: (
    folders: readonly string[],
    argsOf: (folders: readonly string[]) => string[],
  ) => boolean;
}

export async function exitOnFailure(
  app: { exit(code: number): void },
  started: Promise<void>,
  say: (error: unknown) => void,
): Promise<void> {
  try {
    await started;
  } catch (error) {
    try {
      say(error);
    } finally {
      app.exit(1);
    }
  }
}

type Steps = Readonly<Record<string, () => Promise<unknown>>>;

export interface QuitFlush {
  readonly waited?: Steps;
  readonly ending: () => void;
  readonly saved: Steps;
  readonly stopped: Steps;
  readonly execPath?: () => string | undefined;
}

const slowFlush = 1000;

export function flushBeforeQuit(
  app: QuittingApp,
  { waited = {}, ending, saved, stopped, execPath }: QuitFlush,
  told: (line: string) => void = () => undefined,
  now: () => number = () => performance.now(),
  onError: (error: unknown) => void = () => undefined,
): Quitting {
  const took: { name: string; milliseconds: number }[] = [];
  const timed = (steps: Steps) =>
    Promise.allSettled(
      Object.entries(steps).map(([name, step]) => {
        const time = { name, milliseconds: 0 };
        took.push(time);
        const from = now();
        return Promise.resolve()
          .then(step)
          .catch((error: unknown) => {
            onError(error);
          })
          .finally(() => {
            time.milliseconds = Math.round(now() - from);
          });
      }),
    );
  let flushed = false;
  let started = false;
  let relaunched = false;
  let relaunchArgs: ((folders: readonly string[]) => string[]) | undefined;
  const relaunchFolders: string[] = [];
  const launchOnce = (
    folders: readonly string[],
    argsOf: (merged: readonly string[]) => string[],
  ) => {
    if (relaunched) {
      return;
    }
    relaunched = true;
    try {
      const exec = execPath?.();
      app.relaunch({
        args: argsOf(folders),
        ...(exec !== undefined && { execPath: exec }),
      });
    } catch (error) {
      onError(error);
    }
  };
  app.on('will-quit', (event) => {
    if (flushed) {
      return;
    }
    event.preventDefault();
    if (started) {
      return;
    }
    started = true;
    const from = now();
    void timed(waited)
      .then(() => {
        try {
          ending();
        } catch (error) {
          onError(error);
        }
        return Promise.allSettled([
          timed(saved).finally(() => app.releaseSingleInstanceLock()),
          timed(stopped),
        ]);
      })
      .finally(() => {
        const milliseconds = Math.round(now() - from);
        if (milliseconds >= slowFlush) {
          told(strings.log.slowQuitFlush(milliseconds, took));
        }
        if (relaunchArgs !== undefined) {
          launchOnce(relaunchFolders, relaunchArgs);
        }
        flushed = true;
        app.quit();
      });
  });
  return {
    startedAgainAfter: (folders, argsOf) => {
      if (!started) {
        return false;
      }
      if (relaunched) {
        return true;
      }
      relaunchArgs = argsOf;
      for (const folder of folders) {
        if (!relaunchFolders.includes(folder)) {
          relaunchFolders.push(folder);
        }
      }
      if (flushed) {
        launchOnce(relaunchFolders, argsOf);
      }
      return true;
    },
  };
}
