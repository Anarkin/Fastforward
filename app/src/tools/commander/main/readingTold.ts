import { postTool, type Page } from '../../../shell/main/toolContract';
import { readingShownAfter } from '../../../lib/shared/readingDelay';
import type { Side } from '../shared/sides';

export function tellReading(
  page: Page,
  tab: string,
  side: Side,
  stops?: Set<() => void>,
): () => void {
  let told = false;
  const telling = setTimeout(() => {
    if (page.disposed) {
      return;
    }
    told = true;
    postTool.commander(page, { type: 'reading', tab, side, reading: true });
  }, readingShownAfter);
  const stop = () => {
    stops?.delete(stop);
    clearTimeout(telling);
    if (told) {
      told = false;
      if (!page.disposed) {
        postTool.commander(page, {
          type: 'reading',
          tab,
          side,
          reading: false,
        });
      }
    }
  };
  stops?.add(stop);
  return stop;
}

export async function toldReading<T>(
  page: Page,
  tab: string,
  side: Side,
  read: () => Promise<T>,
  stops?: Set<() => void>,
): Promise<T> {
  const done = tellReading(page, tab, side, stops);
  try {
    return await read();
  } finally {
    done();
  }
}
