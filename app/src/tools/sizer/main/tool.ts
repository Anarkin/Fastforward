import {
  ShortcutBinding,
  type GlobalHotkey,
} from '../../../lib/main/globalHotkey';
import type { Log } from '../../../lib/main/log';
import { messageOf } from '../../../lib/shared/errors';
import type { Box, Size } from '../../../lib/shared/geometry';
import { plainOf } from '../../../lib/shared/sentences';
import { strings } from '../../../lib/shared/strings';
import {
  unattachedBackgroundShell,
  type BackgroundShellAccess,
  type BackgroundTool,
} from '../../../shell/main/toolContract';
import { presetTargetMetrics, type WindowMetrics } from '../shared/geometry';
import type {
  SizerPillUpdate,
  SizerPopupInit,
  SizerPopupPreset,
} from '../shared/protocol';
import {
  parseSizeList,
  type ParsedSize,
  type SizerSettings,
  type SizerUnit,
} from '../shared/settings';

export interface WindowTarget {
  readonly id: string;
  readonly title: string;
  readonly physical: Size;
  readonly logical: Size;
  readonly scaleFactor: number;
  readonly workAreaPhysical: Box;
  readonly workAreaLogical: Box;
  readonly fullScreen?: boolean;
}

export type ResizeEvent =
  | {
      readonly kind: 'resize';
      readonly physical: Size;
      readonly logical: Size;
      readonly scaleFactor: number;
      readonly anchorBox: Box;
      readonly workArea: Box;
    }
  | { readonly kind: 'end' };

export type ResizeResult = 'ok' | 'elevated' | 'fullScreen' | 'gone' | 'failed';

export interface SizerPlatform {
  readonly activeWindow: () => Promise<WindowTarget | undefined>;
  readonly focusWindow: (id: string) => Promise<boolean>;
  readonly resizeWindow: (
    id: string,
    target: WindowMetrics,
    unit: SizerUnit,
  ) => Promise<ResizeResult>;
  readonly startResizeWatch: (
    onEvent: (event: ResizeEvent) => void,
  ) => () => void;
  readonly hasPermission?: () => boolean;
  readonly requestPermission?: () => boolean;
}

export interface PopupHandlers {
  readonly onChoose: (index: number) => void;
  readonly onChangeUnit: (unit: SizerUnit) => void;
  readonly onCancel: (restoreFocus: boolean) => void;
}

export interface SizerOverlay {
  readonly showPopup: (
    data: SizerPopupInit,
    handlers: PopupHandlers,
  ) => Promise<boolean>;
  readonly updatePopup: (data: SizerPopupInit) => void;
  readonly hidePopup: () => void;
  readonly showPill: (
    data: SizerPillUpdate,
    anchorBox: Box,
    workArea: Box,
  ) => void;
  readonly hidePill: () => void;
  readonly close: () => void;
}

export interface SizerAccess {
  readonly settings: () => SizerSettings;
  readonly saveUnit: (unit: SizerUnit) => Promise<void>;
  readonly hotkey: GlobalHotkey | undefined;
  readonly defaultShortcut?: string;
  readonly platform: SizerPlatform | undefined;
  readonly overlay: SizerOverlay | undefined;
  readonly onReloadSettings?: () => void;
  readonly onQuit?: () => void;
  readonly log: Pick<Log, 'info' | 'warn'>;
}

interface ActivePopup {
  readonly id: number;
  readonly target: WindowTarget;
  readonly presets: readonly ParsedSize[];
  readonly unit: SizerUnit;
  readonly shown: boolean;
}

function popupInitOf(
  target: WindowTarget,
  presets: readonly ParsedSize[],
  unit: SizerUnit,
): SizerPopupInit {
  const workArea =
    unit === 'logical' ? target.workAreaLogical : target.workAreaPhysical;
  const items: SizerPopupPreset[] = presets.map((preset, index) => {
    const resolved = presetTargetMetrics(preset, unit, target.scaleFactor);
    return {
      index,
      physical: resolved.physical,
      logical: resolved.logical,
      fitsWorkArea:
        preset.width <= workArea.width && preset.height <= workArea.height,
    };
  });
  return {
    targetTitle: target.title,
    physical: target.physical,
    logical: target.logical,
    scaleFactor: target.scaleFactor,
    unit,
    presets: items,
  };
}

export class SizerTool implements BackgroundTool {
  private shell: BackgroundShellAccess = unattachedBackgroundShell;
  private started = false;
  private stopped = false;
  private opening = false;
  private toldPermission = false;
  private sessionSeq = 0;
  private unitChange = 0;
  private activePopup: ActivePopup | undefined;
  private closingPopup: Promise<void> | undefined;
  private stopWatch: (() => void) | undefined;
  private readonly shortcut: ShortcutBinding;

  constructor(private readonly access: SizerAccess) {
    this.shortcut = new ShortcutBinding({
      hotkey: access.platform === undefined ? undefined : access.hotkey,
      ...(access.defaultShortcut !== undefined && {
        defaultShortcut: access.defaultShortcut,
      }),
      onTrigger: () => {
        void this.trigger();
      },
      onFailed: (shortcut, suppressNotice, reloading) => {
        this.access.log.info(strings.log.sizerShortcutFailed(shortcut));
        if (!suppressNotice) {
          this.shell.notice(
            {
              level: 'error',
              message: strings.sizer.shortcutFailed(shortcut),
            },
            reloading ? { duringReload: true } : undefined,
          );
        }
      },
      onUnbound: (reason) => {
        if (reason === 'empty') {
          void this.closePopup(false);
        }
      },
    });
  }

  attach(shell: BackgroundShellAccess): void {
    this.shell = shell;
  }

  start(): void {
    if (this.started || this.stopped || this.access.platform === undefined) {
      return;
    }
    this.started = true;
    this.applySettings();
  }

  reloadSettings(reloading = false): void {
    if (!this.started || this.stopped || this.access.platform === undefined) {
      return;
    }
    this.sessionSeq += 1;
    this.unitChange += 1;
    void this.closePopup(false);
    this.access.onReloadSettings?.();
    this.applySettings(reloading);
  }

  quit(): void {
    this.stopped = true;
    this.sessionSeq += 1;
    this.stopResizeWatch();
    void this.closePopup(false);
    this.access.overlay?.close();
    this.access.onQuit?.();
    this.shortcut.close();
  }

  async trigger(): Promise<void> {
    const { platform, overlay } = this.access;
    if (this.stopped || platform === undefined || overlay === undefined) {
      return;
    }
    if (!this.access.settings().enabled) {
      return;
    }
    if (this.activePopup !== undefined) {
      await this.closePopup(true);
      return;
    }
    if (this.opening) {
      return;
    }
    if (!this.ensurePermission(true)) {
      return;
    }
    this.opening = true;
    const id = ++this.sessionSeq;
    try {
      if (this.closingPopup !== undefined) {
        await this.closingPopup;
        if (
          this.stopped ||
          this.sessionSeq !== id ||
          !this.access.settings().enabled
        ) {
          return;
        }
      }
      const target = await platform.activeWindow();
      if (
        this.stopped ||
        this.sessionSeq !== id ||
        !this.access.settings().enabled ||
        target === undefined
      ) {
        return;
      }
      if (target.fullScreen) {
        this.shell.notice({
          level: 'info',
          message: strings.sizer.fullScreenWindow,
        });
        return;
      }
      const { sizes, unit } = this.access.settings();
      const presets = parseSizeList(sizes);
      this.activePopup = { id, target, presets, unit, shown: false };
      overlay.hidePill();
      const shown = await overlay.showPopup(
        popupInitOf(target, presets, unit),
        {
          onChoose: (index) => {
            void this.choose(id, index);
          },
          onChangeUnit: (nextUnit) => {
            void this.changeUnit(id, nextUnit);
          },
          onCancel: (restoreFocus) => {
            if (this.activePopup?.id === id) {
              void this.closePopup(restoreFocus);
            }
          },
        },
      );
      if (!shown && this.activePopup?.id === id) {
        this.activePopup = undefined;
      } else if (shown && this.activePopup?.id === id) {
        this.activePopup = { ...this.activePopup, shown: true };
        if (this.activePopup.unit !== unit) {
          overlay.updatePopup(
            popupInitOf(
              this.activePopup.target,
              this.activePopup.presets,
              this.activePopup.unit,
            ),
          );
        }
      }
    } catch (error) {
      if (this.activePopup?.id === id) {
        this.activePopup = undefined;
      }
      const reason = messageOf(error);
      this.access.log.warn(strings.log.sizerFailed(reason));
      this.shell.notice({
        level: 'error',
        message: strings.sizer.couldNotResize(reason),
      });
    } finally {
      this.opening = false;
    }
  }

  private async changeUnit(id: number, unit: SizerUnit): Promise<void> {
    const current = this.activePopup;
    const { overlay } = this.access;
    if (
      this.stopped ||
      overlay === undefined ||
      current?.id !== id ||
      current.unit === unit
    ) {
      return;
    }
    const change = ++this.unitChange;
    this.activePopup = { ...current, unit };
    overlay.updatePopup(popupInitOf(current.target, current.presets, unit));
    try {
      await this.access.saveUnit(unit);
    } catch (error) {
      this.access.log.warn(strings.log.sizerFailed(messageOf(error)));
    }
    const persisted = this.access.settings().unit;
    if (
      !this.stopped &&
      this.unitChange === change &&
      this.activePopup !== undefined &&
      this.activePopup.unit !== persisted
    ) {
      this.activePopup = { ...this.activePopup, unit: persisted };
      overlay.updatePopup(
        popupInitOf(
          this.activePopup.target,
          this.activePopup.presets,
          persisted,
        ),
      );
    }
  }

  private async choose(id: number, index: number): Promise<void> {
    const current = this.activePopup;
    const { platform, overlay } = this.access;
    if (
      this.stopped ||
      platform === undefined ||
      overlay === undefined ||
      current?.id !== id
    ) {
      return;
    }
    const preset = current.presets[index];
    await this.dismissPopup(current.target.id, true);
    if (this.stopped || preset === undefined) {
      return;
    }
    const targetMetrics = presetTargetMetrics(
      preset,
      current.unit,
      current.target.scaleFactor,
    );
    try {
      const result = await platform.resizeWindow(
        current.target.id,
        targetMetrics,
        current.unit,
      );
      if (this.stopped) {
        return;
      }
      if (result === 'elevated') {
        this.shell.notice({
          level: 'error',
          message: strings.sizer.elevatedWindow,
        });
      } else if (result === 'fullScreen') {
        this.shell.notice({
          level: 'info',
          message: strings.sizer.fullScreenWindow,
        });
      } else if (result === 'failed') {
        this.shell.notice({
          level: 'error',
          message: strings.sizer.couldNotResize(strings.sizer.resizeRefused),
        });
      }
    } catch (error) {
      const reason = messageOf(error);
      this.access.log.warn(strings.log.sizerFailed(reason));
      if (!this.stopped) {
        this.shell.notice({
          level: 'error',
          message: strings.sizer.couldNotResize(reason),
        });
      }
    }
  }

  private dismissPopup(
    targetId: string | undefined,
    restoreFocus: boolean,
  ): Promise<void> {
    const { platform, overlay } = this.access;
    this.activePopup = undefined;
    if (overlay === undefined) {
      return Promise.resolve();
    }
    if (!restoreFocus || targetId === undefined || platform === undefined) {
      overlay.hidePopup();
      return Promise.resolve();
    }
    const closing = (async () => {
      try {
        await platform.focusWindow(targetId);
      } catch {
      } finally {
        if (!this.stopped && this.activePopup === undefined) {
          overlay.hidePopup();
        }
      }
    })();
    this.closingPopup = closing;
    void closing.finally(() => {
      if (this.closingPopup === closing) {
        this.closingPopup = undefined;
      }
    });
    return closing;
  }

  private closePopup(restoreFocus: boolean): Promise<void> {
    const current = this.activePopup;
    if (current === undefined) {
      return Promise.resolve();
    }
    return this.dismissPopup(current.target.id, restoreFocus && current.shown);
  }

  private ensurePermission(prompt: boolean, reloading = false): boolean {
    const { platform } = this.access;
    if (platform?.hasPermission === undefined) {
      return true;
    }
    if (platform.hasPermission()) {
      this.toldPermission = false;
      this.syncResizeWatch();
      return true;
    }
    if (prompt && platform.requestPermission?.() === true) {
      this.toldPermission = false;
      this.syncResizeWatch();
      return true;
    }
    if (prompt && !this.toldPermission) {
      this.toldPermission = true;
      this.access.log.warn(plainOf(strings.sizer.needsAccessibility));
      this.shell.notice(
        {
          level: 'error',
          message: strings.sizer.needsAccessibility,
        },
        reloading ? { duringReload: true } : undefined,
      );
    }
    return false;
  }

  private applySettings(reloading = false): void {
    const { enabled, shortcut } = this.access.settings();
    if (!enabled) {
      this.toldPermission = false;
      void this.closePopup(false);
    }
    void this.shortcut.sync(enabled, shortcut, reloading);
    this.syncResizeWatch();
  }

  private syncResizeWatch(): void {
    const { platform, overlay } = this.access;
    const { enabled, showSizeOnResize } = this.access.settings();
    const want =
      !this.stopped &&
      this.started &&
      platform !== undefined &&
      overlay !== undefined &&
      enabled &&
      showSizeOnResize &&
      (platform.hasPermission === undefined || platform.hasPermission());
    if (!want) {
      this.stopResizeWatch();
      return;
    }
    if (this.stopWatch !== undefined) {
      return;
    }
    this.stopWatch = platform.startResizeWatch((event) => {
      if (this.stopped || this.activePopup !== undefined) {
        return;
      }
      if (event.kind === 'end') {
        overlay.hidePill();
      } else {
        overlay.showPill(
          {
            physical: event.physical,
            logical: event.logical,
            scaleFactor: event.scaleFactor,
          },
          event.anchorBox,
          event.workArea,
        );
      }
    });
  }

  private stopResizeWatch(): void {
    this.stopWatch?.();
    this.stopWatch = undefined;
    this.access.overlay?.hidePill();
  }
}
