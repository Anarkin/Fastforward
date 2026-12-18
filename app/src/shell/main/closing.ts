import {
  backgroundTools as backgroundToolIds,
  confirmsClose,
  tools as toolIds,
  type ToolId,
} from '../shared/tools';
import type { ShellHost } from './host';
import type { Pages } from './pages';
import type { BackgroundTools, Page, Tab, Tool, Tools } from './toolContract';
import type { Storage } from './storage';
import { windowOf } from './windows';

const mostSaves = 5;

export function quitNoteOf(
  tools: Readonly<Record<ToolId, Pick<Tool, 'quitNote'>>>,
  background?: BackgroundTools,
): string | undefined {
  const notes = [
    ...toolIds.flatMap((tool) => tools[tool].quitNote?.() ?? []),
    ...backgroundToolIds.flatMap(
      (tool) => background?.[tool].quitNote?.() ?? [],
    ),
  ];
  return notes.length === 0 ? undefined : notes.join(' ');
}

export class Closing {
  private askedQuit: Page | undefined;
  private readonly askedClose = new Set<Page>();

  constructor(
    private readonly storage: Storage,
    private readonly tools: Tools,
    private readonly pages: Pages,
    private readonly background?: BackgroundTools,
  ) {}

  asksBeforeQuit(): boolean {
    return (
      this.pages.shown() !== undefined &&
      (this.storage.savedTabs.some((tab) => confirmsClose[tab.tool]) ||
        this.unsavedOf(this.storage.savedTabs).length > 0 ||
        quitNoteOf(this.tools, this.background) !== undefined)
    );
  }

  askToQuit(): string | undefined {
    const page = this.pages.shown();
    if (page === undefined) {
      return undefined;
    }
    this.askedQuit = page;
    const note = quitNoteOf(this.tools, this.background);
    const unsaved = this.namesOf(this.unsavedOf(this.storage.savedTabs));
    page.post({
      type: 'confirmQuit',
      ...(note !== undefined && { note }),
      ...(unsaved.length > 0 && { unsaved }),
    });
    return this.pages.windowOf(page).id;
  }

  takeQuit(page: Page): boolean {
    if (this.askedQuit !== page) {
      return false;
    }
    this.askedQuit = undefined;
    return true;
  }

  cancelQuit(page: Page): boolean {
    if (this.askedQuit !== page) {
      return false;
    }
    this.askedQuit = undefined;
    return true;
  }

  asksBeforeClosing(window: string): boolean {
    const tabs = this.tabsOfWindow(window);
    return (
      tabs.some((tab) => confirmsClose[tab.tool]) ||
      this.unsavedOf(tabs).length > 0
    );
  }

  unsavedInWindow(window: string): readonly string[] {
    return this.namesOf(this.unsavedOf(this.tabsOfWindow(window)));
  }

  askToCloseWindow(window: string): boolean {
    const page = this.pages.live(window);
    if (page === undefined) {
      return false;
    }
    this.askedClose.add(page);
    const unsaved = this.unsavedInWindow(window);
    page.post({
      type: 'confirmCloseWindow',
      ...(unsaved.length > 0 && { unsaved }),
    });
    return true;
  }

  takeCloseWindow(page: Page): boolean {
    return this.askedClose.delete(page);
  }

  cancelCloseWindow(page: Page): void {
    this.askedClose.delete(page);
  }

  gone(page: Page): void {
    if (this.askedQuit === page) {
      this.askedQuit = undefined;
    }
    this.askedClose.delete(page);
  }

  async confirmQuit(
    page: Page,
    save: boolean,
    discard: boolean,
    host: Pick<ShellHost, 'quit' | 'cancelQuit'>,
    quitWaits: () => Promise<void>,
  ): Promise<void> {
    if (!this.takeQuit(page)) {
      return;
    }
    if (save && !(await this.savedAll(page, this.storage.savedTabs))) {
      host.cancelQuit?.();
      return;
    }
    if (page.disposed) {
      host.cancelQuit?.();
      return;
    }
    if (discard) {
      for (const tool of Object.values(this.tools)) {
        tool.unsaved?.discardAll();
      }
    }
    await quitWaits();
    host.quit();
  }

  async confirmCloseWindow(
    page: Page,
    save: boolean,
    host: Pick<ShellHost, 'closeWindow'>,
    quitWaits: (ends: boolean) => Promise<void>,
  ): Promise<void> {
    if (!this.takeCloseWindow(page)) {
      return;
    }
    const window = this.pages.windowOf(page);
    if (save && !(await this.savedAll(page, window.tabs))) {
      return;
    }
    if (page.disposed) {
      return;
    }
    await quitWaits(this.storage.layout.length === 1);
    host.closeWindow(window.id);
  }

  async savedAll(
    page: Page,
    tabs: readonly Tab[],
    useHolder = true,
  ): Promise<boolean> {
    for (let round = 0; round < mostSaves; round++) {
      const unsaved = this.unsavedOf(tabs).flatMap((tab) => {
        const holder = windowOf(this.storage.layout, tab.id);
        return holder === undefined ? [] : [{ tab, holder }];
      });
      if (unsaved.length === 0) {
        return true;
      }
      for (const { tab, holder } of unsaved) {
        const shownIn =
          (useHolder ? this.pages.live(holder.id) : undefined) ?? page;
        if ((await this.tools[tab.tool].unsaved?.save(shownIn, tab)) !== true) {
          return false;
        }
      }
    }
    return this.unsavedOf(tabs).length === 0;
  }

  private unsavedOf(tabs: readonly Tab[]): Tab[] {
    return tabs.filter(
      (tab) => this.tools[tab.tool].unsaved?.has(tab) === true,
    );
  }

  private namesOf(tabs: readonly Tab[]): string[] {
    return this.pages.infos(tabs).map((info) => info.root ?? info.name);
  }

  private tabsOfWindow(window: string): readonly Tab[] {
    return this.storage.layout.find((each) => each.id === window)?.tabs ?? [];
  }
}
