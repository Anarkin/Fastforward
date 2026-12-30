import type { Saving } from '../../../lib/main/fileSaving';
import type { DriveSpace } from '../shared/protocol';
import type { Page } from '../../../shell/main/toolContract';
import type { PatternSearch } from '../../../lib/main/patternSearch';
import type { Search } from '../../../lib/shared/searchOptions';
import type { Store } from '../../../lib/main/stateStore';
import type { Sentence } from '../../../lib/shared/sentences';
import type { TextEncoding } from '../../../components/encodings/shared/textEncodings';
import type { CommanderSettings } from '../shared/settings';
import type { Sorts } from '../shared/sorts';
import type { ColumnWidths } from '../shared/columnWidths';
import type { LocalFileSystem } from './fileSystem';
import type { WatchFolder } from '../../../lib/main/watch';
import type { WatchTree } from './watchTree';
import type { ContentReader } from './duplicates';
import type { ArchiveAccess } from './archives';
import type { ElevatedFileSystem } from './elevated';
import type { ConnectTransfer } from './transfers';
import type { SizeWalker } from './sizeWalk';
import type { SearchWalker } from './searchWalk';
import type { Thumbnails } from './thumbnailServing';
import type { Stock } from './originals';
import type { RenamePreset } from '../shared/changeFiles';
import type { ImagePreset } from '../shared/imagePlan';
import type { MediaMetadataAccess } from './mediaMetadata';
import type { BinAccess } from './binAccess';

export interface CommanderAccess {
  readonly fileSystem: () => Promise<LocalFileSystem>;
  readonly settings: () => CommanderSettings;
  readonly defaultColumns: () => ColumnWidths;
  readonly saveShowHidden: (shown: boolean) => Promise<void>;
  readonly saveColumns: (columns: ColumnWidths) => Promise<void>;
  readonly saveSorts: (sorts: Sorts) => Promise<void>;
  readonly saveBookmarks: (bookmarks: readonly string[]) => Promise<void>;
  readonly saveRenamePresets?: (
    presets: readonly RenamePreset[],
  ) => Promise<void>;
  readonly saveImagePresets?: (
    presets: readonly ImagePreset[],
  ) => Promise<void>;
  readonly saveFile?: (
    file: string,
    bytes: Uint8Array,
    saving?: Saving,
  ) => Promise<unknown>;
  readonly mediaMetadata?: MediaMetadataAccess;
  readonly store: Store;
  readonly thumbnails: Thumbnails;
  readonly streamed?: (file: string) => boolean | Promise<boolean>;
  readonly isRepository: (folder: string) => Promise<boolean>;
  readonly inRepository?: (folder: string) => Promise<boolean>;
  readonly initRepository?: (folder: string) => Promise<void>;
  readonly cloneInto?: (folder: string) => Promise<void>;
  readonly gitMissing?: () => boolean;
  readonly whenGitFound?: (found: () => void) => void;
  readonly stamp?: (folder: string) => Promise<string | undefined>;
  readonly watch: WatchFolder;
  readonly watchTree?: WatchTree;
  readonly fileIcon: (file: string) => Promise<Uint8Array>;
  readonly platform: NodeJS.Platform;
  readonly codePage: () => Promise<TextEncoding>;
  readonly editRefusal?: (
    file: string,
    named?: string,
  ) => Promise<Sentence | undefined>;
  readonly elevate?: () => Promise<ElevatedFileSystem | undefined>;
  readonly realPath: (link: string) => Promise<string>;
  readonly openFile?: (file: string) => Promise<string>;
  readonly trash?: (file: string) => Promise<void>;
  readonly binOff?: (folder: string) => Promise<boolean>;
  readonly bin?: BinAccess | undefined;
  readonly freeSpace?: (folder: string) => Promise<DriveSpace | undefined>;
  readonly stock?: (item: string) => Promise<Stock>;
  readonly makeFolder?: (folder: string) => Promise<void>;
  readonly renameItem?: (from: string, to: string) => Promise<void>;
  readonly startDrag?: (files: readonly string[]) => Promise<void>;
  readonly clipboardFiles?: {
    readonly write: (files: readonly string[]) => Promise<void>;
    readonly read: () => Promise<readonly string[]>;
  };
  readonly shellMenu?: (
    files: readonly string[],
    at: { readonly x: number; readonly y: number },
  ) => Promise<void>;
  readonly connectTransfer: ConnectTransfer;
  readonly archives?: ArchiveAccess;
  readonly viewedCopies?: string | undefined;
  readonly sizeWalker?:
    (SizeWalker & { readonly close?: () => void }) | undefined;
  readonly searchWalker?:
    (SearchWalker & { readonly close?: () => void }) | undefined;
  readonly patterns?: PatternSearch;
  readonly viewFound?: (
    page: Page,
    file: string,
    search: Search,
  ) => Promise<void>;
  readonly root: string;
  readonly home?: string;
  readonly variable?: (name: string) => string | undefined;
  readonly knownFolder?: (name: string) => Promise<string | undefined>;
  readonly contentReader?: ContentReader & { readonly close?: () => void };
}
