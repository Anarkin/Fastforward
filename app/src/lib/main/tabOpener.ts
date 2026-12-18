export interface OpenTab {
  readonly id: string;
  readonly tool: string;
  readonly root?: string | undefined;
}

export interface OpenShell<Page, ToolName extends string> {
  tabs(): readonly OpenTab[];
  current(page: Page): Page | undefined;
  holds(page: Page, tab: string): boolean;
  open(
    page: Page,
    tool: ToolName,
    roots: readonly (string | undefined)[],
    reuse: boolean,
  ): Promise<void>;
}

interface PendingOpen<Page, Entry> {
  readonly page: Page;
  readonly existingIds: ReadonlySet<string>;
  readonly root: string | undefined;
  readonly entry: Entry;
  boundTabId?: string;
}

export class TabOpener<Page, ToolName extends string, Entry> {
  private opening: PendingOpen<Page, Entry> | undefined;
  private turn: Promise<void> = Promise.resolve();
  private generation = 0;

  constructor(
    private readonly tool: ToolName,
    private readonly shell: () => OpenShell<Page, ToolName>,
    private readonly hasEntry: (tabId: string) => boolean,
    private readonly bindEntry: (tabId: string, entry: Entry) => void,
  ) {}

  run<T>(work: () => Promise<T>): Promise<T> {
    const next = this.turn.then(work, work);
    this.turn = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }

  open(
    page: Page,
    root: string | undefined,
    entry: Entry,
    after?: () => void,
  ): Promise<void> {
    const generation = this.generation;
    return this.run(async () => {
      if (this.generation !== generation) {
        return;
      }
      const shell = this.shell();
      const existingIds = new Set(shell.tabs().map((each) => each.id));
      const opening: PendingOpen<Page, Entry> = {
        page,
        existingIds,
        root,
        entry,
      };
      this.opening = opening;
      try {
        await shell.open(page, this.tool, [root], false);
        if (
          this.generation === generation &&
          this.opening === opening &&
          opening.boundTabId === undefined
        ) {
          const target = shell.current(page) ?? page;
          const created = shell
            .tabs()
            .findLast(
              (each) =>
                each.tool === this.tool &&
                each.root === root &&
                !existingIds.has(each.id) &&
                !this.hasEntry(each.id) &&
                (shell.holds(page, each.id) || shell.holds(target, each.id)),
            );
          if (created !== undefined) {
            opening.boundTabId = created.id;
            this.bindEntry(created.id, entry);
          }
        }
      } finally {
        if (this.opening === opening) {
          this.opening = undefined;
        }
      }
      if (this.generation === generation) {
        after?.();
      }
    });
  }

  takeFor(page: Page, tab: OpenTab): Entry | undefined {
    const opening = this.opening;
    if (
      opening === undefined ||
      opening.boundTabId !== undefined ||
      tab.root !== opening.root ||
      opening.existingIds.has(tab.id)
    ) {
      return undefined;
    }
    const shell = this.shell();
    const target = shell.current(opening.page) ?? opening.page;
    if (
      page !== opening.page &&
      page !== target &&
      !shell.holds(opening.page, tab.id) &&
      !shell.holds(target, tab.id)
    ) {
      return undefined;
    }
    opening.boundTabId = tab.id;
    this.bindEntry(tab.id, opening.entry);
    return opening.entry;
  }

  clear(): void {
    this.generation += 1;
    this.opening = undefined;
  }
}
