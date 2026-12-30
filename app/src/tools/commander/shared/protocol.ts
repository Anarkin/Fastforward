import { folderCommands } from '../../../lib/shared/folderCommands';
import { packFormats, packLevels, smallestVolume, zipCiphers } from './packing';
import { fileSearchSchema, type SearchProgress } from './search';
import { maxColumnWidth, type ColumnWidths } from './columnWidths';
import type { FileColor } from '../../../lib/shared/fileColors';
import { sortColumns, type Sorts } from './sorts';
import { clashAnswers, type TransferView } from './transfers';
import {
  bytes,
  count,
  flag,
  list,
  literal,
  oneOf,
  optional,
  record,
  tagged,
  text,
  typed,
  type Decoded,
  type Infer,
  type Schema,
} from '../../../lib/shared/schema';
import { maxDroppedIcons } from './icons';
import { sides, type Side } from './sides';
import {
  changeTabSchema,
  dateActionSchema,
  dateTargetsSchema,
  flagChangesSchema,
  renameConfigSchema,
  renamePairsSchema,
  renamePresetSchema,
  type ChangeFileInfo,
  type ChangeProgress,
  type ChangeTab,
  type RenameConfig,
  type RenamePair,
  type RenamePreset,
} from './changeFiles';
import {
  imageConfigSchema,
  imagePresetSchema,
  type ImageConfig,
  type ImageOutputMime,
  type ImagePreset,
} from './imagePlan';
import type { MediaInfo } from './mediaTypes';
import type { BinSummary } from './bin';

export const viewVersion = 1;

const sideSchema = oneOf(sides);

const comparedFileSchema = record({
  side: sideSchema,
  folder: text(),
  name: text(),
});

export type ComparedFile = Infer<typeof comparedFileSchema>;

const comparedFilesList = list(comparedFileSchema, { max: 2, whole: true });

const comparedFilesSchema: Schema<
  readonly [ComparedFile, ComparedFile] | readonly [ComparedFile] | readonly []
> = {
  decode: (value) => {
    const items = comparedFilesList.decode(value);
    if (items === undefined) {
      return undefined;
    }
    const [first, second] = items;
    if (first === undefined) {
      return [];
    }
    return second === undefined ? [first] : [first, second];
  },
  encode: (value) => comparedFilesList.encode(value),
};

const namesSchema = list(text(), { whole: true });
const existingChoices = ['replace', 'skip'] as const;
const stepChoices = [-1, 1] as const;
const integerSchema = count({ integer: true });

const columnWidthSchema = count({
  min: 1,
  max: maxColumnWidth,
  integer: true,
});

const columnWidthsSchema = record({
  extension: columnWidthSchema,
  size: columnWidthSchema,
  date: columnWidthSchema,
});

const sortSchema = record({
  column: oneOf(sortColumns),
  descending: flag(),
  groupByColor: flag(),
});

const paneFileFields = {
  tab: text(),
  side: sideSchema,
  folder: text(),
  name: text(),
} as const;

const paneFields = {
  tab: text(),
  side: sideSchema,
} as const;

export interface Entry {
  readonly name: string;
  readonly folder: boolean;
  readonly link: boolean;
  readonly hidden: boolean;
  readonly size: number | undefined;
  readonly modified: number | undefined;
  readonly online?: true;
  readonly executable?: true;
  readonly counting?: true;
  readonly unreadFolders?: number;
}

export interface FlatFolder {
  readonly under: string;
  readonly entries: readonly Entry[];
}

export interface FlatProgress {
  readonly reading: boolean;
  readonly stopped: boolean;
  readonly folders: number;
  readonly failed: number;
}

export const parentFolder = '..';

export const maxImageRenderErrorLength = 1024;

export const commanderToHostDecoder = tagged(
  'type',
  typed('editFile', paneFileFields),
  typed('open', paneFileFields),
  typed('drive', { ...paneFields, drive: text() }),
  typed('listDrives', {}),
  typed('compare', { tab: text(), files: comparedFilesSchema }),
  typed('view', paneFileFields),
  typed('drawCanvas', paneFileFields),
  typed('openHttp', paneFileFields),
  typed('openPaint', paneFileFields),
  typed('shellMenu', {
    ...paneFields,
    folder: text(),
    names: namesSchema,
    x: count(),
    y: count(),
  }),
  typed('delete', {
    ...paneFields,
    folder: text(),
    names: namesSchema,
    permanently: flag(),
  }),
  typed('askEmptyBin', { tab: text() }),
  typed('emptyBin', { ask: integerSchema, confirm: flag() }),
  typed('transfer', {
    ...paneFields,
    folder: text(),
    names: namesSchema,
    target: text(),
    move: flag(),
    existing: optional(oneOf(existingChoices)),
  }),
  typed('answerClash', {
    transfer: integerSchema,
    asked: integerSchema,
    answer: oneOf(clashAnswers),
    all: flag(),
  }),
  typed('newFolder', paneFileFields),
  typed('newFile', paneFileFields),
  typed('testArchives', {
    ...paneFields,
    folder: text(),
    names: namesSchema,
  }),
  typed('pack', {
    ...paneFields,
    folder: text(),
    names: namesSchema,
    archive: text(),
    format: oneOf(packFormats),
    level: oneOf(packLevels),
    password: optional(text()),
    encryptNames: optional(flag()),
    zipCipher: optional(oneOf(zipCiphers)),
    volumeBytes: optional(count({ min: smallestVolume, integer: true })),
    test: optional(flag()),
    replace: optional(flag()),
  }),
  typed('rename', { ...paneFileFields, to: text() }),
  typed('copyAs', { ...paneFileFields, target: text(), to: text() }),
  typed('copyToClipboard', {
    ...paneFields,
    folder: text(),
    names: namesSchema,
  }),
  typed('drag', { ...paneFields, folder: text(), names: namesSchema }),
  typed('paste', { ...paneFields, folder: text() }),
  typed('stopTransfer', { transfer: integerSchema }),
  typed('hideTransfer', { transfer: integerSchema }),
  typed('reread', paneFields),
  typed('flat', { ...paneFields, flat: flag() }),
  typed('search', { ...paneFields, folder: text(), search: fileSearchSchema }),
  typed('stopReading', paneFields),
  typed('countSizes', {
    ...paneFields,
    folder: text(),
    names: namesSchema,
  }),
  typed('elevate', paneFields),
  typed('openRepository', paneFileFields),
  typed('folderCommand', {
    ...paneFields,
    folder: text(),
    name: optional(text()),
    command: oneOf(folderCommands),
  }),
  typed('password', { ask: integerSchema, password: optional(text()) }),
  typed('updateArchive', { ask: integerSchema, update: flag() }),
  typed('enterArchive', paneFileFields),
  typed('openOnSide', {
    tab: text(),
    from: sideSchema,
    side: sideSchema,
    folder: text(),
    name: text(),
  }),
  typed('step', { ...paneFields, step: oneOf(stepChoices) }),
  typed('activate', paneFields),
  typed('columns', { columns: columnWidthsSchema }),
  typed('sort', { side: sideSchema, sort: sortSchema }),
  typed('saveThumbnail', {
    ...paneFileFields,
    size: count({ min: 0 }),
    modified: count(),
    box: count(),
    pixelRatio: count(),
    bytes: bytes(),
  }),
  typed('showHidden', { shown: flag() }),
  typed('addBookmark', { ...paneFields, folder: text() }),
  typed('removeBookmark', { folder: text() }),
  typed('goToBookmark', { ...paneFields, folder: text() }),
  typed('goTo', { ...paneFields, folder: text(), to: text() }),
  typed('duplicates', { ...paneFields, duplicates: flag() }),
  typed('dropIcons', {
    tickets: list(text(), { max: maxDroppedIcons, whole: true }),
  }),
  typed('openChangeFiles', {
    ...paneFields,
    folder: text(),
    names: namesSchema,
    initialTab: changeTabSchema,
  }),
  typed('closeChangeFiles', { tab: text() }),
  typed('applyChangeRename', {
    tab: text(),
    pairs: renamePairsSchema,
    config: renameConfigSchema,
  }),
  typed('undoChangeRename', { tab: text() }),
  typed('applyChangeDates', {
    tab: text(),
    relatives: namesSchema,
    targets: dateTargetsSchema,
    action: dateActionSchema,
    offsetMinutes: count({ integer: true, min: -840, max: 840 }),
  }),
  typed('applyChangeAttributes', {
    tab: text(),
    relatives: namesSchema,
    changes: flagChangesSchema,
  }),
  typed('applyChangeImages', {
    tab: text(),
    relatives: namesSchema,
    config: imageConfigSchema,
  }),
  typed('changeImageRendered', {
    tab: text(),
    requestId: text({ max: 120 }),
    ok: flag(),
    bytes: optional(bytes()),
    width: optional(count({ integer: true, min: 1 })),
    height: optional(count({ integer: true, min: 1 })),
    error: optional(text({ max: maxImageRenderErrorLength })),
  }),
  typed('stopChangeFiles', { tab: text() }),
  typed('saveRenamePreset', { preset: renamePresetSchema }),
  typed('removeRenamePreset', { name: text({ max: 120 }) }),
  typed('saveImagePreset', { preset: imagePresetSchema }),
  typed('removeImagePreset', { name: text({ max: 120 }) }),
);

export type CommanderToHost = Decoded<typeof commanderToHostDecoder>;

const commanderDropSchema = record(
  {
    type: literal('drop'),
    tab: text(),
    side: sideSchema,
    folder: text(),
    into: optional(text()),
    move: flag(),
  },
  { rejectInvalidOptional: true },
);

export type CommanderDrop = Infer<typeof commanderDropSchema>;

export function isDrop(message: unknown): message is CommanderDrop {
  return commanderDropSchema.decode(message) !== undefined;
}

export interface DriveSpace {
  readonly free: number;
  readonly total: number;
}

export type CommanderToWebview =
  | {
      readonly type: 'settings';
      readonly showHidden: boolean;
      readonly sort: Sorts;
      readonly columns: ColumnWidths;
      readonly defaultColumns: ColumnWidths;
      readonly canElevate: boolean;
      readonly platform: string;
      readonly thumbnailSize: number;
      readonly fileColors: readonly FileColor[];
      readonly bookmarks: readonly string[];
      readonly renamePresets: readonly RenamePreset[];
      readonly imagePresets: readonly ImagePreset[];
      readonly gitMissing?: true;
    }
  | { readonly type: 'drives'; readonly drives: readonly string[] }
  | { readonly type: 'transfer'; readonly view: TransferView | undefined }
  | {
      readonly type: 'show';
      readonly tab: string;
    }
  | { readonly type: 'hide' }
  | { readonly type: 'closed'; readonly tab: string }
  | {
      readonly type: 'noAccess';
      readonly tab: string;
      readonly side: Side;
      readonly folder: string;
      readonly asAdministrator: boolean;
    }
  | {
      readonly type: 'listing';
      readonly tab: string;
      readonly side: Side;
      readonly folder: string;
      readonly hidden: readonly boolean[];
      readonly entries: readonly Entry[];
      readonly parent: boolean;
      readonly back: boolean;
      readonly forward: boolean;
      readonly elevated: boolean;
      readonly binOff?: true;
      readonly archive?: string;
      readonly selected: string | undefined;
      readonly flat?: number;
      readonly search?: number;
      readonly duplicates?: number;
    }
  | {
      readonly type: 'freeSpace';
      readonly tab: string;
      readonly side: Side;
      readonly folder: string;
      readonly space: DriveSpace | undefined;
    }
  | {
      readonly type: 'duplicateGroups';
      readonly tab: string;
      readonly side: Side;
      readonly folder: string;
      readonly look: number;
      readonly groups: readonly (readonly string[])[];
      readonly reading: boolean;
    }
  | {
      readonly type: 'folderSizes';
      readonly tab: string;
      readonly side: Side;
      readonly folder: string;
      readonly entries: readonly Entry[];
    }
  | {
      readonly type: 'flatFiles';
      readonly tab: string;
      readonly side: Side;
      readonly folder: string;
      readonly walk: number;
      readonly folders: readonly FlatFolder[];
      readonly progress: FlatProgress;
    }
  | {
      readonly type: 'searchFiles';
      readonly tab: string;
      readonly side: Side;
      readonly folder: string;
      readonly walk: number;
      readonly folders: readonly FlatFolder[];
      readonly progress: SearchProgress;
    }
  | {
      readonly type: 'askPassword';
      readonly ask: number;
      readonly name: string;
      readonly wrong: boolean;
    }
  | {
      readonly type: 'cancelPassword';
      readonly ask: number;
    }
  | {
      readonly type: 'askUpdate';
      readonly ask: number;
      readonly name: string;
      readonly archive: string;
    }
  | {
      readonly type: 'cancelUpdate';
      readonly ask: number;
    }
  | {
      readonly type: 'askEmptyBin';
      readonly ask: number;
      readonly summary: BinSummary;
    }
  | {
      readonly type: 'cancelEmptyBin';
      readonly ask: number;
    }
  | {
      readonly type: 'askExisting';
      readonly tab: string;
      readonly side: Side;
      readonly folder: string;
      readonly names: readonly string[];
      readonly target: string;
      readonly move: boolean;
      readonly existing: readonly string[];
    }
  | {
      readonly type: 'reading';
      readonly tab: string;
      readonly side: Side;
      readonly reading: boolean;
    }
  | {
      readonly type: 'repositories';
      readonly tab: string;
      readonly side: Side;
      readonly folder: string;
      readonly names: readonly string[];
      readonly inRepository?: true;
    }
  | {
      readonly type: 'changeFilesOpened';
      readonly tab: string;
      readonly side: Side;
      readonly folder: string;
      readonly initialTab: ChangeTab;
      readonly items: readonly ChangeFileInfo[];
      readonly existingRelatives?: readonly string[];
      readonly recent: readonly RenameConfig[];
      readonly recentImages?: readonly ImageConfig[];
      readonly lastImageConfig?: ImageConfig | undefined;
      readonly canUndo: boolean;
      readonly mediaLoading: boolean;
      readonly progress?: ChangeProgress | undefined;
      readonly restore?: true;
    }
  | {
      readonly type: 'changeFilesMedia';
      readonly tab: string;
      readonly media: Readonly<Record<string, MediaInfo>>;
    }
  | {
      readonly type: 'changeFilesUpdated';
      readonly tab: string;
      readonly items: readonly ChangeFileInfo[];
      readonly existingRelatives?: readonly string[];
      readonly recent: readonly RenameConfig[];
      readonly recentImages?: readonly ImageConfig[];
      readonly lastImageConfig?: ImageConfig | undefined;
      readonly canUndo: boolean;
      readonly renamed?: readonly RenamePair[];
    }
  | {
      readonly type: 'changeFilesProgress';
      readonly tab: string;
      readonly progress: ChangeProgress | undefined;
    }
  | {
      readonly type: 'changeImageRenderRequest';
      readonly tab: string;
      readonly requestId: string;
      readonly url: string;
      readonly expectedSourceWidth: number;
      readonly expectedSourceHeight: number;
      readonly sourceOrientation?: number | undefined;
      readonly targetWidth: number;
      readonly targetHeight: number;
      readonly mimeType: ImageOutputMime;
      readonly quality?: number | undefined;
    }
  | {
      readonly type: 'changeFilesClosed';
      readonly tab: string;
    };

export type CommanderToWebviewOf<T extends CommanderToWebview['type']> =
  Extract<CommanderToWebview, { readonly type: T }>;
