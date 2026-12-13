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
}

export interface AwakeAccess {
  readonly enabled: () => boolean;
  readonly idleSeconds: () => number;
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
          this.updateTimer();
        }),
      );
    }
    this.applyEnabled();
  }

  reloadSettings(): void {
    if (!this.started || this.stopped || this.access.nudge === undefined) {
      return;
    }
    this.applyEnabled();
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

  private applyEnabled(): void {
    if (!this.access.enabled()) {
      this.active = false;
      this.failing = false;
      this.toldPermission = false;
      this.run += 1;
      this.clearTimer();
      return;
    }
    const turnedOn = !this.active;
    this.active = true;
    if (turnedOn) {
      this.failing = false;
      this.checkPermission(true);
    }
    this.updateTimer();
  }

  private checkPermission(prompt: boolean): boolean {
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
      this.shell.notice({
        level: 'error',
        message: strings.awake.needsAccessibility,
      });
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
      this.locked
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
      this.inFlight
    ) {
      return;
    }
    if (!this.checkPermission(false)) {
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
        this.locked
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
        this.locked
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
