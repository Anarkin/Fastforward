import type { CSSProperties } from 'react';

export interface ScrollbarMark {
  readonly kind: string;
  readonly top: number;
  readonly height: number;
}

export interface MarkPlace extends CSSProperties {
  readonly '--mark-top': string;
  readonly '--mark-height': string;
}

export interface MarksPlace extends CSSProperties {
  readonly '--share-seen': string;
}

export const marksPlaceOf = (seen: number): MarksPlace => ({
  '--share-seen': String(seen),
});

export const markClassOf = ({ kind }: ScrollbarMark): string =>
  `scrollbar-mark ${kind}`;

export const markPlaceOf = (mark: ScrollbarMark, scale = 1): MarkPlace => ({
  '--mark-top': String(mark.top * scale),
  '--mark-height': String(mark.height * scale),
});

export function paintMarks(
  box: HTMLElement,
  marks: readonly ScrollbarMark[],
  seen: number,
): void {
  box.style.setProperty('--share-seen', marksPlaceOf(seen)['--share-seen']);
  box.replaceChildren(
    ...marks.map((mark) => {
      const element = document.createElement('div');
      element.className = markClassOf(mark);
      const place = markPlaceOf(mark);
      element.style.setProperty('--mark-top', place['--mark-top']);
      element.style.setProperty('--mark-height', place['--mark-height']);
      return element;
    }),
  );
}
