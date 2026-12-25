import { realTimer, type Timer } from '../lib/main/timer';

export class FirstPaintGate {
  private readonly done = Promise.withResolvers<void>();
  private settled = false;
  private cancelGrace: (() => void) | undefined;
  private cancelFallback: (() => void) | undefined;

  constructor(
    private readonly graceMs: number,
    private readonly fallbackMs: number,
    private readonly timer: Timer = realTimer,
  ) {}

  get ready(): Promise<void> {
    return this.done.promise;
  }

  loaded(): void {
    if (
      this.settled ||
      this.cancelFallback !== undefined ||
      this.cancelGrace !== undefined
    ) {
      return;
    }
    this.cancelFallback = this.timer(() => this.finish(), this.fallbackMs);
  }

  painted(): void {
    if (this.settled || this.cancelGrace !== undefined) {
      return;
    }
    this.cancelFallback?.();
    this.cancelFallback = undefined;
    this.cancelGrace = this.timer(() => this.finish(), this.graceMs);
  }

  cancel(): void {
    this.settled = true;
    this.cancelGrace?.();
    this.cancelGrace = undefined;
    this.cancelFallback?.();
    this.cancelFallback = undefined;
  }

  private finish(): void {
    if (this.settled) {
      return;
    }
    this.cancel();
    this.done.resolve();
  }
}
