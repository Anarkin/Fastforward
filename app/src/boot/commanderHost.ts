import {
  heldRetries,
  saveFile,
  type ReplaceFile,
  type Saving,
} from '../lib/main/fileSaving';
import { freeSpaceOf } from '../tools/commander/main/freeSpace';
import type { Sentence } from '../lib/shared/sentences';
import { fs } from '../lib/main/files';
import * as os from 'node:os';
import * as path from 'node:path';
import { app, type BrowserWindow, nativeImage, shell } from 'electron';
import { shellMenuIn } from './shellMenu';
import type { Log } from '../lib/main/log';
import type { UserSettings } from '../shell/main/userSettings';
import type { JsonFileStore } from '../shell/main/stateFile';
import { toolState } from '../shell/main/storage';
import type { GitTool } from '../tools/git/main/tool';
import type { GitLocator } from '../tools/git/main/gitLocator';
import { fileSystemFor } from '../tools/commander/main/fileSystem';
import { systemCodePage } from '../components/encodings/main/codePages';
import { renameUnlessTaken } from '../tools/commander/main/renaming';
import {
  inRepository,
  isRepository,
} from '../tools/commander/main/repositories';
import { unpackedKoffi } from '../lib/main/unpacked';
import { folderStamp, watchFolder } from '../lib/main/watch';
import { watchTree } from '../tools/commander/main/watchTree';
import { elevatedFileSystem } from '../tools/commander/main/elevated';
import { transferProcess } from '../tools/commander/main/transferProcess';
import { sizeWorkers } from '../tools/commander/main/sizeWorkers';
import { searchWorkers } from '../tools/commander/main/searchWorkers';
import { hashWorkers } from '../tools/commander/main/hashWorkers';
import { windowsComThread } from '../tools/commander/main/windowsComThread';
import { linuxBin } from '../tools/commander/main/linuxBin';
import { macBin } from '../tools/commander/main/macBin';
import type { BinAccess } from '../tools/commander/main/binAccess';
import type { PatternSearch } from '../lib/main/patternSearch';
import type { Search } from '../lib/shared/searchOptions';
import type { Page } from '../shell/main/toolContract';
import { sevenZipProgram } from '../tools/commander/main/sevenZip';
import { sevenZipReaderAt } from '../tools/commander/main/sevenZipReader';
import { exifToolAt, exifToolProgram } from '../tools/commander/main/exifTool';
import { exifToolMetadata } from '../tools/commander/main/exifToolMetadata';
import {
  readClipboardFiles,
  writeClipboardFiles,
} from '../tools/commander/main/clipboardFiles';
import { ThumbnailStore } from '../tools/commander/main/thumbnailStore';
import { Archives } from '../tools/commander/main/archives';
import { CommanderTool } from '../tools/commander/main/tool';
import { rootFolder } from '../tools/commander/main/folderPaths';
import { pathVariable } from '../tools/commander/main/typedPaths';
import { stockOf } from '../tools/commander/main/originals';
import { smallestThumbnailCacheMegabytes } from '../tools/commander/shared/thumbnails';
import { thumbnailFolder } from './profile';

export interface CommanderHostDeps {
  readonly log: Log;
  readonly dist: string;
  readonly development: boolean;
  readonly userSettings: UserSettings;
  readonly state: JsonFileStore;
  readonly git: GitLocator;
  readonly gitTool: GitTool;
  readonly windows: {
    focusedWindow(): BrowserWindow | undefined;
  };
  readonly archiveWork: { readonly next: () => Promise<string> };
  readonly viewedFiles: string;
  readonly editRefusal: (
    file: string,
    named?: string,
  ) => Promise<Sentence | undefined>;
  readonly patterns?: PatternSearch;
  readonly viewFound?: (
    page: Page,
    file: string,
    search: Search,
  ) => Promise<void>;
}

export function commanderToolOf({
  log,
  dist,
  development,
  userSettings,
  state,
  git,
  gitTool,
  windows,
  archiveWork,
  viewedFiles,
  editRefusal,
  patterns,
  viewFound,
}: CommanderHostDeps): CommanderTool {
  const contentReader = hashWorkers(dist);
  const koffi = process.platform === 'win32' ? unpackedKoffi() : undefined;
  const sizeWalker = sizeWorkers(dist, koffi);
  const searchWalker = searchWorkers(dist, koffi);
  const windowsCom =
    koffi === undefined ? undefined : windowsComThread(dist, koffi);
  const bin: BinAccess | undefined =
    process.platform === 'win32'
      ? windowsCom === undefined
        ? undefined
        : {
            query: () => windowsCom.queryRecycleBin(),
            empty: () => windowsCom.emptyRecycleBin(),
          }
      : process.platform === 'darwin'
        ? macBin({ home: os.homedir(), uid: process.getuid?.() })
        : process.platform === 'linux'
          ? linuxBin({
              home: os.homedir(),
              xdgDataHome: process.env.XDG_DATA_HOME,
              uid: process.getuid?.(),
            })
          : undefined;
  let replaceFile: Promise<ReplaceFile> | undefined;
  const replaceOnWindows = (): Promise<ReplaceFile> => {
    replaceFile ??= import('./windowsReplaceFile')
      .then(({ windowsReplaceFile }) => windowsReplaceFile())
      .catch((error: unknown) => {
        replaceFile = undefined;
        throw error;
      });
    return replaceFile;
  };
  if (windowsCom !== undefined) {
    app.once('will-quit', () => windowsCom.close());
    process.once('exit', () => windowsCom.close());
  }
  return new CommanderTool({
    fileSystem: () => fileSystemFor(process.platform),
    codePage: () => systemCodePage(process.platform),
    settings: () => userSettings.settings.tools.commander,
    defaultColumns: () => userSettings.defaults.tools.commander.columns,
    saveShowHidden: (shown) =>
      userSettings.setIn('commander', 'showHidden', shown),
    saveColumns: (columns) =>
      userSettings.setIn('commander', 'columns', columns),
    saveSorts: (sorts) => userSettings.setIn('commander', 'sort', sorts),
    saveBookmarks: (bookmarks) =>
      userSettings.setIn('commander', 'bookmarks', bookmarks),
    saveRenamePresets: (presets) =>
      userSettings.setIn('commander', 'renamePresets', presets),
    saveImagePresets: (presets) =>
      userSettings.setIn('commander', 'imagePresets', presets),
    saveFile: async (file, bytes, saving?: Saving) =>
      saveFile(
        file,
        bytes,
        process.platform === 'win32'
          ? {
              ...saving,
              replaceFile: await replaceOnWindows(),
              heldRetries,
            }
          : saving,
      ),
    mediaMetadata: exifToolMetadata(
      exifToolAt(
        exifToolProgram({
          packaged: app.isPackaged,
          resourcesPath: process.resourcesPath,
          appPath: app.getAppPath(),
          platform: process.platform,
          arch: process.arch,
        }),
      ),
    ),
    store: toolState(state, 'commander'),
    thumbnails: new ThumbnailStore(
      thumbnailFolder(
        process.platform,
        development,
        app.commandLine.getSwitchValue('user-data-dir'),
        os.homedir(),
        process.env,
      ),
      () =>
        Math.max(
          smallestThumbnailCacheMegabytes,
          userSettings.settings.tools.commander.thumbnailCacheMegabytes,
        ) *
        1024 *
        1024,
    ),
    ...(windowsCom !== undefined && {
      streamed: (file: string) => windowsCom.streamsFromGoogleDrive(file),
    }),
    ...(process.platform === 'win32' && {
      binOff: async (folder: string) =>
        (
          await import('../tools/commander/main/windowsRecycleBin')
        ).windowsRecycleBinOff(folder),
    }),
    ...(bin !== undefined && { bin }),
    freeSpace: freeSpaceOf,
    isRepository,
    inRepository: (folder) => inRepository(folder),
    initRepository: (folder) => gitTool.initRepositoryIn(folder),
    cloneInto: (folder) => gitTool.cloneInto(folder),
    gitMissing: () => git.missing,
    whenGitFound: (found) => git.whenAvailabilityChanges(found),
    stamp: folderStamp,
    watch: watchFolder,
    ...(process.platform !== 'linux' && { watchTree }),
    fileIcon: async (file) =>
      (await app.getFileIcon(file, { size: 'normal' })).toPNG(),
    platform: process.platform,
    ...(process.platform === 'win32' && {
      elevate: async () => {
        const { windowsLauncher } =
          await import('../tools/commander/main/windowsElevation');
        return elevatedFileSystem(
          windowsLauncher(
            process.execPath,
            process.defaultApp && process.argv[1] !== undefined
              ? path.resolve(process.argv[1])
              : undefined,
            () => {
              const window = windows.focusedWindow();
              return window === undefined || window.isDestroyed()
                ? undefined
                : window.getNativeWindowHandle();
            },
          ),
          process.platform,
          undefined,
          undefined,
          true,
        );
      },
      shellMenu: shellMenuIn(windows, dist),
    }),
    archives: new Archives(
      sevenZipReaderAt(
        sevenZipProgram({
          packaged: app.isPackaged,
          resourcesPath: process.resourcesPath,
          appPath: app.getAppPath(),
          platform: process.platform,
          arch: process.arch,
        }),
      ),
      process.platform,
      archiveWork.next,
    ),
    viewedCopies: viewedFiles,
    editRefusal: (file, named) => editRefusal(file, named),
    realPath: (link) => fs.promises.realpath(link),
    openFile: (file) => shell.openPath(file),
    trash: (file) => shell.trashItem(file),
    stock: stockOf,
    makeFolder: (folder) => fs.promises.mkdir(folder),
    renameItem: renameUnlessTaken,
    clipboardFiles: { write: writeClipboardFiles, read: readClipboardFiles },
    startDrag: async ([file, ...more]) => {
      if (file === undefined) {
        return;
      }
      const icon = await app
        .getFileIcon(file, { size: 'normal' })
        .catch(() => nativeImage.createEmpty());
      const window = windows.focusedWindow();
      if (window !== undefined && !window.isDestroyed()) {
        window.webContents.startDrag({ file, files: [file, ...more], icon });
      }
    },
    connectTransfer: transferProcess(path.join(dist, 'transferHost.js'), log),
    ...(contentReader !== undefined && { contentReader }),
    ...(sizeWalker !== undefined && { sizeWalker }),
    ...(searchWalker !== undefined && { searchWalker }),
    ...(patterns !== undefined && { patterns }),
    ...(viewFound !== undefined && { viewFound }),
    root: rootFolder(process.platform, process.env),
    home: os.homedir(),
    variable: pathVariable(process.env, process.platform),
    ...(windowsCom !== undefined && {
      knownFolder: (name: string) => windowsCom.knownFolder(name),
    }),
  });
}
