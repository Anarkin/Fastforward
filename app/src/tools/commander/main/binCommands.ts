import { reasonOf } from '../../../lib/main/reasons';
import { strings } from '../../../lib/shared/strings';
import {
  postTool,
  type Page,
  type ShellAccess,
} from '../../../shell/main/toolContract';
import type { BinSummary } from '../shared/bin';
import type { CommanderAccess } from './access';
import type { Sides } from './sides';

export type BinCommandsAccess = Pick<CommanderAccess, 'bin' | 'platform'>;

export interface BinCommandsHost {
  readonly shell: () => ShellAccess;
  readonly refreshFreeSpace: () => void;
}

interface PendingEmpty {
  readonly ask: number;
  readonly page: Page;
  readonly tab: string;
  readonly summary: BinSummary;
}

interface QueryingBin {
  readonly id: number;
  readonly page: Page;
  readonly tab: string;
}

export class BinCommands {
  private nextAsk = 0;
  private pending: PendingEmpty | undefined;
  private querying: QueryingBin | undefined;
  private emptying = false;

  constructor(
    private readonly access: BinCommandsAccess,
    private readonly sides: Sides,
    private readonly host: BinCommandsHost,
  ) {}

  async askEmpty(page: Page, tab: string): Promise<void> {
    if (
      this.access.bin === undefined ||
      this.sides.shown.get(page)?.tab !== tab
    ) {
      return;
    }
    if (this.emptying) {
      this.host.shell().notice(page, {
        level: 'info',
        message: strings.commander.binEmptying(this.access.platform),
      });
      return;
    }
    if (this.pending !== undefined) {
      if (this.pending.page === page && this.pending.tab === tab) {
        return;
      }
      this.cancelPending();
    }
    if (this.querying !== undefined) {
      return;
    }
    const id = ++this.nextAsk;
    this.querying = { id, page, tab };
    try {
      const summary = await this.access.bin.query();
      if (
        this.querying?.id !== id ||
        page.disposed ||
        this.sides.shown.get(page)?.tab !== tab ||
        this.emptying
      ) {
        return;
      }
      this.querying = undefined;
      if (summary.items === 0) {
        this.host.shell().notice(page, {
          level: 'info',
          message: strings.commander.binEmpty(this.access.platform),
        });
        return;
      }
      this.pending = { ask: id, page, tab, summary };
      postTool.commander(page, { type: 'askEmptyBin', ask: id, summary });
    } catch (error) {
      if (
        this.querying?.id === id &&
        !page.disposed &&
        this.sides.shown.get(page)?.tab === tab
      ) {
        this.host.shell().notice(page, {
          level: 'error',
          message: strings.commander.binReadFailed(
            this.access.platform,
            reasonOf(error),
          ),
        });
      }
    } finally {
      if (this.querying?.id === id) {
        this.querying = undefined;
      }
    }
  }

  async answerEmpty(page: Page, ask: number, confirm: boolean): Promise<void> {
    const active = this.pending;
    if (active === undefined || active.ask !== ask || active.page !== page) {
      return;
    }
    this.pending = undefined;
    if (!confirm || this.emptying || this.access.bin === undefined) {
      return;
    }
    this.emptying = true;
    try {
      const result = await this.access.bin.empty();
      this.host.refreshFreeSpace();
      const { remaining } = result;
      if (
        remaining !== undefined &&
        remaining.items === 0 &&
        result.failedReason === undefined
      ) {
        this.host.shell().notice(page, {
          level: 'info',
          message: strings.commander.binEmptied(
            this.access.platform,
            active.summary.items,
            active.summary.bytes,
          ),
        });
        return;
      }
      if (
        remaining !== undefined &&
        remaining.items > 0 &&
        remaining.items < active.summary.items
      ) {
        this.host.shell().notice(page, {
          level: 'error',
          message: strings.commander.binEmptiedPartial(
            this.access.platform,
            remaining.items,
            remaining.bytes,
            result.failedReason,
          ),
        });
        return;
      }
      this.host.shell().notice(page, {
        level: 'error',
        message: strings.commander.binEmptyFailed(
          this.access.platform,
          result.failedReason,
        ),
      });
    } catch (error) {
      this.host.refreshFreeSpace();
      this.host.shell().notice(page, {
        level: 'error',
        message: strings.commander.binEmptyFailed(
          this.access.platform,
          reasonOf(error),
        ),
      });
    } finally {
      this.emptying = false;
    }
  }

  cancelPage(page: Page): void {
    if (this.querying?.page === page) {
      this.querying = undefined;
    }
    if (this.pending?.page === page) {
      this.cancelPending();
    }
  }

  cancelTab(tab: string): void {
    if (this.querying?.tab === tab) {
      this.querying = undefined;
    }
    if (this.pending?.tab === tab) {
      this.cancelPending();
    }
  }

  cancelAll(): void {
    this.querying = undefined;
    this.cancelPending();
  }

  private cancelPending(): void {
    const active = this.pending;
    if (active === undefined) {
      return;
    }
    this.pending = undefined;
    if (!active.page.disposed) {
      postTool.commander(active.page, {
        type: 'cancelEmptyBin',
        ask: active.ask,
      });
    }
  }
}
