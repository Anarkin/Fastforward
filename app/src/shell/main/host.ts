import type { PathLooks } from '../../lib/shared/partLooks';
import type { Sentence } from '../../lib/shared/sentences';
import type { AboutInfo, UpdateStatus } from '../shared/protocol';
import type { DragEvent } from './dragEvents';
import type { PathMenuHost } from './pathMenus';
import type { TaskbarBadge } from './taskbarBadge';

export type CommandState = 'installed' | 'missing' | 'outdated' | 'taken';

export type CommandInstall =
  | {
      readonly kind: 'installed';
      readonly path: string;
      readonly onPath: boolean;
    }
  | { readonly kind: 'alreadyInstalled'; readonly path: string }
  | { readonly kind: 'taken'; readonly path: string }
  | { readonly kind: 'notMoved' }
  | { readonly kind: 'cancelled' };

export interface ShellHost extends PathMenuHost {
  userSettingsFile(): Promise<string>;
  defaultSettingsFile(): Promise<string>;
  settingsProblems(): readonly Sentence[];
  stateProblems(): readonly Sentence[];
  checkForUpdates(): void;
  installUpdate(): void;
  quit(): void;
  cancelQuit?(): void;
  quitApp(): void;
  quitWithoutGpu(): void;
  updateStatus(): UpdateStatus;
  about(): AboutInfo;
  copyText(text: string): void;
  badgeTaskbar(window: string, badge: TaskbarBadge | undefined): void;
  canInstallCommand(): boolean;
  commandState(): Promise<CommandState>;
  installCommand(): Promise<CommandInstall>;
  openWindow(window: string, near: string | undefined): void;
  closeWindow(window: string): void;
  showWindow(window: string): void;
  tearsOff(): boolean;
  drag(window: string, event: DragEvent): void;
  partLooks(paths: readonly string[]): Promise<readonly PathLooks[]>;
}
