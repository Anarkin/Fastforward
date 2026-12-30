import { settingLeaves, type Settings } from '../shell/main/settings';
import { same, valueAt } from '../shell/main/settingsPaths';

export const takenLive: readonly string[] = [
  'tabs.recentFolders',
  'windows.openingAnimation',
  'theme',
  'dateFormat',
  'saveFolder',
  'scrolling.wheelRows',
  'scrolling.smooth',
  'scrolling.smoothSnap',
  'tooltips.delayMilliseconds',
  'tooltips.characterDelayMilliseconds',
  'notices.info.leastSeconds',
  'notices.info.mostSeconds',
  'notices.error.leastSeconds',
  'notices.error.mostSeconds',
  'text.wordWrap',
  'text.showWhitespace',
  'text.highlightSyntax',
  'text.highlightOccurrences',
  'tools.awake.enabled',
  'tools.capture.enabled',
  'tools.capture.shortcut',
  'tools.sizer.enabled',
  'tools.sizer.shortcut',
  'tools.sizer.showSizeOnResize',
  'tools.sizer.unit',
  'tools.sizer.sizes',
  'tools.terminal.shell',
  'tools.terminal.shellArgs',
  'tools.commander.showHidden',
  'tools.commander.sort.left.column',
  'tools.commander.sort.left.descending',
  'tools.commander.sort.left.groupByColor',
  'tools.commander.sort.right.column',
  'tools.commander.sort.right.descending',
  'tools.commander.sort.right.groupByColor',
  'tools.commander.columns.extension',
  'tools.commander.columns.size',
  'tools.commander.columns.date',
  'tools.commander.thumbnailCacheMegabytes',
  'tools.commander.bookmarks',
  'tools.commander.renamePresets',
  'tools.commander.imagePresets',
  'tools.git.keepGitRunning',
  'tools.viewer.realSize',
  'tools.diff.diffLayout',
  'tools.diff.ignoreWhitespace',
  'tools.diff.showEntireFile',
  'tools.editor.closeBrackets',
  'tools.canvas.showGrid',
  'tools.http.followRedirects',
  'tools.http.verifyTls',
  'tools.http.timeoutSeconds',
  'tools.paint.realSize',
];

const live = new Set(takenLive);

export function needsReload(before: Settings, after: Settings): boolean {
  return settingLeaves(after).some(
    ({ keys }) =>
      !live.has(keys.join('.')) &&
      !same(valueAt(before, keys), valueAt(after, keys)),
  );
}

export interface SettingsPages {
  readonly tell: (after: Settings, reloading: boolean) => void;
  readonly reload: () => void;
  readonly held?: () => boolean;
}

const restBeforeReload = 500;

export class AppliedSettings {
  private reloading: NodeJS.Timeout | undefined;
  private stopped = false;

  constructor(
    private readonly pages: SettingsPages,
    private readonly rest = restBeforeReload,
  ) {}

  applied(before: Settings, after: Settings): void {
    if (this.stopped) {
      return;
    }
    const reloading =
      this.reloading !== undefined || needsReload(before, after);
    this.pages.tell(after, reloading);
    if (reloading) {
      this.reloadAfterRest();
    }
  }

  typing(): void {
    if (!this.stopped && this.reloading !== undefined) {
      this.reloadAfterRest();
    }
  }

  reload(): void {
    if (this.stopped) {
      return;
    }
    if (this.pages.held?.() === true) {
      this.reloadAfterRest();
      return;
    }
    clearTimeout(this.reloading);
    this.reloading = undefined;
    this.pages.reload();
  }

  stop(): void {
    this.stopped = true;
    clearTimeout(this.reloading);
    this.reloading = undefined;
  }

  private reloadAfterRest(): void {
    if (this.stopped) {
      return;
    }
    clearTimeout(this.reloading);
    this.reloading = setTimeout(() => {
      if (this.stopped) {
        this.reloading = undefined;
        return;
      }
      if (this.pages.held?.() === true) {
        this.reloadAfterRest();
        return;
      }
      this.reloading = undefined;
      this.pages.reload();
    }, this.rest);
  }
}
