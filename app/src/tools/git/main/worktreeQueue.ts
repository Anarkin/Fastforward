import type { TabWork } from './tabContext';

export class WorktreeQueue {
  private readonly queued = new WeakMap<TabWork, Promise<void>>();

  run<T>(tab: TabWork, work: () => Promise<T>): Promise<T> {
    const current = this.queued.get(tab) ?? Promise.resolve();
    const next = current.then(work);
    this.queued.set(
      tab,
      next.then(
        () => undefined,
        () => undefined,
      ),
    );
    return next;
  }

  wait(tab: TabWork): Promise<void> {
    return this.queued.get(tab) ?? Promise.resolve();
  }
}
