import * as path from 'node:path';
import type { Page, Tab } from '../../../../../shell/main/toolContract';
import type { Store } from '../../../../../lib/main/stateStore';
import type { LocalFileSystem } from '../../../../../tools/commander/main/fileSystem';
import { CommanderTool } from '../../../../../tools/commander/main/tool';
import type {
  CommanderToHost,
  Entry,
} from '../../../../../tools/commander/shared/protocol';
import type { Side } from '../../../../../tools/commander/shared/sides';
import type { ElevatedFileSystem } from '../../../../../tools/commander/main/elevated';
import type { SizeWalker } from '../../../../../tools/commander/main/sizeWalk';
import type { SearchWalker } from '../../../../../tools/commander/main/searchWalk';
import type { Search } from '../../../../../lib/shared/searchOptions';
import { FakeStore } from '../../../../helpers/fakeStore';
import type { ArchiveAccess } from '../../../../../tools/commander/main/archives';
import { fakeArchives } from './fakeArchives';
import { fakeShell } from './fakeShell';
import { CommanderPage } from './fakePage';
import { at, root } from './entryFixtures';
import { defaultColumns, defaultSorts } from './defaultSettings';
import type { Sentence } from '../../../../../lib/shared/sentences';
import type { TransferCommand } from '../../../../../tools/commander/main/transferProtocol';
import type { TransferListener } from '../../../../../tools/commander/main/transfers';
import type { RenamePreset } from '../../../../../tools/commander/shared/changeFiles';
import type { ImagePreset } from '../../../../../tools/commander/shared/imagePlan';
import type { TransferPlan } from '../../../../../tools/commander/main/transfer';
import type { BinAccess } from '../../../../../tools/commander/main/binAccess';

export type Listed = readonly Entry[] | Error | Promise<readonly Entry[]>;

type Naming =
  | 'open'
  | 'view'
  | 'shellMenu'
  | 'delete'
  | 'transfer'
  | 'newFolder'
  | 'copyToClipboard'
  | 'paste'
  | 'drag'
  | 'openRepository'
  | 'folderCommand'
  | 'enterArchive'
  | 'countSizes'
  | 'editFile'
  | 'newFile'
  | 'openOnSide';

type Unnamed<Message> = Message extends { readonly type: Naming }
  ? Omit<Message, 'folder'> & { readonly folder?: string }
  : Message;

export type FromPage = Unnamed<CommanderToHost>;

export function commander(
  listed: Record<string, Listed>,
  drives: readonly string[] = [],
  elevate?: () => Promise<ElevatedFileSystem | undefined>,
  state: Store = new FakeStore(),
  platform: NodeJS.Platform = 'linux',
  customArchives?: ArchiveAccess,
) {
  const saved: unknown[] = [];
  const watching: {
    folder: string;
    changed: () => void;
    listed: string | undefined;
  }[] = [];
  const listings = new Map<string, number>();
  const watchingTrees: {
    folder: string;
    changed: (changed: string | undefined) => void;
  }[] = [];
  const iconsLoaded: string[] = [];
  const opened: string[] = [];
  const trashed: string[] = [];
  const removed: string[] = [];
  const madeFolders: string[] = [];
  const renamed: (readonly [string, string])[] = [];
  const clipboard: { files: readonly string[] } = { files: [] };
  const dragged: (readonly string[])[] = [];
  const menus: {
    readonly files: readonly string[];
    readonly at: { readonly x: number; readonly y: number };
  }[] = [];
  const settings = {
    showHidden: true,
    sort: defaultSorts,
    columns: defaultColumns,
    thumbnailSize: 144,
    thumbnailCacheMegabytes: 8192,
    fileColors: [],
    bookmarks: [] as readonly string[],
    renamePresets: [] as readonly RenamePreset[],
    imagePresets: [] as readonly ImagePreset[],
  };
  const thumbnails = new Map<string, Uint8Array>();
  const streamed = new Set<string>();
  const contents: Record<string, string> = {};
  const contentReads: string[] = [];
  const binsOff = new Set<string>();
  const spaces = new Map<string, { free: number; total: number }>();
  const freeSpaceHeld: { until: Promise<unknown> | undefined } = {
    until: undefined,
  };
  const thumbnailsFull = { now: false };
  const thumbnailWritesFail = { now: false };
  const repositories = new Set<string>();
  const repositoriesAsked: string[] = [];
  const repositoriesHeld: { until: Promise<unknown> | undefined } = {
    until: undefined,
  };
  const insideRepositories = new Set<string>();
  const clonedInto: string[] = [];
  const initedIn: string[] = [];
  const gitFound: (() => void)[] = [];
  const git = {
    missing: false,
    find: () => {
      git.missing = false;
      for (const found of gitFound) {
        found();
      }
    },
  };
  const deletesHeld: { until: Promise<unknown> | undefined } = {
    until: undefined,
  };
  const transfers: {
    readonly commands: TransferCommand[];
    readonly listener: TransferListener;
    disposed: boolean;
  }[] = [];
  const fileSystem: LocalFileSystem = {
    list: (each) => {
      listings.set(each, (listings.get(each) ?? 0) + 1);
      const found = listed[each];
      if (found === undefined) {
        return Promise.reject(
          Object.assign(new Error(each), { code: 'ENOENT' }),
        );
      }
      return found instanceof Error
        ? Promise.reject(found)
        : Promise.resolve(found);
    },
    drives: () => Promise.resolve(drives),
    hidden: (each) => Promise.resolve(path.basename(each).startsWith('.')),
  };
  const {
    archives,
    archived,
    copies,
    opensHeld,
    extractsHeld,
    secrets,
    passwords,
    extracted,
    packed,
    removedFromArchives,
    changedInArchives,
    freeAsked,
    tested,
    releasedArchives,
    archiveTests,
  } = fakeArchives();
  const counting: { walker: SizeWalker | undefined } = { walker: undefined };
  const searching: { walker: SearchWalker | undefined } = { walker: undefined };
  const binControl: { access: BinAccess | undefined } = { access: undefined };
  const editRefusal: {
    check:
      | ((file: string, named?: string) => Promise<Sentence | undefined>)
      | undefined;
  } = { check: undefined };
  const viewedFound: { readonly file: string; readonly search: Search }[] = [];
  const tool = new CommanderTool({
    fileSystem: () => Promise.resolve(fileSystem),
    settings: () => settings,
    defaultColumns: () => defaultColumns,
    saveShowHidden: (shown) => {
      saved.push(shown);
      settings.showHidden = shown;
      return Promise.resolve();
    },
    fileIcon: (iconOf) => {
      iconsLoaded.push(iconOf);
      return Promise.resolve(new TextEncoder().encode(`icon of ${iconOf}`));
    },
    platform,
    codePage: () => Promise.resolve('windows-1250'),
    ...(elevate !== undefined && { elevate }),
    shellMenu: (files, point) => {
      menus.push({ files, at: point });
      return Promise.resolve();
    },
    trash: async (trashing) => {
      trashed.push(trashing);
      await deletesHeld.until;
      if (trashing.endsWith('locked.txt')) {
        throw new Error('It is in use');
      }
    },
    binOff: (listing) => Promise.resolve(binsOff.has(listing)),
    get bin() {
      return binControl.access;
    },
    freeSpace: async (listing) => {
      await freeSpaceHeld.until;
      return spaces.get(listing);
    },
    stock: (item) =>
      Promise.resolve({
        remove: () => {
          removed.push(item);
          return item.endsWith('locked.txt')
            ? Promise.reject(new Error('It is in use'))
            : Promise.resolve(item.endsWith('busy') ? [item] : []);
        },
      }),
    openFile: (opening) => {
      opened.push(opening);
      return Promise.resolve(
        opening.endsWith('unknown.xyz') ? 'No app is associated with it' : '',
      );
    },
    realPath: (link) =>
      link === at('Documents and Settings')
        ? Promise.resolve(at('Users'))
        : Promise.resolve(link),
    stamp: (stamped) =>
      Promise.resolve(`listed ${listings.get(stamped) ?? 0} times`),
    watch: (watched, changed, stamp) => {
      const watch = { folder: watched, changed, listed: stamp };
      watching.push(watch);
      return () => watching.splice(watching.indexOf(watch), 1);
    },
    watchTree: (watched, changed) => {
      const watch = { folder: watched, changed };
      watchingTrees.push(watch);
      return () => watchingTrees.splice(watchingTrees.indexOf(watch), 1);
    },
    saveSorts: (sorts) => {
      saved.push(sorts);
      settings.sort = sorts;
      return Promise.resolve();
    },
    saveColumns: (columns) => {
      saved.push(columns);
      settings.columns = columns;
      return Promise.resolve();
    },
    saveBookmarks: (bookmarks) => {
      saved.push(bookmarks);
      settings.bookmarks = bookmarks;
      return Promise.resolve();
    },
    saveRenamePresets: (presets) => {
      saved.push(presets);
      settings.renamePresets = presets;
      return Promise.resolve();
    },
    saveImagePresets: (presets) => {
      saved.push(presets);
      settings.imagePresets = presets;
      return Promise.resolve();
    },
    store: state,
    thumbnails: {
      read: (key) => Promise.resolve(thumbnails.get(key)),
      has: (key) => Promise.resolve(thumbnails.has(key)),
      full: () => Promise.resolve(thumbnailsFull.now),
      write: (key, made) => {
        if (thumbnailWritesFail.now) {
          return Promise.reject(new Error('ENOSPC: no space left on device'));
        }
        thumbnails.set(key, made);
        return Promise.resolve();
      },
    },
    streamed: (checked) => streamed.has(checked),
    isRepository: async (checked) => {
      repositoriesAsked.push(checked);
      await repositoriesHeld.until;
      return repositories.has(checked);
    },
    inRepository: (checked) => Promise.resolve(insideRepositories.has(checked)),
    initRepository: (folderAsked) => {
      initedIn.push(folderAsked);
      return Promise.resolve();
    },
    cloneInto: (folderAsked) => {
      clonedInto.push(folderAsked);
      return Promise.resolve();
    },
    gitMissing: () => git.missing,
    whenGitFound: (found) => {
      gitFound.push(found);
    },
    clipboardFiles: {
      write: (files) => {
        clipboard.files = files;
        return Promise.resolve();
      },
      read: () => Promise.resolve(clipboard.files),
    },
    startDrag: (files) => {
      dragged.push(files);
      return Promise.resolve();
    },
    renameItem: (from, to) => {
      renamed.push([from, to]);
      const refusal =
        path.basename(to) === 'taken.txt'
          ? 'EEXIST'
          : path.basename(from) === 'locked.txt'
            ? 'EBUSY'
            : undefined;
      return refusal === undefined
        ? Promise.resolve()
        : Promise.reject(
            Object.assign(new Error(`${refusal}: refused`), { code: refusal }),
          );
    },
    makeFolder: (making) => {
      madeFolders.push(making);
      return path.basename(making) === 'taken'
        ? Promise.reject(
            Object.assign(new Error('EEXIST: file already exists'), {
              code: 'EEXIST',
            }),
          )
        : Promise.resolve();
    },
    connectTransfer: (listener) => {
      const started = {
        commands: [] as TransferCommand[],
        listener,
        disposed: false,
      };
      transfers.push(started);
      return {
        send: (command) => started.commands.push(command),
        dispose: () => {
          started.disposed = true;
        },
      };
    },
    archives: customArchives ?? archives,
    get viewedCopies() {
      return copies.folder === ''
        ? undefined
        : path.join(copies.folder, 'viewed');
    },
    editRefusal: (file, named) =>
      editRefusal.check?.(file, named) ?? Promise.resolve(undefined),
    get sizeWalker() {
      return counting.walker;
    },
    get searchWalker() {
      return searching.walker;
    },
    viewFound: (_page, file, search) => {
      viewedFound.push({ file, search });
      return Promise.resolve();
    },
    root,
    home: at('work'),
    variable: (name) => (name === 'WORK' ? at('work') : undefined),
    contentReader: {
      hash: (read, bytes) => {
        contentReads.push(read);
        const content = contents[read];
        return Promise.resolve(
          content === undefined
            ? undefined
            : {
                hash: bytes === undefined ? content : content.slice(0, bytes),
                id: read,
                size: content.length,
              },
        );
      },
    },
  });
  const page = new CommanderPage();
  const {
    shell,
    pages,
    focus,
    notices,
    viewed,
    edited,
    compared,
    tabs,
    tabsPosted,
    windows,
    openedIn,
    settled,
    tabsOpened,
  } = fakeShell(page);
  tool.attach(shell);
  const folderShown = (tab: string, side: Side) =>
    page
      .of('listing')
      .findLast((listing) => listing.tab === tab && listing.side === side)
      ?.folder ?? '';
  const named = (message: FromPage): CommanderToHost => {
    switch (message.type) {
      case 'open':
      case 'view':
      case 'shellMenu':
      case 'delete':
      case 'transfer':
      case 'newFolder':
      case 'copyToClipboard':
      case 'paste':
      case 'drag':
      case 'openRepository':
      case 'folderCommand':
      case 'enterArchive':
      case 'countSizes':
      case 'editFile':
      case 'newFile':
        return {
          ...message,
          folder: message.folder ?? folderShown(message.tab, message.side),
        };
      case 'openOnSide':
        return {
          ...message,
          folder: message.folder ?? folderShown(message.tab, message.from),
        };
      default:
        return message;
    }
  };
  const send = (message: FromPage, from: Page = page) =>
    tool.receive(from, named(message));
  const watched = () => watching.map((watch) => watch.folder).toSorted();
  const watchedAsListed = (watchedFolder: string) =>
    watching.find((watch) => watch.folder === watchedFolder)?.listed;
  const change = async (changed: string) => {
    for (const watch of watching.filter((each) => each.folder === changed)) {
      watch.changed();
    }
    await new Promise((resolve) => setTimeout(resolve, 0));
  };
  const watchedTrees = () =>
    watchingTrees.map((watch) => watch.folder).toSorted();
  const changeTree = (changed: string, under: string | undefined) => {
    for (const watch of watchingTrees.filter(
      (each) => each.folder === changed,
    )) {
      watch.changed(under);
    }
  };
  return {
    tool,
    shell,
    tabsOpened,
    tabsPosted,
    page,
    pages,
    focus,
    send,
    notices,
    saved,
    state,
    watched,
    watchedAsListed,
    change,
    watchedTrees,
    changeTree,
    iconsLoaded,
    viewed,
    edited,
    compared,
    tabs,
    windows,
    menus,
    opened,
    trashed,
    removed,
    thumbnails,
    streamed,
    contents,
    contentReads,
    binsOff,
    spaces,
    freeSpaceHeld,
    fileSystem,
    thumbnailsFull,
    thumbnailWritesFail,
    settings,
    repositories,
    repositoriesAsked,
    repositoriesHeld,
    insideRepositories,
    clonedInto,
    initedIn,
    git,
    deletesHeld,
    settled,
    openedIn,
    transfers,
    madeFolders,
    renamed,
    clipboard,
    dragged,
    listings,
    archives: customArchives ?? archives,
    archived,
    copies,
    opensHeld,
    extractsHeld,
    secrets,
    passwords,
    extracted,
    packed,
    removedFromArchives,
    changedInArchives,
    freeAsked,
    tested,
    releasedArchives,
    archiveTests,
    counting,
    searching,
    binControl,
    editRefusal,
    viewedFound,
  };
}

export const plansOf = (
  transfers: readonly { readonly commands: readonly TransferCommand[] }[],
): TransferPlan[] =>
  transfers.flatMap(({ commands }) =>
    commands.flatMap((command) =>
      command.type === 'start' ? [command.plan] : [],
    ),
  );

export const tab: Tab = { id: '1', tool: 'commander' };

export const forged = (json: string): CommanderToHost => JSON.parse(json);
