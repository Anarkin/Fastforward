import { brand } from '../lib/shared/brand';
import { messageOf } from '../lib/shared/errors';
import { realTimer, type Timer } from '../lib/main/timer';
import type { Log } from '../lib/main/log';
import type { Notice } from '../shell/main/toolContract';
import type { ToWebview, UpdateStatus } from '../shell/shared/protocol';
import { strings } from '../lib/shared/strings';
import type { UpdateMode } from './installation';

const updateCheckHours = 4;

export interface UpdateCheck {
  readonly isUpdateAvailable: boolean;
  readonly updateInfo: { readonly version: string };
  readonly downloadPromise?: Promise<unknown> | null;
}

export interface Updater {
  autoDownload: boolean;
  checkForUpdates(): Promise<UpdateCheck | null>;
  quitAndInstall(isSilent: boolean, isForceRunAfter: boolean): void;
  on(
    event: 'download-progress',
    listener: (progress: { percent: number }) => void,
  ): unknown;
  on(event: 'error', listener: (error: Error) => void): unknown;
}

function firstLine(error: unknown): string {
  return messageOf(error).split('\n')[0];
}

export function installOrAsk(
  status: UpdateStatus,
  holds: (then: () => void) => boolean,
  install: () => void,
): void {
  if (status.kind !== 'ready' || !holds(install)) {
    install();
  }
}

export class Updates {
  private current: UpdateStatus = { kind: 'idle' };
  private running = false;
  private asked = false;
  private cancel: (() => void) | undefined;
  private installing: Promise<void> | undefined;
  private installStarted = false;

  constructor(
    private readonly mode: UpdateMode,
    private readonly version: string,
    private readonly updater: Updater,
    private readonly post: (message: ToWebview) => void,
    private readonly tell: (notice: Notice) => void,
    log: Log,
    private readonly open: (url: string) => void,
    private readonly writesEnded: () => Promise<unknown>,
    private readonly timer: Timer = realTimer,
    private readonly beforeInstall: (retry: () => void) => boolean = () => true,
  ) {
    if (mode === 'off') {
      return;
    }
    updater.autoDownload = mode === 'install';
    updater.on('download-progress', ({ percent }) => {
      const whole = Math.floor(percent);
      if (
        this.current.kind === 'downloading' &&
        this.current.percent !== whole
      ) {
        this.set({ ...this.current, percent: whole });
      }
    });
    updater.on('error', (error) => {
      log.error(strings.log.updateFailed);
      log.error(error);
      if (this.installStarted && this.current.kind === 'ready') {
        this.installFailed(this.current.version, error);
      }
    });
  }

  get status(): UpdateStatus {
    return this.current;
  }

  start(): void {
    this.check(false);
  }

  startAfter(load: Promise<unknown>): void {
    const start = () => this.start();
    void load.then(start, start);
  }

  check(asked: boolean): void {
    if (this.mode === 'off') {
      if (asked) {
        this.notice('info', strings.messages.cannotUpdate);
      }
      return;
    }
    this.asked ||= asked;
    if (!this.running && this.current.kind !== 'ready') {
      void this.run();
    }
  }

  install(): void {
    if (this.current.kind === 'ready') {
      this.installing ??= this.writesEnded().then(
        () => {
          this.installing = undefined;
          if (
            this.current.kind !== 'ready' ||
            !this.beforeInstall(() => this.install())
          ) {
            return;
          }
          this.installStarted = true;
          this.updater.quitAndInstall(true, true);
        },
        () => {
          this.installing = undefined;
        },
      );
    } else if (this.current.kind === 'available') {
      this.open(`${brand.releases}/tag/v${this.current.version}`);
    }
  }

  private async run(): Promise<void> {
    this.cancel?.();
    this.running = true;
    const before = this.current;
    this.set({ kind: 'checking' });
    let version: string | undefined;
    try {
      const result = await this.updater.checkForUpdates();
      if (!result?.isUpdateAvailable) {
        this.set({ kind: 'upToDate' });
        this.noticeAsked(strings.messages.upToDate(this.version));
        return;
      }
      version = result.updateInfo.version;
      if (this.mode === 'notify') {
        this.set({ kind: 'available', version });
        if (
          this.asked ||
          before.kind !== 'available' ||
          before.version !== version
        ) {
          this.notice('info', strings.messages.updateAvailable(version));
        }
        return;
      }
      this.set({ kind: 'downloading', version, percent: 0 });
      this.noticeAsked(strings.messages.downloadingUpdate(version));
      await result.downloadPromise;
      this.set({ kind: 'ready', version });
      this.notice('info', strings.messages.updateReady(version));
    } catch (error) {
      if (this.asked) {
        this.set({ kind: 'failed' });
        this.notice(
          'error',
          version === undefined
            ? strings.messages.couldNotCheckForUpdates(firstLine(error))
            : strings.messages.couldNotDownloadUpdate(
                version,
                firstLine(error),
              ),
        );
      } else {
        this.set(before);
      }
    } finally {
      this.running = false;
      this.asked = false;
      if (this.current.kind !== 'ready') {
        this.scheduleCheck();
      }
    }
  }

  private installFailed(version: string, error: unknown): void {
    this.installStarted = false;
    this.set({ kind: 'failed' });
    this.notice(
      'error',
      strings.messages.couldNotInstallUpdate(version, firstLine(error)),
    );
    this.scheduleCheck();
  }

  private set(status: UpdateStatus): void {
    this.current = status;
    this.post({ type: 'update', status });
  }

  private scheduleCheck(): void {
    this.cancel = this.timer(
      () => this.check(false),
      updateCheckHours * 3_600_000,
    );
  }

  private noticeAsked(message: string): void {
    if (this.asked) {
      this.notice('info', message);
    }
  }

  private notice(level: 'info' | 'error', message: string): void {
    this.tell({ level, message });
  }
}
