import {
  leastOn,
  matchMarks,
  shareSeen,
  type MatchMark,
  type Span,
} from '../../../lib/page/scrollbarTicks';
import { paintMarks } from '../../../lib/page/trackMarks';
import type { ScreenMatch } from './screenFind';

function spanOf(match: ScreenMatch): Span | undefined {
  const first = match[0];
  const last = match.at(-1);
  return first === undefined || last === undefined
    ? undefined
    : { top: first.row, bottom: last.row + 1 };
}

function spansOf(matches: readonly ScreenMatch[]): Span[] {
  const spans: Span[] = [];
  for (const match of matches) {
    const span = spanOf(match);
    if (span === undefined) {
      continue;
    }
    const previous = spans.at(-1);
    if (previous !== undefined && span.top === previous.top) {
      if (span.bottom > previous.bottom) {
        spans[spans.length - 1] = span;
      }
    } else {
      spans.push(span);
    }
  }
  return spans;
}

export function screenMarks(
  matches: readonly ScreenMatch[],
  current: number,
  total: number,
  track: number,
): MatchMark[] {
  if (matches.length === 0) {
    return [];
  }
  const shown = matches[current];
  return matchMarks(
    spansOf(matches),
    shown === undefined ? undefined : spanOf(shown),
    total,
    leastOn(track),
  );
}

export class FindMarks {
  readonly element = document.createElement('div');
  private drawn = '';

  constructor() {
    this.element.className = 'scrollbar-marks';
  }

  show(
    matches: readonly ScreenMatch[],
    current: number,
    total: number,
    rows: number,
  ): void {
    const ticks = screenMarks(
      matches,
      current,
      total,
      this.element.clientHeight,
    );
    const seen = matches.length === 0 ? 1 : shareSeen(total, rows);
    const drawing = [
      seen,
      ...ticks.map(({ kind, top, height }) => `${kind}${top}:${height}`),
    ].join();
    if (drawing === this.drawn) {
      return;
    }
    this.drawn = drawing;
    paintMarks(this.element, ticks, seen);
  }
}
