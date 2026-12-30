import type { Sentence } from '../../../lib/shared/sentences';
import {
  postTool,
  type Page,
  type ShellAccess,
} from '../../../shell/main/toolContract';
import { SavedSides } from './savedSides';
import { TabNames } from './tabName';
import type { LocalFileSystem } from './fileSystem';
import { SettingsCommands } from './settingsCommands';
import { Icons } from './icons';
import { Transfers } from './transfers';
import { Sides } from './sides';
import { SideFlat } from './sideFlat';
import { SideSearch } from './sideSearch';
import { SideSizes } from './sideSizes';
import { SideDuplicates } from './sideDuplicates';
import { Serving } from './serving';
import { ThumbnailServing } from './thumbnailServing';
import { ArchiveCopies } from './archiveCopies';
import { ArchivePasswords } from './archivePasswords';
import { ArchiveCommands } from './archiveCommands';
import { TransferCommands } from './transferCommands';
import { ArchiveTransferCommands } from './archiveTransferCommands';
import { PackCommands } from './packCommands';
import type { CommanderAccess } from './access';
import { FileCommands } from './fileCommands';
import { ItemChanges } from './itemChanges';
import { SystemCommands } from './systemCommands';
import { ArchiveListing } from './archiveListing';
import { Listings } from './listings';
import { Navigation } from './navigation';
import { SideRepositories } from './sideRepositories';
import { Elevation } from './elevation';
import { ChangeCommands } from './changeCommands';
import { BinCommands } from './binCommands';
import { CommanderMessages } from './messages';

export interface CommanderParts {
  readonly sides: Sides;
  readonly flat: SideFlat;
  readonly search: SideSearch;
  readonly sizes: SideSizes;
  readonly duplicates: SideDuplicates;
  readonly serving: Serving;
  readonly thumbnailServing: ThumbnailServing;
  readonly passwords: ArchivePasswords;
  readonly copies: ArchiveCopies;
  readonly transferCommands: TransferCommands;
  readonly icons: Icons;
  readonly transfers: Transfers;
  readonly savedSides: SavedSides;
  readonly tabNames: TabNames;
  readonly listings: Listings;
  readonly elevation: Elevation;
  readonly settings: SettingsCommands;
  readonly changeCommands: ChangeCommands;
  readonly binCommands: BinCommands;
  readonly messages: CommanderMessages;
  readonly releaseArchives: (candidates: readonly string[]) => void;
}

export function buildParts(
  access: CommanderAccess,
  shell: () => ShellAccess,
  saveQuietly: (saving: Promise<void>) => void,
  files: () => Promise<LocalFileSystem>,
  postDrives: (page: Page) => Promise<void>,
): CommanderParts {
  const refuse = (page: Page, message: Sentence): void => {
    shell().notice(page, { level: 'error', message });
  };
  let transferPage: Page | undefined;
  const sides = new Sides();
  const icons = new Icons(access.fileIcon, access.platform);
  const flat = new SideFlat(access, sides, {
    listed: (folder) => listings.listed(folder),
    postListing: (page, tab, side, pane, selected) =>
      listings.postListing(page, tab, side, pane, selected),
    list: (page, tab, side, folder, how) =>
      listings.list(page, tab, side, folder, how),
    endSizing: (pane) => sizes.endSizing(pane),
    endSearch: (pane) => search.endSearch(pane),
    flatRead: (pane) => duplicates.feedDuplicates(pane),
  });
  const search = new SideSearch(access, sides, {
    listed: (folder) => listings.listed(folder),
    postListing: (page, tab, side, pane, selected) =>
      listings.postListing(page, tab, side, pane, selected),
    list: (page, tab, side, folder, how) =>
      listings.list(page, tab, side, folder, how),
    endFlat: (pane) => flat.endFlat(pane),
    endSizing: (pane) => sizes.endSizing(pane),
    endDuplicates: (pane) => duplicates.endDuplicates(pane),
    searchRead: (pane) => duplicates.feedDuplicates(pane),
    refuse: (page, message) => refuse(page, message),
  });
  const sizes = new SideSizes(access, sides, {
    listed: (folder) => listings.listed(folder),
  });
  const duplicates = new SideDuplicates(access, sides, {
    postListing: (page, tab, side, pane, selected) =>
      listings.postListing(page, tab, side, pane, selected),
  });
  const serving = new Serving(sides, icons, () => shell().tabs());
  const thumbnailServing = new ThumbnailServing(access, sides);
  const savedSides = new SavedSides(access.store);
  const tabNames = new TabNames(sides, savedSides, shell, access.root);
  const transferTarget = (): Page | undefined => {
    const kept = transferPage;
    if (kept !== undefined && !kept.disposed && sides.shown.has(kept)) {
      return kept;
    }
    const focused = shell().page();
    if (
      focused !== undefined &&
      !focused.disposed &&
      sides.shown.has(focused)
    ) {
      return focused;
    }
    for (const shown of sides.shown.keys()) {
      if (!shown.disposed) {
        return shown;
      }
    }
    if (kept !== undefined && !kept.disposed) {
      return kept;
    }
    if (focused !== undefined && !focused.disposed) {
      return focused;
    }
    return shell()
      .pages()
      .find((each) => !each.disposed);
  };
  const transfers = new Transfers(access.connectTransfer, {
    show: (view) => {
      const kept = transferPage;
      const page = view === undefined ? kept : transferTarget();
      if (
        kept !== undefined &&
        kept !== page &&
        !kept.disposed &&
        view !== undefined
      ) {
        postTool.commander(kept, { type: 'transfer', view: undefined });
      }
      transferPage = view === undefined ? undefined : page;
      if (page !== undefined && !page.disposed) {
        postTool.commander(page, { type: 'transfer', view });
      }
    },
    notice: (notice) => shell().notice(undefined, notice),
    finished: (ask) => transferCommands.transferred(ask),
  });
  const passwords = new ArchivePasswords(access);
  const copies = new ArchiveCopies(access, sides, passwords, transfers, {
    shell,
    refuse: (page, message) => refuse(page, message),
    saveQuietly: (saving) => saveQuietly(saving),
    releaseArchives: (candidates) => releaseArchives(candidates),
  });
  const releaseArchives = (candidates: readonly string[]): void => {
    const { archives } = access;
    if (candidates.length === 0 || archives?.release === undefined) {
      return;
    }
    const kept = [
      ...sides
        .allPanes()
        .flatMap((pane) => [
          ...(pane.entries === undefined
            ? []
            : pane.archive === undefined
              ? [pane.folder]
              : [pane.folder, pane.archive]),
          ...pane.pending.values(),
        ]),
      ...transfers.activeFolders(),
      ...[...copies.editedCopies.values()].map((edited) => edited.archive.file),
      ...[...copies.copiesWatched].map((watched) => watched.archive),
    ];
    saveQuietly(archives.release(candidates, kept));
  };
  const archiveCommands = new ArchiveCommands(access, passwords, transfers, {
    shell,
    refuse: (page, message) => refuse(page, message),
  });
  const transferCommands = new TransferCommands(
    access,
    sides,
    new ArchiveTransferCommands(access, passwords, archiveCommands, transfers, {
      refuse: (page, message) => refuse(page, message),
    }),
    transfers,
    {
      shell,
      refuse: (page, message) => refuse(page, message),
      list: (page, tab, side, folder, how, fallback, selecting) =>
        listings.list(page, tab, side, folder, how, fallback, selecting),
      releaseArchives,
      removeSearched: (tab, side, pane, names) =>
        search.removeItems(tab, side, pane, names),
      refreshSearch: (page, tab, side, pane) => {
        if (pane.search !== undefined) {
          search.startSearch(page, { tab, side, pane }, pane.search.query);
        }
      },
    },
  );
  const packCommands = new PackCommands(access, sides, passwords, transfers, {
    shell,
    refuse: (page, message) => refuse(page, message),
  });
  const fileCommands = new FileCommands(access, sides, copies, {
    shell,
    list: (...listed) => listings.list(...listed),
    endSearch: (pane) => search.endSearch(pane),
  });
  const itemChanges = new ItemChanges(
    access,
    sides,
    archiveCommands,
    transfers,
    {
      shell,
      list: (...listed) => listings.list(...listed),
      renameSearched: (tab, side, pane, from, to) =>
        search.renameItem(tab, side, pane, from, to),
    },
  );
  const systemCommands = new SystemCommands(access, sides, copies, {
    shell,
  });
  const archiveListing = new ArchiveListing(access, sides, passwords, {
    refuse: (page, message) => refuse(page, message),
    list: (page, tab, side, folder, how, fallback, selecting) =>
      listings.list(page, tab, side, folder, how, fallback, selecting),
    releaseArchives,
  });
  const listings = new Listings(
    access,
    sides,
    {
      archiveListing,
      flat,
      search,
      sizes,
      duplicates,
      copies,
      savedSides,
      tabNames,
      repositories: new SideRepositories(access, sides),
    },
    {
      shell,
      elevated: () => elevation.current,
      files: () => files(),
      saveQuietly: (saving) => saveQuietly(saving),
      releaseArchives,
    },
  );
  const navigation = new Navigation(access, sides, {
    list: (...listed) => listings.list(...listed),
    files: () => files(),
  });
  const elevation = new Elevation(access, sides, listings, {
    shell,
    clearPane: (pane) => {
      flat.endFlat(pane);
      search.endSearch(pane);
      sizes.endSizing(pane);
      duplicates.endDuplicates(pane);
    },
  });
  const settings = new SettingsCommands(access, sides, () => shell().pages());
  const changeCommands = new ChangeCommands(access, sides, {
    shell,
    list: (...listed) => listings.list(...listed),
    renameSearched: (tab, side, pane, pairs) =>
      search.renameItems(tab, side, pane, pairs),
  });
  const binCommands = new BinCommands(access, sides, {
    shell,
    refreshFreeSpace: () => listings.refreshFreeSpace(),
  });
  const messages = new CommanderMessages({
    sides,
    fileCommands,
    navigation,
    systemCommands,
    itemChanges,
    transferCommands,
    packCommands,
    transfers,
    listings,
    flat,
    search,
    sizes,
    archiveListing,
    passwords,
    copies,
    elevation,
    settings,
    changeCommands,
    binCommands,
    thumbnailServing,
    icons,
    duplicates,
    postDrives,
  });
  return {
    sides,
    flat,
    search,
    sizes,
    duplicates,
    serving,
    thumbnailServing,
    passwords,
    copies,
    transferCommands,
    icons,
    transfers,
    savedSides,
    tabNames,
    listings,
    elevation,
    settings,
    changeCommands,
    binCommands,
    messages,
    releaseArchives,
  };
}
