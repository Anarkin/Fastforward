interface SecondInstanceApp {
  on(
    event: 'second-instance',
    listener: (
      event: unknown,
      argv: readonly string[],
      workingDirectory: string,
      additionalData: unknown,
    ) => void,
  ): unknown;
}

export interface SecondInstanceQueue {
  readonly attach: (handler: (additionalData: unknown) => void) => void;
}

export function listenSecondInstance(
  app: SecondInstanceApp,
): SecondInstanceQueue {
  let active: ((additionalData: unknown) => void) | undefined;
  let flushing = false;
  const queued: unknown[] = [];
  const drain = () => {
    if (flushing || active === undefined) {
      return;
    }
    flushing = true;
    try {
      while (queued.length > 0) {
        const data = queued.shift();
        active(data);
      }
    } finally {
      flushing = false;
    }
  };
  app.on(
    'second-instance',
    (_event, _argv, _workingDirectory, additionalData) => {
      queued.push(additionalData);
      drain();
    },
  );
  return {
    attach: (handler) => {
      active = handler;
      drain();
    },
  };
}
