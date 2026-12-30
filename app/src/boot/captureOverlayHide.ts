export const captureHideSettleMs = 50;

export interface CaptureOverlayWindow {
  readonly isDestroyed: () => boolean;
  readonly isVisible: () => boolean;
  readonly hide: () => void;
}

const defaultWait = (ms: number): Promise<void> =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
  });

export async function hideOverlaysForCapture(
  overlays: Iterable<CaptureOverlayWindow>,
  {
    wait = defaultWait,
    settleMs = captureHideSettleMs,
  }: {
    readonly wait?: (ms: number) => Promise<void>;
    readonly settleMs?: number;
  } = {},
): Promise<boolean> {
  let hidAny = false;
  for (const overlay of overlays) {
    if (overlay.isDestroyed() || !overlay.isVisible()) {
      continue;
    }
    overlay.hide();
    hidAny = true;
  }
  if (hidAny) {
    await wait(settleMs);
  }
  return hidAny;
}
