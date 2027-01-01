import { afterEach, beforeEach } from 'vitest';
import { errorsLoggedSince, lastLoggedByEvery } from './appLogs';
import { assertDisplay } from './display';
import { liveNativeStacks, livePageReports, stepsTaken } from './hangReport';
import { forgetAllowedErrors, unexpectedErrors } from './loggedErrors';

assertDisplay();

let uncheckedSince = Date.now();

const reportBefore = 25_000;

let hangWatch: ReturnType<typeof setTimeout> | undefined;

let hangReported: Promise<string[][]> | undefined;

beforeEach(({ task }) => {
  forgetAllowedErrors();
  stepsTaken();
  hangReported = undefined;
  hangWatch = setTimeout(
    () => {
      hangReported = livePageReports();
    },
    Math.max(0, (task.timeout ?? 60_000) - reportBefore),
  );
});

const timedOut = /timed? ?out|timeout/i;

afterEach(async ({ task }) => {
  clearTimeout(hangWatch);
  const failures = task.result?.errors ?? [];
  if (
    task.result?.state === 'fail' &&
    failures.some(({ message }) => timedOut.test(message))
  ) {
    const pages = await (hangReported ?? livePageReports());
    const native = await liveNativeStacks();
    console.error(
      [
        'The last steps the test told:',
        ...stepsTaken(),
        `The apps open ${reportBefore / 1000} seconds before the test timed out, or as it failed:`,
        ...pages.flat(),
        'Their native stacks once it failed:',
        ...native.flat(),
      ].join('\n'),
    );
  }
  hangReported = undefined;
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
    const pages = /crashed|gone/i.test(unexpected.join('\n'))
      ? (await livePageReports()).flat()
      : [];
    const logs = lastLoggedByEvery(40);
    uncheckedSince = Date.now();
    throw new Error(
      [
        `The app logged these errors while the test ran, which no test allowed:\n${unexpected.join('\n')}`,
        ...(pages.length === 0 ? [] : [pages.join('\n')]),
        ...(logs === '' ? [] : [logs]),
      ].join('\n\n'),
    );
  }
});
