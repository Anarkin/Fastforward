import { strings } from '../../lib/shared/strings';
import type { PathFacts } from '../../lib/shared/pathFacts';
import { isAllowedPath, sameRoot } from '../../lib/main/paths';
import type { Notice, Page, Tab, Tools } from './toolContract';

interface Shown {
  readonly path: string;
  readonly facts: PathFacts;
  readonly on: Page;
}

export interface OpenWithQueueHost {
  readonly platform?: NodeJS.Platform | undefined;
  readonly activeTab: (page: Page) => Tab | undefined;
  readonly notice: (page: Page | undefined, notice: Notice) => void;
  readonly pathFacts: (path: string) => Promise<PathFacts>;
  readonly allowedShare: (server: string) => boolean;
}

export class OpenWithQueue {
  private asked: readonly string[] = [];
  private shown: Shown | undefined;
  private turn: Promise<void> = Promise.resolve();

  constructor(
    private readonly tools: Tools,
    private readonly host: OpenWithQueueHost,
  ) {}

  ask(paths: readonly string[]): void {
    this.asked = [...this.asked, ...paths].filter(
      (path, index, all) =>
        all.findIndex((other) => sameRoot(other, path)) === index &&
        (this.shown === undefined || !sameRoot(this.shown.path, path)),
    );
  }

  showAsked(page: Page): Promise<void> {
    return this.inTurn(() => this.showNext(page, false));
  }

  showAgain(page: Page): Promise<void> {
    return this.inTurn(() => this.showNext(page, true));
  }

  openIn(page: Page, named?: unknown): Promise<void> {
    if (named !== undefined) {
      if (
        !isAllowedPath(
          named,
          this.host.allowedShare,
          this.host.platform ?? process.platform,
        )
      ) {
        return Promise.resolve();
      }
      this.ask([named]);
      return this.inTurn(() => this.showNext(page, false));
    }
    const tab = this.host.activeTab(page);
    if (tab === undefined) {
      return Promise.resolve();
    }
    const path = this.tools[tab.tool].pathOf(tab);
    if (path === undefined) {
      this.host.notice(page, {
        level: 'info',
        message: strings.messages.noFolder(strings.tools[tab.tool]),
      });
      return Promise.resolve();
    }
    this.ask([path]);
    return this.inTurn(() => this.showNext(page, false));
  }

  openWith(page: Page): Promise<void> {
    return this.inTurn(() => {
      if (this.shown?.on === page) {
        this.shown = undefined;
      }
      return this.showNext(page, false);
    });
  }

  private inTurn(asking: () => Promise<void>): Promise<void> {
    this.turn = this.turn.catch(() => undefined).then(asking);
    return this.turn;
  }

  private async showNext(page: Page, again: boolean): Promise<void> {
    if (this.shown?.on.disposed === true) {
      this.asked = [...this.asked, this.shown.path];
      this.shown = undefined;
    }
    if (this.shown !== undefined) {
      if (again && this.shown.on === page) {
        const { path, facts } = this.shown;
        page.post({ type: 'openWith', path, facts });
      }
      return;
    }
    for (;;) {
      const [path, ...rest] = this.asked;
      if (path === undefined) {
        return;
      }
      this.asked = rest;
      const facts = await this.host.pathFacts(path);
      if (facts.kind === 'missing') {
        this.host.notice(page, {
          level: 'error',
          message: strings.messages.noToolOpens(path),
        });
        continue;
      }
      this.shown = { path, facts, on: page };
      page.post({ type: 'openWith', path, facts });
      return;
    }
  }
}
