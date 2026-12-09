import type { Page } from '../../../shell/main/toolContract';
import type { BlockCache } from '../../../lib/main/fileBlocks';

interface Viewing {
  readonly tab: string;
  readonly file: string;
  size: number;
  binary: boolean;
  readonly blocks: BlockCache;
  readonly stop: () => void;
  readonly refresh: () => void;
}

export interface Showing {
  readonly tab: string;
  viewing?: Viewing | undefined;
  viewingsAsked: number;
  finding?: AbortController | undefined;
  findingRequest?: number | undefined;
}

export class ViewerPages {
  readonly shown = new Map<Page, Showing>();

  pageShowing(tab: string): Page | undefined {
    for (const [page, showing] of this.shown) {
      if (showing.tab === tab) {
        return page;
      }
    }
    return undefined;
  }

  stopShowing(page: Page): void {
    const showing = this.shown.get(page);
    if (showing === undefined) {
      return;
    }
    this.shown.delete(page);
    showing.viewing?.stop();
    showing.viewing = undefined;
    showing.finding?.abort();
    showing.finding = undefined;
  }
}
