import {
  editorToHostDecoder,
  viewVersion,
  type EditorToHost,
} from '../shared/protocol';
import * as path from 'node:path';
import type { SaveFolderAccess } from '../../../lib/main/saveFolder';
import { openFreshFile } from '../../../shell/main/freshFiles';
import { strings } from '../../../lib/shared/strings';
import type { Sentence } from '../../../lib/shared/sentences';
import {
  postTool,
  unattachedShell,
  type Page,
  type ShellAccess,
  type Tab,
  type TabName,
  type Tool,
  type ToolUnsaved,
} from '../../../shell/main/toolContract';
import { Editing } from './editing';
import type { ViewedStart } from './editingAccess';
import { editingFiles, type EditingFilesAccess } from './editingFiles';

export interface EditorAccess extends EditingFilesAccess, SaveFolderAccess {
  readonly closesBrackets: () => boolean;
  readonly viewedCopy: (file: string) => boolean;
  readonly closed?: (file: string) => void;
  readonly viewEdited: (
    page: Page,
    file: string,
    start: ViewedStart,
  ) => Promise<void>;
  readonly compareHistory: (page: Page, file: string) => Promise<void>;
  readonly openHttp?: (
    page: Page,
    file: string,
    text: string,
    at: number,
  ) => Promise<void>;
}

export class EditorTool implements Tool {
  readonly viewVersion = viewVersion;
  private shell: ShellAccess = unattachedShell;
  private readonly shown = new Map<Page, string>();
  private readonly editing: Editing;

  constructor(private readonly access: EditorAccess) {
    this.editing = new Editing(editingFiles(access), {
      post: (page, message) => postTool.editor(page, message),
      notice: (page, notice) => this.shell.notice(page, notice),
      namesChanged: (page) => this.shell.postTabs(page),
      pagesShowing: (tab) =>
        [...this.shown].flatMap(([page, shown]) =>
          shown === tab ? [page] : [],
        ),
      shows: (page, tab) => this.shown.get(page) === tab,
      holds: (page, tab) => this.shell.holds(page, tab),
      pagesHolding: (tab) =>
        this.shell.pages().filter((page) => this.shell.holds(page, tab)),
      releasing: (page, tab) => this.shell.releasing?.(page, tab) === true,
      openEdit: (page, file) => this.shell.openEdit(page, file),
    });
  }

  attach(shell: ShellAccess): void {
    this.shell = shell;
  }

  ready(page: Page): void {
    this.postSettings(page);
  }

  async show(page: Page, tab: Tab): Promise<void> {
    for (const [other, shown] of this.shown) {
      if (shown === tab.id && other !== page) {
        this.shown.delete(other);
        postTool.editor(other, { type: 'hide' });
      }
    }
    if (tab.root === undefined) {
      return;
    }
    this.shown.set(page, tab.id);
    postTool.editor(page, { type: 'show', tab: tab.id, file: tab.root });
    await this.editing.show(page, tab.id, tab.root);
  }

  shows(page: Page, tab: Tab): boolean {
    return this.shown.get(page) === tab.id;
  }

  hide(page: Page): void {
    if (this.shown.delete(page)) {
      postTool.editor(page, { type: 'hide' });
    }
  }

  preload(): Promise<void> {
    return Promise.resolve();
  }

  closed(page: Page, tab: Tab): void {
    postTool.editor(page, { type: 'closed', tab: tab.id });
    for (const [shownIn, shown] of this.shown) {
      if (shown === tab.id) {
        this.shown.delete(shownIn);
      }
    }
    this.editing.closed(tab.id);
    if (tab.root !== undefined) {
      this.access.closed?.(tab.root);
    }
  }

  receive(page: Page, raw: unknown): Promise<void> {
    const message = editorToHostDecoder.decode(raw);
    if (message === undefined) {
      return Promise.resolve();
    }
    switch (message.type) {
      case 'viewEdited':
        return this.viewEdited(page, message);
      case 'compareVersions':
        return this.compareVersions(page, message.tab);
      case 'openHttp':
        return this.openHttp(page, message);
      default:
        return this.editing.receive(page, message);
    }
  }

  private compareVersions(page: Page, id: string): Promise<void> {
    const tab = this.shell.tabs().find((each) => each.id === id);
    return tab?.root === undefined || !this.shell.holds(page, id)
      ? Promise.resolve()
      : this.access.compareHistory(page, tab.root);
  }

  private async viewEdited(
    page: Page,
    { tab, at }: Extract<EditorToHost, { readonly type: 'viewEdited' }>,
  ): Promise<void> {
    if (!this.shell.holds(page, tab) || !Number.isSafeInteger(at) || at < 0) {
      return;
    }
    const file = this.shell.tabs().find((each) => each.id === tab)?.root;
    const viewing = this.editing.viewedStart(tab, at);
    if (viewing === undefined || file === undefined) {
      return;
    }
    if ('refusal' in viewing) {
      this.shell.notice(page, { level: 'error', message: viewing.refusal });
      return;
    }
    await this.access.viewEdited(page, file, viewing.start);
  }

  private async openHttp(
    page: Page,
    { tab, at }: Extract<EditorToHost, { readonly type: 'openHttp' }>,
  ): Promise<void> {
    if (!this.shell.holds(page, tab) || !Number.isSafeInteger(at) || at < 0) {
      return;
    }
    const content = this.editing.editedContent(tab);
    if (content === undefined) {
      return;
    }
    await this.access.openHttp?.(page, content.file, content.text, at);
  }

  refreshShown(page: Page): Promise<void> {
    const tab = this.shown.get(page);
    return tab === undefined ? Promise.resolve() : this.editing.refresh(tab);
  }

  names(tabs: readonly Tab[]): ReadonlyMap<string, TabName> {
    return new Map(
      tabs.flatMap((tab): [string, TabName][] =>
        tab.root === undefined
          ? []
          : [
              [
                tab.id,
                {
                  name: path.basename(tab.root),
                  ...(this.editing.unsaved(tab.id, tab.root) && {
                    unsaved: true,
                  }),
                },
              ],
            ],
      ),
    );
  }

  pathOf(tab: Tab): string | undefined {
    return tab.root;
  }

  visited(): void {}

  open(): Promise<void> {
    return Promise.resolve();
  }

  newTab(page: Page): Promise<void> {
    return openFreshFile(this.shell, page, this.access, 'editor', 'txt');
  }

  reloadSettings(): void {
    void this.shell.track(
      this.editing.settingsChanged().catch(() => undefined),
    );
    for (const page of this.shell.pages()) {
      this.postSettings(page);
    }
  }

  readonly unsaved: ToolUnsaved = {
    has: (tab) => this.editing.unsaved(tab.id, tab.root),
    save: (page, tab) => this.editing.save(page, tab.id, {}, tab.root),
    discardAll: () =>
      this.editing.discardUnsaved(
        this.shell
          .tabs()
          .filter((tab) => tab.tool === 'editor')
          .map((tab) => tab.id),
      ),
    discard: (tab) => this.editing.closed(tab.id),
  };

  quit(): void {
    this.shown.clear();
    this.editing.quit();
  }

  refusal(file: string, named = file): Promise<Sentence | undefined> {
    return this.editing.refusal(file, named);
  }

  async editViewed(page: Page, file: string, at: ViewedStart): Promise<void> {
    const refusal = this.access.viewedCopy(file)
      ? strings.editor.viewedCopy(path.basename(file))
      : await this.editing.refusal(file);
    if (refusal !== undefined) {
      this.shell.notice(page, { level: 'error', message: refusal });
      return;
    }
    if (!this.shell.shows('editor', file)) {
      this.editing.startAt(file, at);
    }
    await this.shell.openEdit(page, file);
  }

  private postSettings(page: Page): void {
    postTool.editor(page, {
      type: 'settings',
      closeBrackets: this.access.closesBrackets(),
    });
  }
}
