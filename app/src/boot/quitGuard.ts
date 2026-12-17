import { realTimer, type Timer } from '../lib/main/timer';

const systemEndingFor = 10_000;

export type Closing = 'held' | 'quits' | 'alone';

interface AskingShell {
  asksBeforeQuit(): boolean;
  askToQuit(): string | undefined;
}

export class QuitGuard {
  private pending: (() => void) | undefined;
  private asked: string | undefined;
  private allowed = false;
  private ending = false;
  private readonly hung = new Set<string>();
  private quitting = false;
  private held = false;
  private stopEnding: (() => void) | undefined;

  constructor(
    private readonly shell: () => AskingShell | undefined,
    private readonly timer: Timer = realTimer,
    private readonly onHeld?: () => void,
  ) {}

  holds(then: () => void): boolean {
    const shell = this.shell();
    if (
      this.allowed ||
      this.ending ||
      this.hung.size > 0 ||
      shell === undefined ||
      !shell.asksBeforeQuit()
    ) {
      return false;
    }
    this.pending = then;
    this.onHeld?.();
    this.asked = shell.askToQuit();
    return true;
  }

  get askedWindow(): string | undefined {
    return this.asked;
  }

  get quits(): boolean {
    return this.quitting;
  }

  quitStarts(): void {
    this.quitting = true;
  }

  closing(last: boolean, then: () => void, confirmed = false): Closing {
    if (!this.quitting && (!this.ending || confirmed) && !last) {
      return 'alone';
    }
    if (confirmed && !this.quitting && !this.ending) {
      this.allowed = true;
      return 'quits';
    }
    if (this.quitting && this.held) {
      return 'held';
    }
    if (!this.holds(then)) {
      return 'quits';
    }
    if (this.quitting) {
      this.held = true;
      this.timer(() => {
        this.quitting = false;
        this.held = false;
      }, 0);
    }
    return 'held';
  }

  confirmed(): void {
    const then = this.pending;
    if (then === undefined) {
      return;
    }
    this.pending = undefined;
    this.asked = undefined;
    this.allowed = true;
    then();
  }

  cancelled(): void {
    this.pending = undefined;
    this.asked = undefined;
  }

  allow(): void {
    this.allowed = true;
  }

  reset(): void {
    this.allowed = false;
    this.asked = undefined;
    this.onHeld?.();
  }

  systemEnding(): void {
    this.ending = true;
    this.stopEnding?.();
    this.stopEnding = this.timer(() => {
      this.ending = false;
      this.stopEnding = undefined;
    }, systemEndingFor);
  }

  responsive(window: string, answers: boolean): void {
    if (answers) {
      this.hung.delete(window);
    } else {
      this.hung.add(window);
    }
  }

  forget(window: string): void {
    this.hung.delete(window);
    if (this.asked === window) {
      this.cancelled();
    }
  }
}
