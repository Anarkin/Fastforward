export const errorText = (error: unknown): string =>
  error instanceof Error ? (error.stack ?? error.message) : String(error);

const resizeObserverNotice = /^ResizeObserver loop /;

export const uncaughtText = (
  error: unknown,
  message: string,
): string | undefined =>
  error === null && resizeObserverNotice.test(message)
    ? undefined
    : errorText(error ?? message);
