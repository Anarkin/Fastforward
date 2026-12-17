export const shortestThumb = 24;

export interface Scrolled {
  readonly scrollSize: number;
  readonly clientSize: number;
  readonly scrolled: number;
  readonly atEnd?: boolean;
}

export interface ScrolledExactly {
  readonly start: number;
  readonly content: number;
  readonly view: number;
}

export function furthestScroll(
  { start, content, view }: ScrolledExactly,
  scale: number,
): number {
  return Math.max(
    0,
    (Math.round((start + content) * scale) -
      Math.round((start + view) * scale)) /
      scale,
  );
}

interface Extent {
  readonly from: number;
  readonly length: number;
}

export interface Parts {
  readonly start: Extent;
  readonly track: Extent;
  readonly thumb: Extent | undefined;
  readonly end: Extent;
}

export type Part = 'start' | 'before' | 'thumb' | 'after' | 'end';

const rangeOf = ({ scrollSize, clientSize }: Scrolled) =>
  Math.max(0, scrollSize - clientSize);

function thumbIn(
  track: Extent,
  scrolled: Scrolled,
  scale: number,
): Extent | undefined {
  const range = rangeOf(scrolled);
  const room = Math.round(track.length * scale);
  const least = Math.round(shortestThumb * scale);
  if (range < 1 || room < least) {
    return undefined;
  }
  const length = Math.min(
    room,
    Math.max(
      least,
      Math.round((room * scrolled.clientSize) / scrolled.scrollSize),
    ),
  );
  const at =
    (scrolled.atEnd ?? range - scrolled.scrolled <= 0.5)
      ? range
      : Math.max(0, Math.min(range, scrolled.scrolled));
  const along = Math.fround(Math.fround(at * (room - length)) / range);
  const cut = along > 0 && along < 1 ? 1 : Math.trunc(along);
  return { from: track.from + cut / scale, length: length / scale };
}

export function partsOf(
  bar: number,
  size: number,
  scrolled: Scrolled,
  scale = 1,
  buttonLength = size,
): Parts {
  const button = Math.min(buttonLength, bar / 2);
  const track = { from: button, length: Math.max(0, bar - 2 * button) };
  return {
    start: { from: 0, length: button },
    track,
    thumb: thumbIn(track, scrolled, scale),
    end: { from: bar - button, length: button },
  };
}

export function partAt({ start, thumb, end }: Parts, along: number): Part {
  if (along < start.length) {
    return 'start';
  }
  if (along >= end.from) {
    return 'end';
  }
  if (thumb === undefined || along < thumb.from) {
    return 'before';
  }
  return along < thumb.from + thumb.length ? 'thumb' : 'after';
}

function scrollAPixel({ track, thumb }: Parts, scrolled: Scrolled): number {
  const room = thumb === undefined ? 0 : track.length - thumb.length;
  return room > 0 ? rangeOf(scrolled) / room : 0;
}

export function jumpedTo(
  parts: Parts,
  scrolled: Scrolled,
  along: number,
): number {
  const { track, thumb } = parts;
  if (thumb === undefined) {
    return 0;
  }
  const from = along - track.from - thumb.length / 2;
  return Math.max(
    0,
    Math.min(
      rangeOf(scrolled),
      Math.round(from * scrollAPixel(parts, scrolled)),
    ),
  );
}

export function draggedFrom(
  parts: Parts,
  scrolled: Scrolled,
  along: number,
): (now: number, currentParts?: Parts, currentScrolled?: Scrolled) => number {
  const startRange = rangeOf(scrolled);
  const startThumb = parts.thumb;
  const startRoom =
    startThumb === undefined ? 0 : parts.track.length - startThumb.length;
  const ratio = startRoom > 0 ? startRange / startRoom : 0;
  const startShare = startRange > 0 ? scrolled.scrolled / startRange : 0;
  const grabShare =
    startThumb === undefined || startThumb.length <= 0
      ? 0
      : (along - (parts.track.from + startShare * startRoom)) /
        startThumb.length;
  return (now, currentParts = parts, currentScrolled = scrolled) => {
    const nowThumb = currentParts.thumb;
    const nowRoom =
      nowThumb === undefined ? 0 : currentParts.track.length - nowThumb.length;
    const nowRange = rangeOf(currentScrolled);
    if (
      startThumb !== undefined &&
      nowThumb !== undefined &&
      nowRange === startRange &&
      nowRoom === startRoom &&
      nowThumb.length === startThumb.length &&
      currentParts.track.from === parts.track.from
    ) {
      return scrolled.scrolled + (now - along) * ratio;
    }
    if (nowThumb === undefined || nowRoom <= 0) {
      return currentScrolled.scrolled;
    }
    const thumbFrom = now - grabShare * nowThumb.length;
    return ((thumbFrom - currentParts.track.from) / nowRoom) * nowRange;
  };
}
