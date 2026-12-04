interface ErrorConsole {
  error: (...args: unknown[]) => void;
}

const said = (value: unknown): string =>
  value instanceof Error
    ? (value.stack?.split('\n')[0] ?? String(value))
    : String(value);

export function watchConsoleErrors(host: ErrorConsole): {
  readonly taken: () => string[];
  readonly stop: () => void;
} {
  const original = host.error;
  let errors: string[] = [];
  host.error = (...args: unknown[]) => {
    errors.push(args.map(said).join(' '));
    original.apply(host, args);
  };
  return {
    taken: () => {
      const taken = errors;
      errors = [];
      return taken;
    },
    stop: () => {
      host.error = original;
    },
  };
}
