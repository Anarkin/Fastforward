import {
  postTool,
  type Page,
  type ShellAccess,
} from '../../../shell/main/toolContract';

interface PendingUpdate {
  readonly name: string;
  readonly archive: string;
  readonly answer: (update: boolean) => void;
}

export class ArchiveUpdateAsks {
  private updateAsks = 0;
  readonly updatesAsked = new Map<number, PendingUpdate>();
  private updateAskedIn: Page | undefined;
  private lastUpdateAsked: number | undefined;

  constructor(
    private readonly sides: { readonly shown: ReadonlyMap<Page, unknown> },
    private readonly shell: () => Pick<ShellAccess, 'page' | 'pages'>,
  ) {}

  ask(name: string, archive: string): Promise<boolean> {
    return new Promise((answer) => {
      this.updatesAsked.set(++this.updateAsks, { name, archive, answer });
      if (this.updatesAsked.size === 1) {
        this.askNext();
      }
    });
  }

  askNext(): void {
    const [next] = this.updatesAsked;
    if (next === undefined) {
      this.updateAskedIn = undefined;
      this.lastUpdateAsked = undefined;
      return;
    }
    const page = this.pageToAsk();
    const [ask, { name, archive }] = next;
    if (page === this.updateAskedIn && this.lastUpdateAsked === ask) {
      return;
    }
    if (
      this.updateAskedIn !== undefined &&
      this.updateAskedIn !== page &&
      !this.updateAskedIn.disposed &&
      this.lastUpdateAsked !== undefined
    ) {
      postTool.commander(this.updateAskedIn, {
        type: 'cancelUpdate',
        ask: this.lastUpdateAsked,
      });
    }
    this.updateAskedIn = page;
    this.lastUpdateAsked = page === undefined ? undefined : ask;
    if (page !== undefined) {
      postTool.commander(page, { type: 'askUpdate', ask, name, archive });
    }
  }

  onPageHidden(page: Page): void {
    if (page !== this.updateAskedIn) {
      return;
    }
    this.askNext();
  }

  quit(): void {
    if (
      this.updateAskedIn !== undefined &&
      !this.updateAskedIn.disposed &&
      this.lastUpdateAsked !== undefined
    ) {
      postTool.commander(this.updateAskedIn, {
        type: 'cancelUpdate',
        ask: this.lastUpdateAsked,
      });
    }
    this.updateAskedIn = undefined;
    this.lastUpdateAsked = undefined;
    const pending = [...this.updatesAsked.values()];
    this.updatesAsked.clear();
    for (const asked of pending) {
      asked.answer(false);
    }
  }

  answer(page: Page, ask: unknown, update: unknown): void {
    if (
      typeof ask !== 'number' ||
      typeof update !== 'boolean' ||
      page !== this.updateAskedIn
    ) {
      return;
    }
    const [head] = this.updatesAsked;
    if (head === undefined || head[0] !== ask) {
      return;
    }
    const [, asked] = head;
    this.updatesAsked.delete(ask);
    asked.answer(update);
    this.askNext();
  }

  pageForPassword(): Page | undefined {
    return this.pageToAsk() ?? this.livePage();
  }

  private pageToAsk(): Page | undefined {
    const asked = this.updateAskedIn;
    if (asked !== undefined && !asked.disposed && this.sides.shown.has(asked)) {
      return asked;
    }
    const focused = this.shell().page();
    if (
      focused !== undefined &&
      !focused.disposed &&
      this.sides.shown.has(focused)
    ) {
      return focused;
    }
    for (const shown of this.sides.shown.keys()) {
      if (!shown.disposed) {
        return shown;
      }
    }
    return undefined;
  }

  private livePage(): Page | undefined {
    const focused = this.shell().page();
    if (focused !== undefined && !focused.disposed) {
      return focused;
    }
    return this.shell()
      .pages()
      .find((each) => !each.disposed);
  }
}
