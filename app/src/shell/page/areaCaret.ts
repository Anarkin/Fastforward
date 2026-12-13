import type { Box } from '../../lib/shared/geometry';
import { scratchRange } from '../../lib/page/scratchRange';
import { barsIn } from '../../lib/page/scrollbars';

const pixels = (value: string) => parseFloat(value) || 0;

const wrappingStyles = [
  'whiteSpace',
  'overflowWrap',
  'wordBreak',
  'tabSize',
  'textAlign',
] as const;

export interface Mirror {
  readonly element: HTMLElement;
  readonly text: Text;
  readonly end: HTMLElement;
}

export interface AreaBox {
  readonly content: Box;
  readonly width: number;
  readonly height: number;
  readonly scale: number;
}

export function areaBoxOf(
  area: HTMLTextAreaElement,
  style: CSSStyleDeclaration,
  rect: DOMRect,
): AreaBox {
  const borders = {
    across: pixels(style.borderLeftWidth) + pixels(style.borderRightWidth),
    along: pixels(style.borderTopWidth) + pixels(style.borderBottomWidth),
  };
  const paddings = {
    across: pixels(style.paddingLeft) + pixels(style.paddingRight),
    along: pixels(style.paddingTop) + pixels(style.paddingBottom),
  };
  const whole = style.boxSizing === 'border-box';
  const laidOut =
    pixels(style.width) + (whole ? 0 : borders.across + paddings.across);
  const scale = laidOut === 0 ? 1 : rect.width / laidOut;
  const inside = {
    width: rect.width / scale - borders.across,
    height: rect.height / scale - borders.along,
  };
  const bars = barsIn(area, inside);
  const width = inside.width - paddings.across - bars.down;
  const height = inside.height - paddings.along - bars.across;
  return {
    content: {
      left:
        rect.left +
        (pixels(style.borderLeftWidth) + pixels(style.paddingLeft)) * scale,
      top:
        rect.top +
        (pixels(style.borderTopWidth) + pixels(style.paddingTop)) * scale,
      width: width * scale,
      height: height * scale,
    },
    width,
    height,
    scale,
  };
}

export function wrapLikeArea(
  { element, end }: Mirror,
  style: CSSStyleDeclaration,
  width: number,
  lineHeight: number,
): void {
  for (const name of wrappingStyles) {
    element.style[name] = style[name];
  }
  element.style.width = `${width}px`;
  element.style.lineHeight = `${lineHeight}px`;
  end.style.position = 'absolute';
}

export function wrapNoMore({ element, end }: Mirror): void {
  for (const name of wrappingStyles) {
    element.style[name] = '';
  }
  element.style.whiteSpace = 'pre';
  element.style.width = '';
  element.style.lineHeight = '';
  end.style.position = '';
}

export function rowOf(
  { top, height }: Pick<Box, 'top' | 'height'>,
  lineHeight: number,
): number {
  return Math.round((top + height / 2 - lineHeight / 2) / lineHeight);
}

export function caretCell(
  { element, text, end }: Mirror,
  head: number,
  after: number,
  lineHeight: number,
  { content, scale }: Pick<AreaBox, 'content' | 'scale'>,
  scrolled: { readonly left: number; readonly top: number },
): Box {
  const origin = element.getBoundingClientRect();
  const range = scratchRange();
  range.setStart(text, head);
  range.setEnd(text, after);
  const last = end.getBoundingClientRect();
  const at = after > head ? range.getBoundingClientRect() : last;
  const wide = at.width > 0 && text.data[head] !== '\t';
  const row = rowOf(
    { top: at.top - origin.top, height: at.height },
    lineHeight,
  );
  return {
    left: content.left + (at.left - origin.left - scrolled.left) * scale,
    top: content.top + (row * lineHeight - scrolled.top) * scale,
    width: (wide ? at.width : last.width) * scale,
    height: lineHeight * scale,
  };
}

export function keptAcross(
  cell: Box,
  { left, width }: Pick<Box, 'left' | 'width'>,
  drawn = cell.width,
): Box {
  return {
    ...cell,
    left: Math.max(left, Math.min(cell.left, left + width - drawn)),
  };
}
