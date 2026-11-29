import type { Sentence } from '../../lib/shared/sentences';
import type { FileColor } from '../../lib/shared/fileColors';
import type { PathLooks } from '../../lib/shared/partLooks';
import type { PathFacts } from '../../lib/shared/pathFacts';
import type { FolderCommand } from '../../lib/shared/folderCommands';
import type { ImageView, TextView } from './views';
import type { NoticeTimes } from './notices';
import type { ToolId, ToolToHost, ToolToWebview } from './tools';

export type PathCommand =
  | FolderCommand
  | 'view'
  | 'edit'
  | 'canvas'
  | 'compare'
  | 'enterArchive'
  | 'systemMenu'
  | 'follow';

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

export interface ToolChoice {
  readonly tool: ToolId;
  readonly fits: boolean;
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

export type ToHost =
  | { readonly type: 'ready' }
  | { readonly type: 'selectTab'; readonly tab: string }
  | {
      readonly type: 'closeTab';
      readonly tab: string;
      readonly save?: true;
      readonly discard?: true;
    }
  | {
      readonly type: 'pinTab';
      readonly tab: string;
      readonly pinned: boolean;
    }
  | { readonly type: 'moveTab'; readonly tab: string; readonly index: number }
  | {
      readonly type: 'tearTab';
      readonly tab: string;
      readonly grabX: number;
      readonly grabY: number;
      readonly screenX: number;
      readonly screenY: number;
    }
  | {
      readonly type: 'dragTabTo';
      readonly screenX: number;
      readonly screenY: number;
    }
  | { readonly type: 'dropTab' }
  | { readonly type: 'cancelTabDrag' }
  | ({ readonly type: 'tabStrip' } & StripPlace)
  | { readonly type: 'visitIndex'; readonly index: number }
  | {
      readonly type: 'moveTabToWindow';
      readonly tab: string;
      readonly window?: string;
    }
  | { readonly type: 'preloadTab'; readonly tab: string }
  | { readonly type: 'keepView'; readonly tab: string; readonly view: string }
  | { readonly type: 'released'; readonly tab: string; readonly view: string }
  | { readonly type: 'setTextView'; readonly view: TextView }
  | { readonly type: 'setImageView'; readonly view: ImageView }
  | { readonly type: 'newTab'; readonly tool: ToolId }
  | { readonly type: 'newWindow' }
  | { readonly type: 'closeWindow'; readonly save?: true }
  | { readonly type: 'openWith'; readonly tool: ToolId | undefined }
  | { readonly type: 'openIn' }
  | { readonly type: 'copyText'; readonly text: string }
  | {
      readonly type: 'taskbarBadge';
      readonly tool?: ToolId;
      readonly png?: string;
    }
  | { readonly type: 'partLooks'; readonly paths: readonly string[] }
  | { readonly type: 'pathFacts'; readonly ask: number; readonly path: string }
  | {
      readonly type: 'pathCommand';
      readonly path: string;
      readonly command: PathCommand;
      readonly x?: number;
      readonly y?: number;
      readonly extended?: boolean;
    }
  | { readonly type: 'openSettings' }
  | { readonly type: 'openDefaultSettings' }
  | { readonly type: 'checkForUpdates' }
  | { readonly type: 'installUpdate' }
  | { readonly type: 'quit'; readonly save?: true; readonly discard?: true }
  | { readonly type: 'installTerminalCommand' }
  | { readonly type: 'gpu'; readonly drawing: boolean }
  | {
      readonly type: 'log';
      readonly level: 'info' | 'error';
      readonly message: string;
    }
  | ToolToHost;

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
      readonly type: 'chooseTool';
      readonly folders: readonly string[];
      readonly choices: readonly ToolChoice[];
      readonly picked: ToolId | undefined;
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
