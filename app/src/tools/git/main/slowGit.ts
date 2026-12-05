export const slowGitWait = 5000;

let tell: (line: string) => void = () => undefined;

export function tellSlowGitTo(told: (line: string) => void): void {
  tell = told;
}

export function timedGit<T>(
  waited: Promise<T>,
  said: (milliseconds: number, ended: boolean) => string,
): Promise<T> {
  const from = performance.now();
  let slow = false;
  const timer = setTimeout(() => {
    slow = true;
    tell(said(slowGitWait, false));
  }, slowGitWait);
  timer.unref?.();
  const ended = () => {
    clearTimeout(timer);
    if (slow) {
      tell(said(Math.round(performance.now() - from), true));
    }
  };
  waited.then(ended, ended);
  return waited;
}

export function commandOf(args: readonly string[]): string {
  for (let at = 0; at < args.length; at++) {
    const arg = args[at] ?? '';
    if (arg === '-c' || arg === '-C') {
      at++;
    } else if (!arg.startsWith('-')) {
      return arg;
    }
  }
  return 'git';
}
