import type { Locator, Page } from 'playwright-core';
import { waitFor } from '../helpers/fixtures';

export const onceDrawn = async (page: Page): Promise<boolean> =>
  (await page.evaluate(
    () =>
      new Promise<boolean | undefined>((resolve) => {
        const withoutFrames = setTimeout(resolve, 250);
        requestAnimationFrame(() => {
          clearTimeout(withoutFrames);
          setTimeout(() => resolve(true));
        });
      }),
  )) === true;

export const onceTwoFramesDrawn = (page: Page): Promise<void> =>
  page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            resolve();
          });
        });
      }),
  );

export async function untilSettled<T>(
  read: () => Promise<T>,
  what: string,
  {
    quiet = 400,
    accepted = () => true,
    timeout,
  }: {
    readonly quiet?: number;
    readonly accepted?: (value: T) => boolean | Promise<boolean>;
    readonly timeout?: number;
  } = {},
): Promise<T> {
  const started = Date.now();
  let last = await read();
  let lastRead = JSON.stringify(last);
  let since = Date.now();
  let readsAlike = 1;
  let changes = 0;
  const lastChanges: { readonly read: string; readonly at: number }[] = [
    { read: lastRead, at: since - started },
  ];
  try {
    await waitFor(
      async () => {
        const now = await read();
        const nowRead = JSON.stringify(now);
        if (nowRead === lastRead) {
          readsAlike += 1;
        } else {
          last = now;
          lastRead = nowRead;
          since = Date.now();
          readsAlike = 1;
          changes += 1;
          lastChanges.push({ read: nowRead, at: since - started });
          lastChanges.splice(0, lastChanges.length - changesTold);
        }
        return (
          Date.now() - since >= quiet &&
          readsAlike >= 3 &&
          (await accepted(now))
        );
      },
      what,
      timeout,
    );
  } catch (error) {
    throw new Error(
      [
        error instanceof Error ? error.message : String(error),
        `What it read changed ${changes} times in ${Date.now() - started} ms, last to ${lastRead} at ${since - started} ms`,
        ...lastChanges
          .toReversed()
          .map(({ read: value, at }) => `  ${value} at ${at} ms`),
      ].join('\n'),
      { cause: error },
    );
  }
  return last;
}

const changesTold = 6;

export interface DrawnRead<T> {
  readonly drew: boolean;
  readonly value: T;
}

export async function untilDrawnSettled<T>(
  read: () => Promise<DrawnRead<T>>,
  what: string,
  {
    quiet,
    accepted = () => true,
    timeout,
  }: {
    readonly quiet?: number;
    readonly accepted?: (value: T) => boolean | Promise<boolean>;
    readonly timeout?: number;
  } = {},
): Promise<T> {
  const { value } = await untilSettled(read, what, {
    ...(quiet !== undefined && { quiet }),
    ...(timeout !== undefined && { timeout }),
    accepted: async (now) => now.drew && (await accepted(now.value)),
  });
  return value;
}

export function waitForCount(
  locator: Locator,
  count: number,
  what: string,
): Promise<void> {
  return waitFor(
    async () => (await locator.count()) === count,
    `${count} ${what}`,
  );
}

export function waitForFocus(locator: Locator, what: string): Promise<void> {
  return waitFor(
    () => locator.evaluate((element) => element === document.activeElement),
    `${what} to be focused`,
  );
}

export async function clickToClose(
  locator: Pick<Locator, 'waitFor' | 'click'> & {
    page(): Pick<Page, 'isClosed'>;
  },
): Promise<void> {
  await locator.waitFor();
  try {
    await locator.click();
  } catch (error) {
    if (
      !locator.page().isClosed() &&
      !(
        error instanceof Error &&
        /has been closed|Target closed/i.test(error.message)
      )
    ) {
      throw error;
    }
  }
}
