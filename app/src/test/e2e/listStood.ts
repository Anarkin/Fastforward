import type { Locator, Page } from 'playwright-core';

export const keysWatched = (page: Page): Promise<void> =>
  page.evaluate(() => {
    const keys: string[] = [];
    Reflect.set(window, 'keysSeenByTest', keys);
    document.addEventListener(
      'keydown',
      (event) => {
        const target = event.target;
        keys.push(
          target instanceof HTMLElement
            ? target.className
            : (target?.constructor.name ?? 'nothing'),
        );
      },
      true,
    );
  });

export const listStood = (list: Locator): Promise<string> =>
  list.evaluate((element) => {
    const seen: unknown = Reflect.get(window, 'keysSeenByTest');
    const keys = Array.isArray(seen) ? seen.map(String) : [];
    return JSON.stringify({
      scrollTop: element.scrollTop,
      clientHeight: element.clientHeight,
      scrollHeight: element.scrollHeight,
      focused: document.activeElement?.className,
      windowFocused: document.hasFocus(),
      animations: document.getAnimations().length,
      keys: [...new Set(keys)].map(
        (target) =>
          `${keys.filter((each) => each === target).length} to ${target}`,
      ),
      drawn: (
        element.querySelector<HTMLElement>('.files-layer')?.seenFiles?.() ?? []
      )
        .map(
          (row) =>
            `${row.name}${row.selected ? '*' : ''}${row.pinned ? '^' : ''}@${Math.round(row.top)}`,
        )
        .join(' '),
    });
  });
