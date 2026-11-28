let allowed: RegExp | undefined;

export function allowErrorsLogged(pattern: RegExp): void {
  allowed = pattern;
}

export function forgetAllowedErrors(): void {
  allowed = undefined;
}

export function unexpectedErrors(errors: readonly string[]): string[] {
  return errors.filter(
    (error) => allowed === undefined || !allowed.test(error),
  );
}
