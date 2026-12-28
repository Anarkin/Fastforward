import * as os from 'node:os';

export const captureHideSettleMs = 50;

const minExcludeFromCaptureBuild = 19_041;

export interface CaptureOverlayWindow {
  readonly isDestroyed: () => boolean;
  readonly isVisible: () => boolean;
  readonly hide: () => void;
  readonly setContentProtection: (enable: boolean) => void;
}

const defaultWait = (ms: number): Promise<void> =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
  });

export function supportsWindowsCaptureExclusion(
  platform: NodeJS.Platform,
  release: string,
): boolean {
  if (platform !== 'win32') {
    return false;
  }
  const match = /^(\d+)\.(\d+)\.(\d+)(?:$|\.)/.exec(release);
  if (match === null) {
    return false;
  }
  const major = Number(match[1]);
  const minor = Number(match[2]);
  const build = Number(match[3]);
  return (
    major > 10 ||
    (major === 10 &&
      (minor > 0 || (minor === 0 && build >= minExcludeFromCaptureBuild)))
  );
}

export class CaptureOverlayExclusion<W extends CaptureOverlayWindow> {
  private readonly protectedWindows = new WeakSet<W>();
  private readonly canExclude: boolean;
  private readonly wait: (ms: number) => Promise<void>;
  private readonly settleMs: number;

  constructor(
    platform: NodeJS.Platform,
    private readonly isExcluded: (window: W) => boolean,
    {
      release = os.release(),
      wait = defaultWait,
      settleMs = captureHideSettleMs,
    }: {
      readonly release?: string;
      readonly wait?: (ms: number) => Promise<void>;
      readonly settleMs?: number;
    } = {},
  ) {
    this.canExclude = supportsWindowsCaptureExclusion(platform, release);
    this.wait = wait;
    this.settleMs = settleMs;
  }

  protect(window: W): void {
    if (!this.canExclude || window.isDestroyed()) {
      return;
    }
    window.setContentProtection(true);
    this.protectedWindows.add(window);
  }

  verifyShown(window: W): boolean {
    if (!this.canExclude || window.isDestroyed()) {
      return false;
    }
    if (this.isExcluded(window)) {
      return true;
    }
    if (this.protectedWindows.has(window)) {
      this.protectedWindows.delete(window);
      window.setContentProtection(false);
    }
    return false;
  }

  async hideUnexcludedForCapture(overlays: Iterable<W>): Promise<boolean> {
    let hidAny = false;
    for (const overlay of overlays) {
      if (overlay.isDestroyed() || !overlay.isVisible()) {
        continue;
      }
      const excluded = this.canExclude && this.isExcluded(overlay);
      if (!excluded) {
        overlay.hide();
        hidAny = true;
      }
    }
    if (hidAny) {
      await this.wait(this.settleMs);
    }
    return hidAny;
  }
}
