import type { Page } from 'playwright-core';
import { lastLoggedByEvery } from './appLogs';

const filesStood = async (page: Page): Promise<string> => {
  const stood = await page
    .evaluate(() => {
      const shown = [
        ...document.querySelectorAll(
          '.column-title, .row.empty, .error-message, .commit-rows .graph-layer, .files-layer',
        ),
      ].filter(
        (element): element is HTMLElement =>
          element instanceof HTMLElement && element.checkVisibility(),
      );
      const said = (selector: string) =>
        shown
          .filter((element) => element.matches(selector))
          .map((element) => element.innerText);
      return JSON.stringify({
        loadedAgo: Math.round(performance.now()),
        windowFocused: document.hasFocus(),
        focused: document.activeElement?.className,
        titles: said('.column-title'),
        said: said('.row.empty, .error-message'),
        commits: shown
          .flatMap((layer) => [...(layer.seenCommits?.() ?? [])])
          .map(
            (row) =>
              `${row.subject ?? row.kind}${row.selected ? '*' : ''}${row.hovered ? '^' : ''}@${Math.round(row.top)}+${Math.round(row.height)}`,
          ),
        filesLayers: document.querySelectorAll('.files-layer').length,
        files: shown
          .flatMap((layer) => [...(layer.seenFiles?.() ?? [])])
          .map(
            (row) =>
              `${row.name}${row.selected ? '*' : ''}@${Math.round(row.top)}`,
          ),
      });
    })
    .catch((error: unknown) => `nothing, as ${String(error)}`);
  return `the page showed ${stood}\n${lastLoggedByEvery()}`;
};

export async function explained(waited: Promise<void>, page: Page) {
  try {
    await waited;
  } catch (error) {
    throw new Error(
      `${error instanceof Error ? error.message : String(error)}, ${await filesStood(page)}`,
      { cause: error },
    );
  }
}
