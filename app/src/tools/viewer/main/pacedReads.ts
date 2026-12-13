export class PacedReads {
  private reading = false;
  private again: 'paced' | 'atOnce' | undefined;
  private waiting: NodeJS.Timeout | undefined;
  private restsUntil = 0;
  private stopped = false;

  constructor(private readonly read: () => Promise<number>) {}

  changed(): void {
    this.ask('paced');
  }

  async now(): Promise<void> {
    if (this.reading) {
      this.again = 'atOnce';
    } else if (!this.stopped) {
      await this.run();
    }
  }

  stop(): void {
    this.stopped = true;
    clearTimeout(this.waiting);
    this.waiting = undefined;
  }

  private ask(how: 'paced' | 'atOnce'): void {
    if (this.stopped) {
      return;
    }
    if (this.reading) {
      this.again ??= how;
      return;
    }
    const rest = how === 'atOnce' ? 0 : this.restsUntil - performance.now();
    if (rest <= 0) {
      void this.run();
    } else {
      this.waiting ??= setTimeout(() => void this.run(), rest);
      this.waiting.unref();
    }
  }

  private async run(): Promise<void> {
    clearTimeout(this.waiting);
    this.waiting = undefined;
    this.reading = true;
    const rest = await this.read().catch(() => 0);
    this.restsUntil = performance.now() + rest;
    this.reading = false;
    const { again } = this;
    this.again = undefined;
    if (again !== undefined) {
      this.ask(again);
    }
  }
}
