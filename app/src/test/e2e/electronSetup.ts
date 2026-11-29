import { afterEach, beforeEach } from 'vitest';
import { errorsLoggedSince } from './appLogs';
import { assertDisplay } from './display';
import { forgetAllowedErrors, unexpectedErrors } from './loggedErrors';

assertDisplay();

let uncheckedSince = Date.now();

beforeEach(() => {
  forgetAllowedErrors();
});

afterEach(({ task }) => {
  const errors = errorsLoggedSince(uncheckedSince);
  uncheckedSince = Date.now();
  if (errors.length === 0) {
    return;
  }
  if (task.result?.state === 'fail') {
    console.error(
      `The app logged these errors while the test ran:\n${errors.join('\n')}`,
    );
    return;
  }
  const unexpected = unexpectedErrors(errors);
  if (unexpected.length > 0) {
    throw new Error(
      `The app logged these errors while the test ran, which no test allowed:\n${unexpected.join('\n')}`,
    );
  }
});
