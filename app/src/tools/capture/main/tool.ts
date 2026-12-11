import * as path from 'node:path';
import { fs } from '../../../lib/main/files';
import type { Log } from '../../../lib/main/log';
import { reasonOf } from '../../../lib/main/reasons';
import { nextSavePath, timestampFileName } from '../../../lib/main/saveFolder';
import { messageOf } from '../../../lib/shared/errors';
import type { Box, Size } from '../../../lib/shared/geometry';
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

export interface CaptureAccess {
  readonly settings: () => CaptureSettings;
  readonly hotkey: GlobalHotkey | undefined;
  readonly onReloadSettings?: () => void;
  readonly onQuit?: () => void;
  readonly openOverlay: (handlers: OverlayHandlers) => Promise<OpenedOverlay>;
  readonly saveFolder: () => string;
  readonly ensureFolder?: (folder: string) => Promise<void>;
  readonly exists?: (file: string) => Promise<boolean>;
  readonly saveFile: (file: string, bytes: Uint8Array) => Promise<unknown>;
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
    }
  | {
      readonly kind: 'finalizing';
      readonly id: number;
      readonly overlay: OverlayController;
    };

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

  reloadSettings(): void {
    if (!this.started || this.stopped) {
      return;
    }
    this.access.onReloadSettings?.();
    void this.syncShortcut();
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
    this.active = undefined;
    if (current.kind === 'recording' && current.stopTimer !== undefined) {
      clearTimeout(current.stopTimer);
      current.stopTimer = undefined;
    }
    current.overlay.close();
  }

  async trigger(): Promise<void> {
    if (this.stopped) {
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
          if (this.active?.id === id) {
            if (
              this.active.kind === 'recording' &&
              this.active.stopTimer !== undefined
            ) {
              clearTimeout(this.active.stopTimer);
            }
            this.active = undefined;
          }
        },
      });
      if (this.stopped) {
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

  private stopRecording(
    recording: Extract<ActiveCapture, { kind: 'recording' }>,
  ): void {
    if (recording.stopping) {
      return;
    }
    recording.stopping = true;
    const timeoutMs = this.access.stopTimeoutMs ?? defaultStopTimeoutMs;
    recording.stopTimer = setTimeout(() => {
      if (this.active?.id === recording.id) {
        this.closeActive();
        this.access.log.warn(
          strings.log.captureFailed(strings.capture.videoStopTimedOut),
        );
        this.shell.notice({
          level: 'error',
          message: strings.capture.couldNotCapture(
            strings.capture.videoStopTimedOut,
          ),
        });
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
    if (current?.id !== id || current.kind !== 'selecting') {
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
      if (this.stopped) {
        current.overlay.close();
        return;
      }
      void finishOverlay();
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
    if (this.stopped) {
      release();
      current.overlay.close();
      return;
    }
    let stillActive = false;
    try {
      await finishOverlay();
      stillActive = this.active?.id === id;
    } finally {
      release();
    }
    if (this.stopped || !stillActive) {
      return;
    }
    await this.access.focusApp();
    if (this.stopped) {
      return;
    }
    await this.access.openInPaint(pngBytes);
  }

  private handleStartVideo(id: number, rect: Box): void {
    const current = this.active;
    if (current?.id !== id || current.kind !== 'selecting') {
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
    if (current.stopTimer !== undefined) {
      clearTimeout(current.stopTimer);
      current.stopTimer = undefined;
    }
    this.active = undefined;
    current.overlay.close();

    if (current.totalBytes === 0) {
      this.shell.notice({
        level: 'error',
        message: strings.capture.couldNotCapture(strings.capture.noVideoFrames),
      });
      return;
    }

    const folder = this.access.saveFolder();
    const ensureFolder =
      this.access.ensureFolder ??
      (async (targetFolder: string) => {
        await fs.promises.mkdir(targetFolder, { recursive: true });
      });
    let target = path.join(
      folder,
      timestampFileName(extension, current.startedAt),
    );
    try {
      await ensureFolder(folder);
      target = await nextSavePath(folder, extension, {
        at: current.startedAt,
        ...(this.access.exists !== undefined && { exists: this.access.exists }),
      });
      const bytes = Buffer.concat(current.chunks, current.totalBytes);
      await this.access.saveFile(target, bytes);
    } catch (error) {
      if (!this.stopped) {
        this.shell.notice({
          level: 'error',
          message: strings.capture.couldNotSaveVideo(target, reasonOf(error)),
        });
      }
      return;
    }

    if (this.stopped) {
      return;
    }
    await this.access.focusApp();
    if (this.stopped) {
      return;
    }
    await this.shell.openView?.(target);
  }

  private handleVideoFailed(id: number, reason: string): void {
    const current = this.active;
    if (current?.id !== id) {
      return;
    }
    this.closeActive();
    this.access.log.warn(strings.log.captureFailed(reason));
    this.shell.notice({
      level: 'error',
      message: strings.capture.couldNotCapture(reason),
    });
  }

  private syncShortcut(): Promise<void> {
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
    if (trimmed === '' && this.active?.kind === 'selecting') {
      this.closeActive();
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
