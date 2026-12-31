import { codeOf, messageOf } from '../../../lib/shared/errors';
import type { TabNames } from './tabName';
import * as path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { isAllowedPath } from '../../../lib/main/paths';
import { strings } from '../../../lib/shared/strings';
import {
  postTool,
  type Page,
  type ShellAccess,
} from '../../../shell/main/toolContract';
import { SavedSides } from './savedSides';
import { type CommanderToHost, type Entry } from '../shared/protocol';
import { sides as allSides, type Side } from '../shared/sides';
import type { LocalFileSystem } from './fileSystem';
import { pathParts } from '../../../lib/shared/pathParts';
import type { ElevatedFileSystem } from './elevated';
import { reasonOf } from '../../../lib/main/reasons';
import { type Pane, Sides, type Listing } from './sides';
import { folderKey } from '../shared/paths';
import { childToward, parentOf } from './folderPaths';
import type { SideFlat } from './sideFlat';
import type { SideSearch } from './sideSearch';
import { sizedEntry, type SideSizes } from './sideSizes';
import type { SideDuplicates } from './sideDuplicates';
import { ArchiveCopies } from './archiveCopies';
import type { CommanderAccess } from './access';
import { isFolder } from './fileStats';
import type { SideRepositories } from './sideRepositories';
import { ReadingStopped, type Opener, ArchiveListing } from './archiveListing';
import { toldReading } from './readingTold';

type Reading = (
  read: () => Promise<readonly Entry[]>,
) => Promise<readonly Entry[]>;

const untold: Reading = (read) => read();

const maxHistory = 100;

function isGone(error: unknown): boolean {
  const code = codeOf(error);
  return code === 'ENOENT' || code === 'ENOTDIR';
}

function isDenied(error: unknown): boolean {
  const code = codeOf(error);
  return code === 'EACCES' || code === 'EPERM';
}

class RefusedAsAdministrator extends Error {
  readonly code: unknown;

  constructor(refused: unknown) {
    super(messageOf(refused));
    this.code = codeOf(refused);
  }
}

function entriesShown({ entries = [], sizing }: Pane): readonly Entry[] {
  return sizing === undefined
    ? entries
    : entries.map((entry) =>
        entry.folder ? sizedEntry(entry, sizing.sizes.of(entry.name)) : entry,
      );
}

export interface ListingParts {
  readonly archiveListing: ArchiveListing;
  readonly flat: SideFlat;
  readonly search: SideSearch;
  readonly sizes: SideSizes;
  readonly duplicates: SideDuplicates;
  readonly copies: ArchiveCopies;
  readonly savedSides: SavedSides;
  readonly tabNames: TabNames;
  readonly repositories: SideRepositories;
}

export interface ListingsHost {
  readonly shell: () => ShellAccess;
  readonly elevated: () => ElevatedFileSystem | undefined;
  readonly files: () => Promise<LocalFileSystem>;
  readonly saveQuietly: (saving: Promise<void>) => void;
  readonly releaseArchives: (candidates: readonly string[]) => void;
}

export class Listings {
  constructor(
    private readonly access: CommanderAccess,
    private readonly sides: Sides,
    private readonly parts: ListingParts,
    private readonly host: ListingsHost,
  ) {}

  async listed(
    folder: string,
    opener?: Opener,
    reading = untold,
  ): Promise<{
    readonly entries: readonly Entry[];
    readonly elevated: boolean;
    readonly archive?: string;
  }> {
    const inside = this.access.archives?.within(folder);
    if (inside !== undefined) {
      return this.parts.archiveListing.archiveListed(
        inside.archive.file,
        folder,
        undefined,
        opener,
      );
    }
    const files = await this.host.files();
    const elevated = this.host.elevated();
    try {
      return {
        entries: await reading(() => files.list(folder)),
        elevated: false,
      };
    } catch (error) {
      const holding = isGone(error)
        ? await this.access.archives?.fileHolding(folder)
        : undefined;
      if (holding !== undefined) {
        return this.parts.archiveListing.archiveListed(
          holding,
          folder,
          error,
          opener,
        );
      }
      if (
        !isDenied(error) ||
        elevated === undefined ||
        !isAllowedPath(folder, () => false, process.platform)
      ) {
        throw error;
      }
    }
    try {
      return {
        entries: await reading(() => elevated.list(folder)),
        elevated: true,
      };
    } catch (error) {
      throw isDenied(error) ? new RefusedAsAdministrator(error) : error;
    }
  }

  async list(
    page: Page,
    tab: string,
    side: Side,
    folder: string,
    how: Listing,
    fallback?: string,
    selecting?: string,
  ): Promise<void> {
    const pane = this.sides.panes.get(tab)?.[side];
    if (pane === undefined) {
      return;
    }
    if (
      pane.flat !== undefined &&
      pane.folder === folder &&
      (how === 'show' || how === 'refresh')
    ) {
      if (how === 'show' && pane.flat.shownOn !== page) {
        pane.flat.tree.resend();
        pane.flat.told = undefined;
        pane.flat.shownOn = page;
      }
      this.postListing(page, tab, side, pane, undefined);
      this.parts.flat.flushFlat(tab, side, pane.flat);
      this.parts.duplicates.flushDuplicates(tab, side, pane.duplicates);
      return;
    }
    if (
      pane.search !== undefined &&
      pane.folder === folder &&
      (how === 'show' || how === 'refresh')
    ) {
      if (how === 'show') {
        this.parts.search.resend(pane);
      }
      this.postListing(page, tab, side, pane, undefined);
      this.parts.search.flushSearch(tab, side, pane.search);
      this.parts.duplicates.flushDuplicates(tab, side, pane.duplicates);
      return;
    }
    const stillOpen = () => this.sides.panes.get(tab)?.[side] === pane;
    if (how === 'refresh') {
      if (pane.folder !== folder) {
        return;
      }
      if (pane.reading !== undefined) {
        await pane.reading;
        if (!stillOpen() || pane.folder !== folder) {
          return;
        }
      }
    }
    if (how !== 'refresh') {
      pane.opening?.abort();
    }
    const asked = how === 'refresh' ? pane.asked : ++pane.asked;
    const isCurrent = () =>
      stillOpen() &&
      pane.asked === asked &&
      (how !== 'refresh' || (pane.landed === asked && pane.folder === folder));
    const pendingToken = Symbol();
    pane.pending.set(pendingToken, folder);
    const openedArchives = new Set<string>();
    let settled = false;
    const releaseOpened = () => {
      pane.pending.delete(pendingToken);
      if (openedArchives.size > 0) {
        this.host.releaseArchives([...openedArchives]);
      }
    };
    const handOff = (next: Promise<void>): Promise<void> => {
      settled = true;
      releaseOpened();
      return next;
    };
    const opener: Opener = (file, opening) =>
      this.parts.archiveListing.openFor(page, tab, side, file, {
        opening,
        isStale: () => !isCurrent(),
        onOpened: (opened) => {
          openedArchives.add(opened);
        },
      });
    try {
      const stamp = await this.access.stamp?.(folder);
      if (!isCurrent()) {
        return;
      }
      let listing: Awaited<ReturnType<Listings['listed']>>;
      try {
        listing = await this.listed(folder, opener, (read) =>
          toldReading(page, tab, side, read, pane.readingStops),
        );
      } catch (error) {
        if (error instanceof ReadingStopped) {
          if (stillOpen() && pane.asked === asked && pane.folder === folder) {
            await handOff(
              this.list(
                page,
                tab,
                side,
                path.dirname(error.file),
                'show',
                undefined,
                path.basename(error.file),
              ),
            );
          }
          return;
        }
        if (!isCurrent()) {
          return;
        }
        const nearest =
          (how === 'refresh' || how === 'show') && isGone(error)
            ? await this.nearestFolder(folder, opener, isCurrent)
            : folder;
        if (!isCurrent()) {
          return;
        }
        if (nearest !== folder) {
          await handOff(this.list(page, tab, side, nearest, 'show'));
          return;
        }
        if (how !== 'refresh') {
          if (isDenied(error) && fallback !== undefined) {
            await handOff(this.list(page, tab, side, fallback, how));
            return;
          }
          if (isDenied(error)) {
            pane.denied = folder;
            postTool.commander(page, {
              type: 'noAccess',
              tab,
              side,
              folder,
              asAdministrator:
                this.access.elevate !== undefined &&
                !(error instanceof RefusedAsAdministrator) &&
                isAllowedPath(folder, () => false, process.platform),
            });
          } else {
            this.host.shell().notice(page, {
              level: 'error',
              message: strings.commander.couldNotOpen(folder, reasonOf(error)),
            });
          }
          pane.landed = asked;
          this.postListing(page, tab, side, pane, undefined);
        }
        return;
      }
      if (listing.archive !== undefined) {
        openedArchives.add(listing.archive);
      }
      const [hidden, binOff] = await Promise.all([
        this.hiddenParts(folder),
        listing.archive === undefined ? this.binOff(folder) : false,
      ]);
      if (!isCurrent()) {
        return;
      }
      const listedAsBefore =
        how === 'refresh' &&
        pane.folder === folder &&
        pane.landed === asked &&
        pane.denied !== folder &&
        pane.elevated === listing.elevated &&
        pane.archive === listing.archive &&
        pane.binOff === binOff &&
        isDeepStrictEqual(pane.hidden, hidden) &&
        isDeepStrictEqual(pane.entries, listing.entries);
      const selected = selecting ?? childToward(folder, pane.folder);
      if (typeof how === 'object') {
        pane.at = how.at;
      } else if (how === 'visit' && pane.history[pane.at] !== folder) {
        const history = [...pane.history.slice(0, pane.at + 1), folder].slice(
          -maxHistory,
        );
        pane.history = history;
        pane.at = history.length - 1;
      }
      if (pane.folder !== folder) {
        pane.repositoriesAsked++;
        pane.repositories = new Set();
        pane.looked = undefined;
        this.parts.flat.endFlat(pane);
        this.parts.search.endSearch(pane);
        this.parts.sizes.endSizing(pane);
        this.parts.duplicates.endDuplicates(pane);
      } else if (listing.archive !== undefined) {
        pane.repositoriesAsked++;
        pane.repositories = new Set();
        pane.looked = undefined;
      } else if (how === 'visit' || typeof how === 'object') {
        if (pane.flat !== undefined) {
          this.parts.flat.endFlat(pane);
        }
        if (pane.search !== undefined) {
          this.parts.search.endSearch(pane);
        }
      }
      if (
        how === 'visit' ||
        typeof how === 'object' ||
        pane.denied === folder
      ) {
        pane.denied = undefined;
      }
      if (pane.folder !== folder && !listing.elevated) {
        this.host.saveQuietly(this.parts.savedSides.save(tab, side, folder));
      }
      const left = pane.folder !== folder;
      const previousArchive = pane.archive;
      pane.folder = folder;
      pane.hidden = hidden;
      pane.entries = listing.entries;
      pane.elevated = listing.elevated;
      pane.archive = listing.archive;
      pane.binOff = binOff;
      pane.landed = asked;
      pane.pending.delete(pendingToken);
      settled = true;
      if (left) {
        this.parts.copies.letGoOfCopies();
        this.parts.tabNames.changed(tab);
      }
      if (
        previousArchive !== undefined &&
        previousArchive !== listing.archive &&
        !(
          listing.archive !== undefined &&
          folderKey(listing.archive, this.access.platform).startsWith(
            `${folderKey(previousArchive, this.access.platform)}${path.sep}`,
          )
        )
      ) {
        this.host.releaseArchives([previousArchive]);
      }
      if (!listedAsBefore) {
        this.postListing(page, tab, side, pane, selected);
      }
      this.parts.duplicates.feedDuplicates(pane);
      this.watch(page, tab, side, folder, stamp);
      if (listing.archive === undefined) {
        void this.host
          .shell()
          .track(
            this.parts.repositories.findRepositories(
              page,
              tab,
              side,
              pane,
              how === 'refresh',
            ),
          );
      }
    } finally {
      if (!settled) {
        releaseOpened();
      }
    }
  }

  reread(
    page: Page,
    message: Extract<CommanderToHost, { type: 'reread' }>,
  ): Promise<void> | undefined {
    const shown = this.sides.shownPane(page, message.tab, message.side);
    if (shown !== undefined) {
      this.parts.sizes.endSizing(shown.pane);
      this.parts.duplicates.forgetDuplicates(shown.pane);
    }
    if (shown?.pane.flat !== undefined) {
      this.parts.flat.startFlat(page, shown);
      return undefined;
    }
    if (shown?.pane.search !== undefined) {
      this.parts.search.startSearch(page, shown, shown.pane.search.query);
      return undefined;
    }
    return shown === undefined
      ? undefined
      : this.list(page, shown.tab, shown.side, shown.pane.folder, 'show');
  }

  stopReading(
    page: Page,
    message: Extract<CommanderToHost, { type: 'stopReading' }>,
  ): void {
    const shown = this.sides.shownPane(page, message.tab, message.side);
    if (shown !== undefined) {
      shown.pane.opening?.abort();
      this.parts.flat.stopFlat(shown.pane);
      this.parts.search.stopSearch(shown.pane);
      this.parts.sizes.stopSizing(shown.pane);
      this.parts.duplicates.stopDuplicates(shown.pane);
    }
  }

  private async nearestFolder(
    gone: string,
    opener?: Opener,
    stillCurrent: () => boolean = () => true,
  ): Promise<string> {
    for (
      let folder = parentOf(gone);
      folder !== undefined && stillCurrent();
      folder = parentOf(folder)
    ) {
      if (
        (await isFolder(folder)) ||
        (await this.parts.archiveListing.isArchiveFolder(folder, opener))
      ) {
        return folder;
      }
    }
    return this.access.root;
  }

  private watch(
    page: Page,
    tab: string,
    side: Side,
    folder: string,
    listed: string | undefined,
  ): void {
    const showing = this.sides.shown.get(page);
    if (showing?.tab !== tab) {
      return;
    }
    const pane = this.sides.panes.get(tab)?.[side];
    const elevated = pane?.elevated === true ? this.host.elevated() : undefined;
    const archive = pane?.archive;
    const current = showing.watching.get(side);
    if (current?.folder === folder && current.elevated === elevated) {
      return;
    }
    current?.stop();
    const watch = elevated?.watch ?? this.access.watch;
    let listing = false;
    let changedMeanwhile = false;
    let stopped = false;
    const refresh = (): void => {
      if (stopped) {
        return;
      }
      if (listing) {
        changedMeanwhile = true;
        return;
      }
      listing = true;
      void this.list(page, tab, side, folder, 'refresh').finally(() => {
        listing = false;
        if (!stopped && changedMeanwhile) {
          changedMeanwhile = false;
          refresh();
        }
      });
    };
    const stopWatch =
      archive === undefined
        ? watch(folder, refresh, listed)
        : watch(archive, refresh);
    showing.watching.set(side, {
      folder,
      elevated,
      stop: () => {
        stopped = true;
        changedMeanwhile = false;
        stopWatch();
      },
    });
  }

  postListing(
    page: Page,
    tab: string,
    side: Side,
    pane: Pane,
    selected: string | undefined,
  ): void {
    if (this.sides.shown.get(page)?.tab === tab) {
      postTool.commander(page, {
        type: 'listing',
        tab,
        side,
        folder: pane.folder,
        hidden: pane.hidden ?? [],
        entries:
          pane.flat === undefined && pane.search === undefined
            ? entriesShown(pane)
            : [],
        parent:
          pane.search !== undefined || parentOf(pane.folder) !== undefined,
        elevated: pane.elevated === true,
        ...(pane.binOff === true && { binOff: true }),
        ...(pane.archive !== undefined && { archive: pane.archive }),
        back: pane.at > 0,
        forward: pane.at < pane.history.length - 1,
        selected,
        ...(pane.flat !== undefined && { flat: pane.flat.walk }),
        ...(pane.search !== undefined && { search: pane.search.walk }),
        ...(pane.duplicates !== undefined && {
          duplicates: pane.duplicates.look,
        }),
      });
      void this.postFreeSpace(page, tab, side, pane);
    }
  }

  refreshFreeSpace(): void {
    for (const [page, showing] of this.sides.shown) {
      if (page.disposed) {
        continue;
      }
      const panes = this.sides.panes.get(showing.tab);
      if (panes === undefined) {
        continue;
      }
      for (const side of allSides) {
        void this.postFreeSpace(page, showing.tab, side, panes[side]);
      }
    }
  }

  private async postFreeSpace(
    page: Page,
    tab: string,
    side: Side,
    pane: Pane,
  ): Promise<void> {
    const { freeSpace } = this.access;
    if (freeSpace === undefined) {
      return;
    }
    const folder = pane.folder;
    const space = await freeSpace(
      pane.archive === undefined ? folder : path.dirname(pane.archive),
    ).catch(() => undefined);
    if (
      this.sides.shown.get(page)?.tab === tab &&
      this.sides.panes.get(tab)?.[side] === pane &&
      pane.folder === folder
    ) {
      postTool.commander(page, { type: 'freeSpace', tab, side, folder, space });
    }
  }

  async hiddenParts(file: string): Promise<readonly boolean[]> {
    const files = await this.host.files();
    return Promise.all(pathParts(file).map((part) => files.hidden(part.path)));
  }

  private async binOff(folder: string): Promise<boolean> {
    try {
      return (await this.access.binOff?.(folder)) === true;
    } catch {
      return false;
    }
  }
}
