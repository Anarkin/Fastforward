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
import {
  maxVideoChunkBytes,
  type ImageCaptureTarget,
  type VideoExtension,
} from '../shared/protocol';
import type { CaptureSettings } from '../shared/settings';
import {
  extensionOf,
  savedRecording,
  type RecordingAccess,
  type SavedRecording,
} from './recordings';
import type { GlobalHotkey } from './windowsHotkey';

const maxRecordingBytes = 512 * 1024 * 1024;
const defaultStopTimeoutMs = 5_000;

interface OverlayController {
  beginCapturing?(): void;
  playShutter?(): Promise<void> | void;
  startRecording(rect: Box): void;
  requestStop(): void;
  close(): void;
}

export interface OpenedOverlay {
  readonly overlay: OverlayController;
  readonly captureImage: (rect: Box, viewport: Size) => Promise<Uint8Array>;
  readonly captureToClipboard?: (rect: Box, viewport: Size) => Promise<void>;
}

export interface OverlayHandlers {
  readonly onChooseImage: (
    target: ImageCaptureTarget,
    rect: Box,
    viewport: Size,
  ) => void;
  readonly onStartVideo: (rect: Box) => void;
  readonly onVideoChunk: (bytes: Uint8Array) => void;
  readonly onVideoDone: (extension: VideoExtension) => void;
  readonly onVideoFailed: (reason: string) => void;
  readonly onCancel: () => void;
  readonly onClosed: () => void;
}

export interface CaptureAccess extends RecordingAccess {
  readonly settings: () => CaptureSettings;
  readonly hotkey: GlobalHotkey | undefined;
  readonly defaultShortcut?: string;
  readonly onReloadSettings?: () => void;
  readonly onQuit?: () => void;
  readonly openOverlay: (handlers: OverlayHandlers) => Promise<OpenedOverlay>;
  readonly focusApp: () => Promise<void>;
  readonly openInPaint: (bytes: Uint8Array) => Promise<void>;
  readonly copyToClipboard?: (bytes: Uint8Array) => Promise<void> | void;
  readonly log: Pick<Log, 'info' | 'warn'>;
  readonly now?: () => Date;
  readonly stopTimeoutMs?: number;
  readonly maxRecordingBytes?: number;
}

type ActiveCapture =
  | {
      readonly kind: 'selecting';
      readonly id: number;
      readonly overlay: OverlayController;
      readonly captureImage: (rect: Box, viewport: Size) => Promise<Uint8Array>;
      readonly captureToClipboard?:
        ((rect: Box, viewport: Size) => Promise<void>) | undefined;
    }
  | {
      readonly kind: 'recording';
      readonly id: number;
      readonly overlay: OverlayController;
      readonly startedAt: Date;
      readonly chunks: Uint8Array[];
      totalBytes: number;
      stopping: boolean;
      stopTimer: ReturnType<typeof setTimeout> | undefined;
      endedBy: string | undefined;
      readonly ended: PromiseWithResolvers<void>;
    }
  | {
      readonly kind: 'finalizing';
      readonly id: number;
      readonly overlay: OverlayController;
    };

type Recording = Extract<ActiveCapture, { kind: 'recording' }>;

export class CaptureTool implements BackgroundTool {
  private shell: BackgroundShellAccess = unattachedBackgroundShell;
  private started = false;
  private stopped = false;
  private opening = false;
  private sessionSeq = 0;
  private bindSeq = 0;
  private binding = false;
  private bindChain: Promise<void> = Promise.resolve();
  private boundKey = '';
  private warnedShortcut = '';
  private active: ActiveCapture | undefined;
  private readonly inFlightSaves = new Set<Promise<unknown>>();
  private leaving = false;

  constructor(private readonly access: CaptureAccess) {}

  attach(shell: BackgroundShellAccess): void {
    this.shell = shell;
  }

  start(): void {
    if (this.started || this.stopped) {
      return;
    }
    this.started = true;
    void this.syncShortcut();
  }

  reloadSettings(reloading = false): void {
    if (!this.started || this.stopped) {
      return;
    }
    this.access.onReloadSettings?.();
    void this.syncShortcut(reloading);
  }

  quit(): void {
    this.stopped = true;
    this.bindSeq += 1;
    this.closeActive();
    this.access.onQuit?.();
    this.access.hotkey?.close();
  }

  closeActive(): void {
    const current = this.active;
    if (current === undefined) {
      return;
    }
    if (current.kind === 'recording') {
      void this.finish(current, extensionOf(current));
      return;
    }
    this.active = undefined;
    current.overlay.close();
  }

  endOverlays(destroyOverlays: () => void): void {
    this.leaving = true;
    if (this.active?.kind === 'recording') {
      void this.quitWaits().finally(destroyOverlays);
      return;
    }
    this.closeActive();
    destroyOverlays();
  }

  quitNote(): string | undefined {
    return this.active?.kind === 'recording'
      ? strings.messages.quitEndsRecording
      : undefined;
  }

  async quitWaits(): Promise<void> {
    const current = this.active;
    this.leaving = true;
    if (current?.kind === 'recording') {
      this.stopRecording(current);
      await current.ended.promise;
    }
    await Promise.allSettled(this.inFlightSaves);
  }

  async trigger(): Promise<void> {
    if (this.stopped || this.leaving) {
      return;
    }
    const current = this.active;
    if (current?.kind === 'finalizing') {
      return;
    }
    if (current?.kind === 'recording') {
      this.stopRecording(current);
      return;
    }
    if (current?.kind === 'selecting') {
      this.closeActive();
      return;
    }
    if (this.opening) {
      return;
    }
    this.opening = true;
    const id = ++this.sessionSeq;
    try {
      const opened = await this.access.openOverlay({
        onChooseImage: (target, rect, viewport) =>
          void this.handleChooseImage(id, target, rect, viewport),
        onStartVideo: (rect) => this.handleStartVideo(id, rect),
        onVideoChunk: (bytes) => this.handleVideoChunk(id, bytes),
        onVideoDone: (extension) => void this.handleVideoDone(id, extension),
        onVideoFailed: (reason) => this.handleVideoFailed(id, reason),
        onCancel: () => {
          if (this.active?.id === id) {
            this.closeActive();
          }
        },
        onClosed: () => {
          if (this.active?.id !== id) {
            return;
          }
          if (this.active.kind === 'recording') {
            this.ended(this.active, strings.capture.overlayLost);
          } else {
            this.active = undefined;
          }
        },
      });
      if (this.stopped || this.leaving) {
        opened.overlay.close();
        return;
      }
      this.active = {
        kind: 'selecting',
        id,
        overlay: opened.overlay,
        captureImage: opened.captureImage,
        ...(opened.captureToClipboard !== undefined && {
          captureToClipboard: opened.captureToClipboard,
        }),
      };
    } catch (error) {
      const reason = messageOf(error);
      this.access.log.warn(strings.log.captureFailed(reason));
      this.shell.notice({
        level: 'error',
        message: strings.capture.couldNotCapture(reason),
      });
    } finally {
      this.opening = false;
    }
  }

  private stopRecording(recording: Recording): void {
    if (recording.stopping) {
      return;
    }
    recording.stopping = true;
    const timeoutMs = this.access.stopTimeoutMs ?? defaultStopTimeoutMs;
    recording.stopTimer = setTimeout(() => {
      if (this.active?.id === recording.id) {
        this.ended(recording, strings.capture.videoStopTimedOut);
      }
    }, timeoutMs);
    recording.stopTimer.unref?.();
    recording.overlay.requestStop();
  }

  private async handleChooseImage(
    id: number,
    target: ImageCaptureTarget,
    rect: Box,
    viewport: Size,
  ): Promise<void> {
    const current = this.active;
    if (
      this.stopped ||
      this.leaving ||
      current?.id !== id ||
      current.kind !== 'selecting'
    ) {
      return;
    }
    this.active = { kind: 'finalizing', id, overlay: current.overlay };
    current.overlay.beginCapturing?.();
    const release = () => {
      if (this.active?.id === id) {
        this.active = undefined;
      }
    };
    const finishOverlay = (): Promise<void> => {
      if (current.overlay.playShutter !== undefined) {
        return Promise.resolve(current.overlay.playShutter());
      }
      current.overlay.close();
      return Promise.resolve();
    };
    if (target === 'clipboard') {
      try {
        if (current.captureToClipboard !== undefined) {
          await current.captureToClipboard(rect, viewport);
        } else {
          const pngBytes = await current.captureImage(rect, viewport);
          await this.access.copyToClipboard?.(pngBytes);
        }
      } catch (error) {
        release();
        current.overlay.close();
        const reason = messageOf(error);
        this.access.log.warn(strings.log.captureFailed(reason));
        this.shell.notice({
          level: 'error',
          message: strings.capture.couldNotCapture(reason),
        });
        return;
      }
      release();
      if (this.stopped || this.leaving) {
        current.overlay.close();
        return;
      }
      void finishOverlay().catch((error: unknown) => {
        current.overlay.close();
        this.access.log.warn(strings.log.captureFailed(messageOf(error)));
      });
      return;
    }
    let pngBytes: Uint8Array;
    try {
      pngBytes = await current.captureImage(rect, viewport);
    } catch (error) {
      release();
      current.overlay.close();
      const reason = messageOf(error);
      this.access.log.warn(strings.log.captureFailed(reason));
      this.shell.notice({
        level: 'error',
        message: strings.capture.couldNotCapture(reason),
      });
      return;
    }
    if (this.stopped || this.leaving) {
      release();
      current.overlay.close();
      return;
    }
    let stillActive = false;
    try {
      await finishOverlay();
      stillActive = this.active?.id === id;
    } catch (error) {
      current.overlay.close();
      const reason = messageOf(error);
      this.access.log.warn(strings.log.captureFailed(reason));
      if (!this.stopped && !this.leaving) {
        this.shell.notice({
          level: 'error',
          message: strings.capture.couldNotCapture(reason),
        });
      }
      return;
    } finally {
      release();
    }
    if (this.stopped || this.leaving || !stillActive) {
      return;
    }
    try {
      await this.access.focusApp();
      if (this.stopped || this.leaving) {
        return;
      }
      await this.access.openInPaint(pngBytes);
    } catch (error) {
      const reason = messageOf(error);
      this.access.log.warn(strings.log.captureFailed(reason));
      if (!this.stopped && !this.leaving) {
        this.shell.notice({
          level: 'error',
          message: strings.capture.couldNotCapture(reason),
        });
      }
    }
  }

  private handleStartVideo(id: number, rect: Box): void {
    const current = this.active;
    if (
      this.stopped ||
      this.leaving ||
      current?.id !== id ||
      current.kind !== 'selecting'
    ) {
      return;
    }
    const startedAt = (this.access.now ?? (() => new Date()))();
    this.active = {
      kind: 'recording',
      id,
      overlay: current.overlay,
      startedAt,
      chunks: [],
      totalBytes: 0,
      stopping: false,
      stopTimer: undefined,
      endedBy: undefined,
      ended: Promise.withResolvers(),
    };
    current.overlay.startRecording(rect);
  }

  private handleVideoChunk(id: number, bytes: Uint8Array): void {
    const current = this.active;
    if (
      current?.id !== id ||
      current.kind !== 'recording' ||
      bytes.byteLength === 0
    ) {
      return;
    }
    const limit = this.access.maxRecordingBytes ?? maxRecordingBytes;
    const hardLimit = limit + maxVideoChunkBytes;
    if (current.totalBytes + bytes.byteLength > hardLimit) {
      this.handleVideoFailed(id, strings.capture.videoTooLarge);
      return;
    }
    current.chunks.push(bytes);
    current.totalBytes += bytes.byteLength;
    if (current.totalBytes >= limit) {
      current.endedBy ??= strings.capture.videoLimitReached(limit);
      this.stopRecording(current);
    }
  }

  private async handleVideoDone(
    id: number,
    extension: VideoExtension,
  ): Promise<void> {
    const current = this.active;
    if (current?.id !== id || current.kind !== 'recording') {
      return;
    }
    if (current.totalBytes === 0) {
      current.endedBy = strings.capture.noVideoFrames;
    }
    await this.finish(current, extension);
  }

  private ended(recording: Recording, reason: string): void {
    recording.endedBy = reason;
    this.access.log.warn(strings.log.captureFailed(reason));
    void this.finish(recording, extensionOf(recording));
  }

  private async finish(
    recording: Recording,
    extension: VideoExtension,
  ): Promise<void> {
    clearTimeout(recording.stopTimer);
    recording.stopTimer = undefined;
    this.active = undefined;
    recording.overlay.close();
    if (recording.totalBytes === 0) {
      recording.ended.resolve();
      if (recording.endedBy !== undefined) {
        this.shell.notice({
          level: 'error',
          message: strings.capture.couldNotCapture(recording.endedBy),
        });
      }
      return;
    }
    let file: string | undefined;
    let failed: SavedRecording['failed'];
    let saving: Promise<SavedRecording> | undefined;
    try {
      saving = savedRecording(this.access, recording, extension);
      this.inFlightSaves.add(saving);
      ({ file, failed } = await saving);
    } catch (error) {
      const reason = messageOf(error);
      this.access.log.warn(strings.log.captureFailed(reason));
      if (!this.stopped && !this.leaving) {
        this.shell.notice({
          level: 'error',
          message: strings.capture.couldNotCapture(reason),
        });
      }
      return;
    } finally {
      if (saving !== undefined) {
        this.inFlightSaves.delete(saving);
      }
      recording.ended.resolve();
    }
    if (failed !== undefined) {
      this.access.log.warn(
        strings.log.recordingNotSaved(
          failed.file,
          file,
          plainOf(failed.reason),
        ),
      );
    }
    if (this.stopped || this.leaving) {
      return;
    }
    if (failed !== undefined) {
      this.shell.notice({
        level: 'error',
        message:
          file === undefined
            ? strings.capture.couldNotSaveVideo(failed.file, failed.reason)
            : strings.capture.videoSavedElsewhere(
                failed.file,
                failed.reason,
                file,
              ),
      });
    }
    if (file === undefined) {
      return;
    }
    if (recording.endedBy !== undefined) {
      this.shell.notice({
        level: 'info',
        message: strings.capture.videoEndedEarly(recording.endedBy),
      });
    }
    try {
      await this.access.focusApp();
      if (this.stopped || this.leaving) {
        return;
      }
      await this.shell.openView?.(file);
    } catch (error) {
      const reason = messageOf(error);
      this.access.log.warn(strings.log.captureFailed(reason));
      if (!this.stopped && !this.leaving) {
        this.shell.notice({
          level: 'error',
          message: strings.capture.couldNotCapture(reason),
        });
      }
    }
  }

  private handleVideoFailed(id: number, reason: string): void {
    const current = this.active;
    if (current?.id !== id) {
      return;
    }
    if (current.kind === 'recording') {
      this.ended(current, reason);
      return;
    }
    this.closeActive();
    this.access.log.warn(strings.log.captureFailed(reason));
    this.shell.notice({
      level: 'error',
      message: strings.capture.couldNotCapture(reason),
    });
  }

  private shortcutGone(): void {
    if (this.active?.kind === 'recording') {
      this.stopRecording(this.active);
    } else if (this.active?.kind === 'selecting') {
      this.closeActive();
    }
  }

  private syncShortcut(reloading = false): Promise<void> {
    const { hotkey } = this.access;
    if (hotkey === undefined) {
      return Promise.resolve();
    }
    const { enabled, shortcut } = this.access.settings();
    const trimmed = enabled ? shortcut.trim() : '';
    if (!this.binding && trimmed === this.boundKey) {
      return Promise.resolve();
    }
    const seq = ++this.bindSeq;
    this.binding = true;
    if (trimmed === '') {
      this.shortcutGone();
    }
    const run = this.bindChain.then(async () => {
      if (this.bindSeq !== seq || this.stopped) {
        return;
      }
      try {
        if (trimmed === '') {
          await hotkey.unbind();
          if (this.bindSeq === seq && !this.stopped) {
            this.boundKey = '';
            this.warnedShortcut = '';
          }
          return;
        }
        const ok = await hotkey.bind(trimmed, () => {
          void this.trigger();
        });
        if (this.bindSeq !== seq || this.stopped) {
          return;
        }
        if (ok) {
          this.boundKey = trimmed;
          this.warnedShortcut = '';
        } else {
          this.boundKey = '';
          if (this.warnedShortcut !== trimmed) {
            this.warnedShortcut = trimmed;
            this.access.log.info(strings.log.captureShortcutFailed(trimmed));
            if (trimmed !== this.access.defaultShortcut) {
              this.shell.notice(
                {
                  level: 'error',
                  message: strings.capture.shortcutFailed(trimmed),
                },
                reloading ? { duringReload: true } : undefined,
              );
            }
          }
          if (this.active?.kind === 'recording') {
            this.shortcutGone();
          }
        }
      } finally {
        if (this.bindSeq === seq) {
          this.binding = false;
        }
      }
    });
    this.bindChain = run.catch(() => undefined);
    return run;
  }
}
