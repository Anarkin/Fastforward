import type { Log } from '../../../lib/main/log';
import { realTimer, type Timer } from '../../../lib/main/timer';
import { plainOf } from '../../../lib/shared/sentences';
import { strings } from '../../../lib/shared/strings';
import {
  unattachedBackgroundShell,
  type BackgroundShellAccess,
  type BackgroundTool,
} from '../../../shell/main/toolContract';

export const idleThresholdSeconds = 30;
export const pollIntervalMs = 5_000;

export interface PowerEvents {
  readonly onSuspend: (listener: () => void) => () => void;
  readonly onResume: (listener: () => void) => () => void;
  readonly onLock: (listener: () => void) => () => void;
  readonly onUnlock: (listener: () => void) => () => void;
  readonly onResign?: (listener: () => void) => () => void;
  readonly onBecomeActive?: (listener: () => void) => () => void;
}

export interface AwakeAccess {
  readonly enabled: () => boolean;
  readonly idleSeconds: () => number;
  readonly isLocked?: () => boolean;
  readonly nudge: (() => Promise<boolean>) | undefined;
  readonly hasPermission?: () => boolean;
  readonly requestPermission?: () => boolean;
  readonly power?: PowerEvents;
  readonly log: Pick<Log, 'warn' | 'error'>;
  readonly timer?: Timer;
}

export class AwakeTool implements BackgroundTool {
  private shell: BackgroundShellAccess = unattachedBackgroundShell;
  private started = false;
  private stopped = false;
  private active = false;
  private suspended = false;
  private idleOnWaking: number | undefined;
  private locked = false;
  private resigned = false;
  private pendingPrompt = false;
  private inFlight = false;
  private failing = false;
  private toldPermission = false;
  private run = 0;
  private cancel: (() => void) | undefined;
  private readonly stopPower: (() => void)[] = [];

  constructor(private readonly access: AwakeAccess) {}

  attach(shell: BackgroundShellAccess): void {
    this.shell = shell;
  }

  start(): void {
    if (this.started || this.stopped || this.access.nudge === undefined) {
      return;
    }
    this.started = true;
    const { power } = this.access;
    if (power !== undefined) {
      this.stopPower.push(
        power.onSuspend(() => {
          this.suspended = true;
          this.idleOnWaking = undefined;
          this.run += 1;
          this.updateTimer();
        }),
        power.onResume(() => {
          this.suspended = false;
          this.idleOnWaking = this.access.idleSeconds();
          this.updateTimer();
        }),
        power.onLock(() => {
          this.locked = true;
          this.run += 1;
          this.updateTimer();
        }),
        power.onUnlock(() => {
          this.locked = false;
          this.idleOnWaking = undefined;
          this.flushPendingPrompt();
          this.updateTimer();
        }),
      );
      if (power.onResign !== undefined) {
        this.stopPower.push(
          power.onResign(() => {
            this.resigned = true;
            this.run += 1;
            this.updateTimer();
          }),
        );
      }
      if (power.onBecomeActive !== undefined) {
        this.stopPower.push(
          power.onBecomeActive(() => {
            this.resigned = false;
            this.idleOnWaking = undefined;
            this.flushPendingPrompt();
            this.updateTimer();
          }),
        );
      }
    }
    this.applyEnabled();
  }

  reloadSettings(reloading = false): void {
    if (!this.started || this.stopped || this.access.nudge === undefined) {
      return;
    }
    this.applyEnabled(reloading);
  }

  quit(): void {
    this.stopped = true;
    this.active = false;
    this.run += 1;
    this.clearTimer();
    for (const stop of this.stopPower) {
      stop();
    }
    this.stopPower.length = 0;
  }

  private applyEnabled(reloading = false): void {
    if (!this.access.enabled()) {
      this.active = false;
      this.failing = false;
      this.toldPermission = false;
      this.pendingPrompt = false;
      this.idleOnWaking = undefined;
      this.run += 1;
      this.clearTimer();
      return;
    }
    const turnedOn = !this.active;
    this.active = true;
    if (turnedOn) {
      this.failing = false;
      if (this.isUnavailableForPrompt()) {
        this.pendingPrompt = true;
      } else {
        this.pendingPrompt = false;
        this.checkPermission(true, reloading);
      }
    }
    this.updateTimer();
  }

  private isUnavailableForPrompt(): boolean {
    return (
      this.suspended ||
      this.locked ||
      this.resigned ||
      this.access.isLocked?.() === true
    );
  }

  private flushPendingPrompt(): void {
    if (
      !this.stopped &&
      this.active &&
      this.pendingPrompt &&
      !this.isUnavailableForPrompt()
    ) {
      this.pendingPrompt = false;
      this.checkPermission(true);
    }
  }

  private checkPermission(prompt: boolean, reloading = false): boolean {
    if (this.access.hasPermission === undefined) {
      return true;
    }
    if (this.access.hasPermission()) {
      this.toldPermission = false;
      return true;
    }
    if (prompt && this.access.requestPermission?.() === true) {
      this.toldPermission = false;
      return true;
    }
    if (!this.toldPermission) {
      this.toldPermission = true;
      this.access.log.warn(plainOf(strings.awake.needsAccessibility));
      this.shell.notice(
        {
          level: 'error',
          message: strings.awake.needsAccessibility,
        },
        reloading ? { duringReload: true } : undefined,
      );
    }
    return false;
  }

  private wokeUnattended(): boolean {
    return (this.idleOnWaking ?? 0) >= idleThresholdSeconds;
  }

  private clearTimer(): void {
    this.cancel?.();
    this.cancel = undefined;
  }

  private updateTimer(): void {
    if (
      this.stopped ||
      !this.started ||
      !this.active ||
      this.suspended ||
      this.locked ||
      this.resigned
    ) {
      this.clearTimer();
      return;
    }
    if (!this.inFlight && this.cancel === undefined) {
      this.cancel = (this.access.timer ?? realTimer)(
        () => void this.tick(),
        pollIntervalMs,
      );
    }
  }

  private async tick(): Promise<void> {
    this.cancel = undefined;
    const { nudge } = this.access;
    if (
      nudge === undefined ||
      this.stopped ||
      !this.started ||
      !this.active ||
      this.suspended ||
      this.locked ||
      this.resigned ||
      this.inFlight
    ) {
      return;
    }
    if (this.access.isLocked?.() === true) {
      this.failing = false;
      this.updateTimer();
      return;
    }
    const prompt = this.pendingPrompt;
    this.pendingPrompt = false;
    if (!this.checkPermission(prompt)) {
      this.updateTimer();
      return;
    }
    const idle = this.access.idleSeconds();
    if (this.idleOnWaking !== undefined && idle < this.idleOnWaking) {
      this.idleOnWaking = undefined;
    }
    if (!(idle >= idleThresholdSeconds) || this.wokeUnattended()) {
      this.failing = false;
      this.updateTimer();
      return;
    }
    this.inFlight = true;
    const run = this.run;
    try {
      const ok = await nudge();
      if (
        this.run !== run ||
        this.stopped ||
        !this.active ||
        this.suspended ||
        this.locked ||
        this.resigned
      ) {
        return;
      }
      if (ok) {
        this.failing = false;
      } else if (!this.failing) {
        this.failing = true;
        this.access.log.warn(strings.log.awakeNudgeFailed);
      }
    } catch (error) {
      if (
        this.run !== run ||
        this.stopped ||
        !this.active ||
        this.suspended ||
        this.locked ||
        this.resigned
      ) {
        return;
      }
      if (!this.failing) {
        this.failing = true;
        this.access.log.error(strings.log.awakeNudgeFailed);
        this.access.log.error(error);
      }
    } finally {
      this.inFlight = false;
      this.updateTimer();
    }
  }
}
