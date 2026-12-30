import type { Sentence } from '../../lib/shared/sentences';
import type { FileColor } from '../../lib/shared/fileColors';
import { lookedPathsSchema, type PathLooks } from '../../lib/shared/partLooks';
import type { PathFacts } from '../../lib/shared/pathFacts';
import { folderCommands } from '../../lib/shared/folderCommands';
import {
  count,
  flag,
  literal,
  oneOf,
  optional,
  tagged,
  text,
  typed,
  type Decoded,
  type Schema,
} from '../../lib/shared/schema';
import {
  imageViewSchema,
  textViewSchema,
  type ImageView,
  type TextView,
} from './views';
import type { NoticeTimes } from './notices';
import {
  tools,
  type ToolId,
  type ToolToHost,
  type ToolToWebview,
} from './tools';

const pathCommands = [
  ...folderCommands,
  'view',
  'edit',
  'canvas',
  'http',
  'paint',
  'compare',
  'enterArchive',
  'systemMenu',
  'follow',
] as const;

export type PathCommand = (typeof pathCommands)[number];

export const maxViewChars = 1024 * 1024;

export interface TabInfo {
  readonly id: string;
  readonly tool: ToolId;
  readonly name: string;
  readonly folder?: string;
  readonly folderNamed?: true;
  readonly root?: string;
  readonly compared?: { readonly old: string; readonly new: string };
  readonly sides?: { readonly left: string; readonly right: string };
  readonly unsaved?: true;
  readonly pinned?: true;
}

export interface WindowInfo {
  readonly id: string;
  readonly name: string;
}

export interface TabVisit {
  readonly tab: TabInfo;
  readonly x: number;
  readonly grabX: number;
}

export interface StripPlace {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
  readonly firstTabLeft: number;
  readonly tabTop: number;
  readonly tabs: number;
}

export type Elevation = 'administrator' | 'root';

export interface AboutInfo {
  readonly version: string;
  readonly development: boolean;
  readonly git?: string;
  readonly system: string;
  readonly elevated?: Elevation;
}

export type UpdateStatus =
  | { readonly kind: 'idle' }
  | { readonly kind: 'checking' }
  | { readonly kind: 'upToDate' }
  | {
      readonly kind: 'downloading';
      readonly version: string;
      readonly percent: number;
    }
  | { readonly kind: 'ready'; readonly version: string }
  | { readonly kind: 'available'; readonly version: string }
  | { readonly kind: 'failed' };

const moveIndex: Schema<number> = {
  decode: (value) => (typeof value === 'number' ? value : undefined),
  encode: (value) => (Number.isFinite(value) ? value : undefined),
};

const toolIdSchema = oneOf(tools);
const logLevels = ['info', 'error'] as const;

export const shellToHostDecoder = tagged(
  'type',
  typed('ready', {}),
  typed('selectTab', { tab: text() }),
  typed('closeTab', {
    tab: text(),
    save: optional(literal(true)),
    discard: optional(literal(true)),
  }),
  typed('pinTab', { tab: text(), pinned: flag() }),
  typed('moveTab', { tab: text(), index: moveIndex }),
  typed('tearTab', {
    tab: text(),
    grabX: count(),
    grabY: count(),
    screenX: count(),
    screenY: count(),
  }),
  typed('dragTabTo', { screenX: count(), screenY: count() }),
  typed('dropTab', {}),
  typed('cancelTabDrag', {}),
  typed('tabStrip', {
    left: count(),
    right: count(),
    top: count(),
    bottom: count(),
    firstTabLeft: count(),
    tabTop: count(),
    tabs: count({ min: 0, integer: true }),
  }),
  typed('visitIndex', { index: count({ min: 0, integer: true }) }),
  typed('moveTabToWindow', { tab: text(), window: optional(text()) }),
  typed('preloadTab', { tab: text() }),
  typed('keepView', { tab: text(), view: text() }),
  typed('released', { tab: text(), view: text() }),
  typed('setTextView', { view: textViewSchema }),
  typed('setImageView', { view: imageViewSchema }),
  typed('newTab', { tool: toolIdSchema }),
  typed('newWindow', {}),
  typed('closeWindow', { save: optional(literal(true)) }),
  typed('cancelCloseWindow', {}),
  typed('openWith', {}),
  typed('openIn', { path: optional(text()) }),
  typed('copyText', { text: text() }),
  typed('taskbarBadge', {
    tool: optional(toolIdSchema),
    png: optional(text()),
  }),
  typed('partLooks', { paths: lookedPathsSchema }),
  typed('pathFacts', { ask: count({ integer: true }), path: text() }),
  typed('pathCommand', {
    path: text(),
    command: oneOf(pathCommands),
    x: optional(count()),
    y: optional(count()),
  }),
  typed('openSettings', {}),
  typed('openSetting', { path: text() }),
  typed('openDefaultSettings', {}),
  typed('checkForUpdates', {}),
  typed('installUpdate', {}),
  typed('quit', {
    save: optional(literal(true)),
    discard: optional(literal(true)),
  }),
  typed('cancelQuit', {}),
  typed('quitApp', {}),
  typed('installTerminalCommand', {}),
  typed('gpu', { drawing: flag() }),
  typed('log', { level: oneOf(logLevels), message: text() }),
);

export type ShellToHost = Decoded<typeof shellToHostDecoder>;

export type ToHost = ShellToHost | ToolToHost;

export type ToWebview =
  | {
      readonly type: 'tabs';
      readonly tabs: readonly TabInfo[];
      readonly active: string | undefined;
    }
  | { readonly type: 'windows'; readonly windows: readonly WindowInfo[] }
  | { readonly type: 'tabVisit'; readonly visit?: TabVisit }
  | { readonly type: 'view'; readonly tab: string; readonly view: string }
  | { readonly type: 'release'; readonly tab: string }
  | { readonly type: 'tearsOff'; readonly allowed: boolean }
  | { readonly type: 'dateFormat'; readonly format: string }
  | { readonly type: 'fileColors'; readonly groups: readonly FileColor[] }
  | { readonly type: 'partLooks'; readonly looks: readonly PathLooks[] }
  | {
      readonly type: 'pathFacts';
      readonly ask: number;
      readonly facts: PathFacts;
    }
  | {
      readonly type: 'scrolling';
      readonly wheelRows: number;
      readonly smooth: boolean;
      readonly smoothSnap: boolean;
    }
  | {
      readonly type: 'hints';
      readonly tipDelay: number;
      readonly characterTipDelay: number;
      readonly noticeTimes: NoticeTimes;
    }
  | { readonly type: 'textView'; readonly view: TextView }
  | { readonly type: 'imageView'; readonly view: ImageView }
  | { readonly type: 'captureShortcut'; readonly shortcut: string }
  | { readonly type: 'sizerShortcut'; readonly shortcut: string }
  | { readonly type: 'update'; readonly status: UpdateStatus }
  | ({ readonly type: 'about' } & AboutInfo)
  | { readonly type: 'terminalCommand'; readonly installable: boolean }
  | {
      readonly type: 'confirmQuit';
      readonly note?: string;
      readonly unsaved?: readonly string[];
    }
  | {
      readonly type: 'confirmCloseWindow';
      readonly unsaved?: readonly string[];
    }
  | { readonly type: 'confirmCloseTab'; readonly tab: string }
  | {
      readonly type: 'openWith';
      readonly path: string;
      readonly facts: PathFacts;
    }
  | {
      readonly type: 'notice';
      readonly level: 'info' | 'error';
      readonly message: Sentence;
    }
  | ToolToWebview;

export type ToWebviewOf<T extends ToWebview['type']> = Extract<
  ToWebview,
  { readonly type: T }
>;
