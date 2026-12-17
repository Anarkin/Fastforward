import type { ToWebview, ToWebviewOf } from '../shared/protocol';
import type {
  BackgroundToolId,
  ToolId,
  ToWebviewOfTool,
} from '../shared/tools';
import type { Compared, FileVersion, SavedTab } from './savedTabs';

export interface Page {
  post(message: ToWebview): void;
  readonly disposed: boolean;
}

export type Tab = SavedTab;

interface TabSides {
  readonly left: string;
  readonly right: string;
}

export interface TabName {
  readonly name: string;
  readonly folder?: string;
  readonly folderNamed?: true;
  readonly sides?: TabSides;
  readonly unsaved?: true;
}

export type Notice = Omit<ToWebviewOf<'notice'>, 'type'>;

export interface ShownTab {
  readonly page: Page | undefined;
  readonly tab: Tab;
}

export interface ShellAccess {
  page(): Page | undefined;
  openingPage?(): Page;
  pages(): readonly Page[];
  current(page: Page): Page | undefined;
  tabs(): readonly Tab[];
  shows(tool: ToolId, file: string): boolean;
  tabsOf(page: Page): readonly Tab[];
  active(page: Page): Tab | undefined;
  holds(page: Page, tab: string): boolean;
  releasing?(page: Page, tab: string): boolean;
  shown(): readonly ShownTab[];
  open(
    page: Page,
    tool: ToolId,
    roots: readonly (string | undefined)[],
    reuse: boolean,
  ): Promise<void>;
  openView(page: Page, file: string, version?: FileVersion): Promise<void>;
  openEdit(page: Page, file: string): Promise<void>;
  openCompare(page: Page, compare: Compared): Promise<void>;
  openFolders(
    page: Page,
    tool: ToolId,
    folders: readonly string[],
  ): Promise<void>;
  setRoot(tab: string, root: string): void;
  setVersion(tab: string, root: string, version: FileVersion | undefined): void;
  setCompare(tab: string, compare: Compared): void;
  visited(folder: string): void;
  recentFolders(): number;
  postTabs(page: Page): void;
  notice(page: Page | undefined, notice: Notice): void;
  track<T>(work: Promise<T>): Promise<T>;
  idle(): Promise<void>;
}

export interface ToolUnsaved {
  has(tab: Tab): boolean;
  save(page: Page, tab: Tab): Promise<boolean>;
  discardAll(): void;
  discard(tab: Tab): void;
}

export interface Tool {
  readonly viewVersion: number;
  attach(shell: ShellAccess): void;
  ready(page: Page): void;
  show(page: Page, tab: Tab): Promise<void>;
  shows(page: Page, tab: Tab): boolean;
  hide(page: Page): void;
  preload(page: Page, tab: Tab): Promise<void>;
  closed(page: Page, tab: Tab): void;
  receive(page: Page, message: unknown): Promise<void>;
  dropped?(page: Page, files: unknown, message: unknown): Promise<void>;
  refreshShown(page: Page): Promise<void>;
  names(tabs: readonly Tab[]): ReadonlyMap<string, TabName>;
  pathOf(tab: Tab): string | undefined;
  pathsOf?(tab: Tab): readonly string[];
  visited(folder: string): void;
  open(page: Page, folders: readonly string[]): Promise<void>;
  newTab(page: Page): Promise<void>;
  reloadSettings(): void;
  quitNote?(): string | undefined;
  quitWaits?(): Promise<void>;
  readonly unsaved?: ToolUnsaved;
  quit(): void;
}

export type Tools = Readonly<Record<ToolId, Tool>>;

interface BackgroundNoticeOptions {
  readonly duringReload?: boolean;
}

export interface BackgroundShellAccess {
  notice(notice: Notice, options?: BackgroundNoticeOptions): void;
  openView?(file: string): Promise<void>;
}

export interface BackgroundTool {
  attach(shell: BackgroundShellAccess): void;
  start(): void;
  reloadSettings(reloading?: boolean): void;
  quitNote?(): string | undefined;
  quitWaits?(): Promise<void>;
  quit(): void;
}

export type BackgroundTools = Readonly<
  Record<BackgroundToolId, BackgroundTool>
>;

export const unattachedBackgroundShell: BackgroundShellAccess = {
  notice: () => undefined,
};

type ToolPoster = {
  readonly [K in ToolId]: (page: Page, message: ToWebviewOfTool<K>) => void;
};

export const postTool: ToolPoster = {
  terminal: (page, message) =>
    page.post({ type: 'tool', tool: 'terminal', message }),
  commander: (page, message) =>
    page.post({ type: 'tool', tool: 'commander', message }),
  git: (page, message) => page.post({ type: 'tool', tool: 'git', message }),
  viewer: (page, message) =>
    page.post({ type: 'tool', tool: 'viewer', message }),
  editor: (page, message) =>
    page.post({ type: 'tool', tool: 'editor', message }),
  canvas: (page, message) =>
    page.post({ type: 'tool', tool: 'canvas', message }),
  http: (page, message) => page.post({ type: 'tool', tool: 'http', message }),
  paint: (page, message) => page.post({ type: 'tool', tool: 'paint', message }),
  diff: (page, message) => page.post({ type: 'tool', tool: 'diff', message }),
  settings: (page, message) =>
    page.post({ type: 'tool', tool: 'settings', message }),
};

export const unattachedShell: ShellAccess = {
  page: () => undefined,
  pages: () => [],
  current: () => undefined,
  tabs: () => [],
  shows: () => false,
  tabsOf: () => [],
  active: () => undefined,
  holds: () => false,
  releasing: () => false,
  shown: () => [],
  open: () => Promise.resolve(),
  openView: () => Promise.resolve(),
  openEdit: () => Promise.resolve(),
  openCompare: () => Promise.resolve(),
  openFolders: () => Promise.resolve(),
  setRoot: () => undefined,
  setVersion: () => undefined,
  setCompare: () => undefined,
  visited: () => undefined,
  recentFolders: () => 0,
  postTabs: () => undefined,
  notice: () => undefined,
  track: (work) => work,
  idle: () => Promise.resolve(),
};
