import { isAllowedPath } from '../../../lib/main/paths';
import { strings } from '../../../lib/shared/strings';
import {
  postTool,
  type Page,
  type ShellAccess,
} from '../../../shell/main/toolContract';
import { sides as bothSides } from '../shared/sides';
import type { ElevatedFileSystem } from './elevated';
import type { Pane, Sides } from './sides';
import type { CommanderAccess } from './access';
import { Listings } from './listings';

export interface ElevationHost {
  readonly shell: () => ShellAccess;
  readonly clearPane?: (pane: Pane) => void;
}

export class Elevation {
  private elevated: ElevatedFileSystem | undefined;
  private elevating: Promise<ElevatedFileSystem | undefined> | undefined;
  private closed = false;

  constructor(
    private readonly access: CommanderAccess,
    private readonly sides: Sides,
    private readonly listings: Listings,
    private readonly host: ElevationHost,
  ) {}

  get current(): ElevatedFileSystem | undefined {
    return this.elevated;
  }

  close(): void {
    this.closed = true;
    this.elevated?.close();
    this.elevated = undefined;
  }

  async elevate(page: Page, tab: unknown, side: unknown): Promise<void> {
    if (this.closed) {
      return;
    }
    const shown = this.sides.shownPane(page, tab, side);
    const folder = shown?.pane.denied;
    const { elevate } = this.access;
    if (
      shown === undefined ||
      folder === undefined ||
      elevate === undefined ||
      !isAllowedPath(folder, () => false, process.platform)
    ) {
      return;
    }
    if (this.elevated !== undefined) {
      await this.listings.list(page, shown.tab, shown.side, folder, 'visit');
      return;
    }
    this.elevating ??= elevate().then(
      (elevated) => {
        this.elevating = undefined;
        if (this.closed) {
          elevated?.close();
          return undefined;
        }
        if (elevated !== undefined) {
          this.elevated = elevated;
          void elevated.closed.then(() => {
            if (this.elevated === elevated) {
              this.elevated = undefined;
              this.helperStopped();
            }
          });
        }
        return elevated;
      },
      () => {
        this.elevating = undefined;
        if (!this.closed) {
          this.host.shell().notice(page, {
            level: 'error',
            message: strings.commander.helperFailed,
          });
        }
        return undefined;
      },
    );
    if ((await this.elevating) !== undefined && !this.closed) {
      const current = this.sides.shownPane(page, tab, side);
      if (current !== undefined && current.pane.denied === folder) {
        await this.listings.list(
          page,
          current.tab,
          current.side,
          folder,
          'visit',
        );
      }
    }
  }

  private helperStopped(): void {
    const page = this.host.shell().page();
    let readAsAdministrator = false;
    for (const [tab, panes] of this.sides.panes) {
      for (const side of bothSides) {
        const pane = panes[side];
        if (pane.elevated !== true) {
          continue;
        }
        readAsAdministrator = true;
        pane.opening?.abort();
        pane.asked++;
        pane.repositoriesAsked++;
        pane.repositories = new Set();
        pane.looked = undefined;
        this.host.clearPane?.(pane);
        pane.elevated = false;
        pane.entries = undefined;
        pane.denied = pane.folder;
        const shownIn = this.sides.pageShowing(tab);
        if (shownIn !== undefined) {
          const watching = this.sides.shown.get(shownIn)?.watching;
          watching?.get(side)?.stop();
          watching?.delete(side);
          this.listings.postListing(shownIn, tab, side, pane, undefined);
          postTool.commander(shownIn, {
            type: 'noAccess',
            tab,
            side,
            folder: pane.folder,
            asAdministrator: true,
          });
        }
      }
    }
    if (readAsAdministrator) {
      this.host.shell().notice(page, {
        level: 'error',
        message: strings.commander.helperStopped,
      });
    }
  }
}
