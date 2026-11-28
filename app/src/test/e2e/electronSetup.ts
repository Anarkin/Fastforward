import { afterEach, beforeEach } from 'vitest';
import { errorsLoggedSince } from './appLogs';
import { assertDisplay } from './display';

assertDisplay();

let started = Date.now();

beforeEach(() => {
  started = Date.now();
});

afterEach(({ task }) => {
  const errors = errorsLoggedSince(started - 1000);
  if (errors.length === 0) {
    return;
  }
  if (task.result?.state === 'fail') {
    console.error(
      `The app logged these errors while the test ran:\n${errors.join('\n')}`,
    );
  } else {
    console.warn(
      `[errors logged] ${task.file.name} > ${task.name}\n${errors.join('\n')}`,
    );
  }
});
