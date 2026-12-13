import { snapOffset } from '../../lib/page/devicePixels';
import type { TipAt } from '../../lib/page/tips';

export interface TipBox {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

export interface TipSize {
  readonly width: number;
  readonly height: number;
}

export interface TipPlace {
  readonly left: number;
  readonly top: number;
}

export const tipGap = 4;

const within = (value: number, room: number, edge: number) =>
  Math.max(edge, Math.min(value, room - edge));

function across(anchor: TipBox, width: number, at: TipAt): number {
  if (at.endsWith('-center')) {
    return anchor.left + anchor.width / 2 - width / 2;
  }
  return at.endsWith('-end') ? anchor.left + anchor.width - width : anchor.left;
}

function down(
  anchor: TipBox,
  size: TipSize,
  view: TipSize,
  at: TipAt,
  gap: number,
): number {
  const below = anchor.top + anchor.height + gap;
  const above = anchor.top - gap - size.height;
  const fitsBelow = below + size.height <= view.height - gap;
  const fitsAbove = above >= gap;
  if (at.startsWith('above')) {
    return fitsAbove || !fitsBelow ? above : below;
  }
  return fitsBelow || !fitsAbove ? below : above;
}

export function placedTip(
  anchor: TipBox,
  size: TipSize,
  view: TipSize,
  at: TipAt,
  inset: number,
  ratio: number,
  gap = tipGap,
): TipPlace {
  const [left, top] =
    at === 'over'
      ? [anchor.left - inset, anchor.top + (anchor.height - size.height) / 2]
      : [across(anchor, size.width, at), down(anchor, size, view, at, gap)];
  const kept = {
    left: within(left, view.width - size.width, gap),
    top: within(top, view.height - size.height, gap),
  };
  return {
    left: kept.left + snapOffset(kept.left, ratio),
    top: kept.top + snapOffset(kept.top, ratio),
  };
}
