import { confirmsClose, tools as toolIds, type ToolId } from '../shared/tools';
import type { Pages } from './pages';
import type { Page, Tab, Tool, Tools } from './toolContract';
import type { Storage } from './storage';
import { windowOf } from './windows';

export function quitNoteOf(
  tools: Readonly<Record<ToolId, Pick<Tool, 'quitNote'>>>,
): string | undefined {
  const notes = toolIds.flatMap((tool) => tools[tool].quitNote?.() ?? []);
  return notes.length === 0 ? undefined : notes.join(' ');
}

export class Closing {
  constructor(
    private readonly storage: Storage,
    private readonly tools: Tools,
    private readonly pages: Pages,
  ) {}

  asksBeforeQuit(): boolean {
    return (
      this.pages.shown() !== undefined &&
      (this.storage.savedTabs.some((tab) => confirmsClose[tab.tool]) ||
        this.unsavedOf(this.storage.savedTabs).length > 0 ||
        quitNoteOf(this.tools) !== undefined)
    );
  }

  askToQuit(): string | undefined {
    const page = this.pages.shown();
    if (page === undefined) {
      return undefined;
    }
    const note = quitNoteOf(this.tools);
    const unsaved = this.namesOf(this.unsavedOf(this.storage.savedTabs));
    page.post({
      type: 'confirmQuit',
      ...(note !== undefined && { note }),
      ...(unsaved.length > 0 && { unsaved }),
    });
    return this.pages.windowOf(page).id;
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
    const unsaved = this.unsavedInWindow(window);
    page?.post({
      type: 'confirmCloseWindow',
      ...(unsaved.length > 0 && { unsaved }),
    });
    return page !== undefined;
  }

  async savedAll(
    page: Page,
    tabs: readonly Tab[],
    useHolder = true,
  ): Promise<boolean> {
    for (const tab of this.unsavedOf(tabs)) {
      const holder = windowOf(this.storage.layout, tab.id);
      if (holder === undefined) {
        continue;
      }
      const shownIn =
        (useHolder ? this.pages.live(holder.id) : undefined) ?? page;
      if ((await this.tools[tab.tool].unsaved?.save(shownIn, tab)) !== true) {
        return false;
      }
    }
    return true;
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
