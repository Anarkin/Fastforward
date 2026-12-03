export interface ColoredRange {
  readonly start: number;
  readonly end: number;
  readonly kind: string;
}

export interface ColoredSegment {
  readonly text: string;
  readonly kind?: string | undefined;
  readonly blank?: true;
}

export function segmentsOfLine(
  text: string,
  ranges: readonly ColoredRange[],
): ColoredSegment[] {
  const segments: ColoredSegment[] = [];
  let at = 0;
  for (const { start, end, kind } of ranges) {
    if (start > at) {
      segments.push({ text: text.slice(at, start) });
    }
    segments.push({ text: text.slice(start, end), kind });
    at = end;
  }
  if (at < text.length) {
    segments.push({ text: text.slice(at) });
  }
  return segments;
}
