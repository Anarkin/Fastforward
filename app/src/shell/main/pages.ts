import { strings } from '../../lib/shared/strings';
import { addNotice } from '../shared/notices';
import type { TabInfo, ToWebview, ToWebviewOf } from '../shared/protocol';
import { tools as toolIds } from '../shared/tools';
import type { Notice, Page, Tab, Tools } from './toolContract';
import type { Storage } from './storage';
import { activeTabOf, type TabWindow } from './windows';

export class Pages {
  private readonly pages = new Map<string, Page>();
  private readonly windowsOfPages = new WeakMap<Page, string>();
  private readonly avoidedWindows = new WeakMap<Page, string>();
  private readonly windowsSent = new WeakMap<Page, string>();
  private focusedWindow: string | undefined;
  private focusTold = false;
  private unsentNotices: readonly ToWebviewOf<'notice'>[] = [];

  constructor(
    private readonly storage: Storage,
    private readonly tools: Tools,
  ) {}

  connected(page: Page, window: string): void {
    this.windowsOfPages.set(page, window);
  }

  disconnected(page: Page, window: string): void {
    if (this.pages.get(window) === page && !this.laidOut(window)) {
      this.pages.delete(window);
    }
  }

  laidOut(window: string): boolean {
    return this.storage.layout.some((each) => each.id === window);
  }

  of(window: string): Page | undefined {
    return this.pages.get(window);
  }

  all(): Page[] {
    return [...this.pages.values()].filter((page) => !page.disposed);
  }

  current(page: Page): Page | undefined {
    return page.disposed ? this.live(this.windowsOfPages.get(page)) : page;
  }

  live(window: string | undefined): Page | undefined {
    const page = window === undefined ? undefined : this.pages.get(window);
    return page === undefined || page.disposed ? undefined : page;
  }

  focused(): Page | undefined {
    return this.shown();
  }

  opening(): Page {
    const live = this.focused();
    if (live !== undefined) {
      return live;
    }
    const id =
      (this.focusedWindow !== undefined && this.laidOut(this.focusedWindow)
        ? this.focusedWindow
        : this.storage.layout[0]?.id) ?? '1';
    const detached: Page = { post: () => {}, disposed: true };
    this.windowsOfPages.set(detached, id);
    return detached;
  }

  shown(avoidWindow?: string): Page | undefined {
    const focused =
      this.focusedWindow === avoidWindow
        ? undefined
        : this.live(this.focusedWindow);
    return (
      focused ??
      this.storage.layout
        .filter((window) => window.id !== avoidWindow)
        .map((window) => this.live(window.id))
        .find((page) => page !== undefined)
    );
  }

  detachedFor(window: string): Page {
    const page: Page = { post: () => {}, disposed: true };
    this.avoidedWindows.set(page, window);
    return page;
  }

  focus(window: string): void {
    this.focusedWindow = window;
    this.focusTold = true;
  }

  showing(window: string, page: Page): void {
    this.pages.set(window, page);
    if (!this.focusTold && this.laidOut(window)) {
      this.focusedWindow = window;
    }
  }

  postUnsentNotices(window: string, page: Page): void {
    if (!this.laidOut(window)) {
      return;
    }
    const unsent = this.unsentNotices;
    this.unsentNotices = [];
    for (const notice of unsent) {
      page.post(notice);
    }
  }

  windowOf(page: Page): TabWindow {
    const { layout } = this.storage;
    const id = this.windowsOfPages.get(page) ?? layout[0]?.id ?? '1';
    return layout.find((window) => window.id === id) ?? { id, tabs: [] };
  }

  activeTab(page: Page): Tab | undefined {
    return activeTabOf(this.windowOf(page));
  }

  postToAll(message: ToWebview): void {
    for (const page of this.pages.values()) {
      page.post(message);
    }
  }

  postTabs(page: Page): void {
    page.post({
      type: 'tabs',
      tabs: this.infos(this.windowOf(page).tabs),
      active: this.activeTab(page)?.id,
    });
    this.postWindows();
  }

  postWindows(): void {
    const { layout } = this.storage;
    const names = new Map(
      this.infos(this.storage.savedTabs).map((info) => [
        info.id,
        strings.tabs.label(info.name, info.folder),
      ]),
    );
    for (const [id, page] of this.pages) {
      const windows = layout
        .filter((window) => window.id !== id)
        .map((window) => {
          const shown = activeTabOf(window) ?? window.tabs.at(0);
          return {
            id: window.id,
            name:
              (shown === undefined ? undefined : names.get(shown.id)) ??
              strings.tabs.noTabWindow,
          };
        });
      const sent = JSON.stringify(windows);
      if (!page.disposed && this.windowsSent.get(page) !== sent) {
        this.windowsSent.set(page, sent);
        page.post({ type: 'windows', windows });
      }
    }
  }

  infos(tabs: readonly Tab[]): TabInfo[] {
    const names = new Map(
      toolIds.flatMap((tool) => [
        ...this.tools[tool].names(tabs.filter((tab) => tab.tool === tool)),
      ]),
    );
    return tabs.map(({ id, tool, root, compare, pinned }) => {
      const name = names.get(id);
      return {
        id,
        tool,
        name: name?.name ?? strings.tools[tool],
        ...(name?.folder !== undefined && { folder: name.folder }),
        ...(name?.folderNamed === true && { folderNamed: true as const }),
        ...(name?.sides !== undefined && { sides: name.sides }),
        ...(root !== undefined && { root }),
        ...(compare !== undefined && {
          compared: { old: compare.old, new: compare.new },
        }),
        ...(name?.unsaved === true && { unsaved: true as const }),
        ...(pinned === true && { pinned: true as const }),
      };
    });
  }

  queueNotice(notice: Notice): void {
    this.unsentNotices = addNotice(this.unsentNotices, {
      type: 'notice',
      ...notice,
    });
  }

  notice(page: Page | undefined, notice: Notice): void {
    const avoid =
      page === undefined ? undefined : this.avoidedWindows.get(page);
    const live =
      page !== undefined && !page.disposed
        ? page
        : (this.live(
            page === undefined ? undefined : this.windowsOfPages.get(page),
          ) ?? this.shown(avoid));
    const message = { type: 'notice', ...notice } as const;
    if (live === undefined) {
      this.unsentNotices = addNotice(this.unsentNotices, message);
      return;
    }
    live.post(message);
  }
}
