import type { Box } from '../../../lib/shared/geometry';
import type { BubbleLook, CountKey } from './bubbleLooks';

export interface ShownBubble {
  readonly look: BubbleLook;
  readonly checkedOut: boolean;
  readonly running: readonly CountKey[];
}

export interface BubbleHit extends Box {
  readonly bubble: ShownBubble;
  readonly cut: boolean;
}

export interface RowHit {
  readonly index: number;
  readonly top: number;
  readonly height: number;
  readonly subjectLeft: number;
  readonly lineWidth: number;
  readonly bubbles: readonly BubbleHit[];
  readonly merge: Box | undefined;
}

export type Hit =
  | { readonly kind: 'row'; readonly row: RowHit }
  | { readonly kind: 'merge'; readonly row: RowHit; readonly box: Box }
  | {
      readonly kind: 'bubble';
      readonly row: RowHit;
      readonly bubble: BubbleHit;
    };

function inside(box: Box, x: number, y: number): boolean {
  return (
    x >= box.left &&
    x < box.left + box.width &&
    y >= box.top &&
    y < box.top + box.height
  );
}

export function rowAt(rows: readonly RowHit[], y: number): RowHit | undefined {
  return rows.find((row) => y >= row.top && y < row.top + row.height);
}

export function hitAt(
  rows: readonly RowHit[],
  x: number,
  y: number,
): Hit | undefined {
  const row = rowAt(rows, y);
  if (row === undefined) {
    return undefined;
  }
  if (row.merge !== undefined && inside(row.merge, x, y)) {
    return { kind: 'merge', row, box: row.merge };
  }
  for (const bubble of row.bubbles) {
    if (inside(bubble, x, y)) {
      return { kind: 'bubble', row, bubble };
    }
  }
  return { kind: 'row', row };
}

export interface Clicked {
  readonly kind: 'select' | 'compare' | 'merge';
  readonly hash: string;
}

export function clickOf(
  hit: Hit | undefined,
  hash: string | undefined,
  compare: boolean,
): Clicked | undefined {
  if (hit === undefined || hash === undefined) {
    return undefined;
  }
  return {
    kind: hit.kind === 'merge' ? 'merge' : compare ? 'compare' : 'select',
    hash,
  };
}

export function hitKey(hit: Hit | undefined): string | undefined {
  if (hit === undefined || hit.kind === 'row') {
    return undefined;
  }
  if (hit.kind === 'merge') {
    return `${hit.row.index}:merge`;
  }
  return `${hit.row.index}:${hit.row.bubbles.indexOf(hit.bubble)}`;
}

export interface SeenCommit {
  readonly index: number;
  readonly kind: 'commit' | 'workingTree' | 'placeholder' | undefined;
  readonly subject: string | undefined;
  readonly author: string | undefined;
  readonly date: string | undefined;
  readonly selected: boolean;
  readonly compareFrom: boolean;
  readonly checkedOut: boolean;
  readonly hovered: boolean;
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
  readonly subjectLeft: number;
  readonly line: number;
  readonly bubbles: readonly {
    readonly text: string;
    readonly kind: string;
    readonly checkedOut: boolean;
    readonly left: number;
    readonly top: number;
    readonly width: number;
    readonly height: number;
  }[];
}
