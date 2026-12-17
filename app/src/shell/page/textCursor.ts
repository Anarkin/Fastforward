import { clusterBreak } from '../../lib/page/graphemes';
import { watchDevicePixels } from '../../lib/page/devicePixels';
import {
  CursorMark,
  clipAcross,
  clipInside,
  drawnCursor,
  type DrawnCursor,
  pageCursorLook,
  thicknessPixels,
} from '../../lib/page/cursor';
import type { Box } from '../../lib/shared/geometry';
import { pixelBox, placedBox } from '../../lib/page/pixelBoxes';
import {
  fieldSelection,
  paintSelection,
  type FieldMetrics,
} from './fieldSelection';
import { scratchRange } from '../../lib/page/scratchRange';
import {
  areaBoxOf,
  caretCell,
  keptAcross,
  wrapLikeArea,
  wrapNoMore,
  type Mirror,
} from './areaCaret';

const textCursorClass = 'text-cursor';

const selectingAttribute = 'data-text-cursor';

const textTypes = new Set(['text', 'search', 'url', 'tel', 'password']);

const terminalKeysClass = 'xterm-helper-textarea';

const anchorName = '--text-cursor-field';

type TextField = HTMLInputElement | HTMLTextAreaElement;

const isArea = (field: TextField): field is HTMLTextAreaElement =>
  field instanceof HTMLTextAreaElement;

export function isTextField(element: Element | null): element is TextField {
  return (
    ((element instanceof HTMLTextAreaElement &&
      !element.classList.contains(terminalKeysClass)) ||
      (element instanceof HTMLInputElement && textTypes.has(element.type))) &&
    !element.readOnly &&
    !element.disabled
  );
}

const passwordBullet = '•';

const pixels = (value: string) => parseFloat(value) || 0;

export function exactLineHeightPixels(field: {
  readonly computedStyleMap?: () => { get(property: string): unknown };
}): number | undefined {
  if (typeof field.computedStyleMap !== 'function') {
    return undefined;
  }
  const entry = field.computedStyleMap().get('line-height');
  return typeof entry === 'object' &&
    entry !== null &&
    'unit' in entry &&
    entry.unit === 'px' &&
    'value' in entry &&
    typeof entry.value === 'number' &&
    Number.isFinite(entry.value)
    ? entry.value
    : undefined;
}

export function shownText(field: {
  type: string;
  value: string;
  placeholder: string;
}): string {
  if (field.value === '') {
    return field.placeholder;
  }
  return field.type === 'password'
    ? passwordBullet.repeat(field.value.length)
    : field.value;
}

export function headOf(field: {
  selectionStart: number | null;
  selectionEnd: number | null;
  selectionDirection: string | null;
}): number {
  return (
    (field.selectionDirection === 'backward'
      ? field.selectionStart
      : field.selectionEnd) ?? 0
  );
}

export function fieldCell(metrics: FieldMetrics): Box {
  const { content, lineHeight, scrolled, before, through, emptyCell } = metrics;
  return {
    left: content.left + before - scrolled,
    top: content.top + (content.height - lineHeight) / 2,
    width: through === undefined ? emptyCell : through - before,
    height: lineHeight,
  };
}

const measuredStyles = [
  'font',
  'letterSpacing',
  'wordSpacing',
  'fontKerning',
  'fontFeatureSettings',
  'fontVariationSettings',
  'textTransform',
] as const;

const textStylesOf = (
  style: CSSStyleDeclaration,
): Readonly<Record<string, string>> =>
  Object.fromEntries<string>([
    ...measuredStyles
      .filter((name) => name !== 'font')
      .map((name): readonly [string, string] => [name, style[name]]),
    ['direction', style.direction],
  ]);

interface Drawing {
  readonly drawn: DrawnCursor;
  readonly clip: string;
  readonly selection: readonly Box[];
}

interface Measured {
  readonly key: string;
  readonly drawn: DrawnCursor;
}

class TextCursor {
  private readonly element = document.createElement('div');
  private readonly mark = new CursorMark(this.element);
  private readonly measure = document.createElement('span');
  private readonly textNode = document.createTextNode('');
  private readonly digit = document.createElement('span');
  private readonly mirror: Mirror = {
    element: this.measure,
    text: this.textNode,
    end: this.digit,
  };
  private readonly watched = new ResizeObserver(() => this.schedule());
  private readonly moved = new MutationObserver(() => this.schedule());
  private field: TextField | undefined;
  private last: Measured | undefined;
  private font = '';
  private frame: number | undefined;

  constructor() {
    this.element.className = textCursorClass;
    this.element.setAttribute('aria-hidden', 'true');
    Object.assign(this.element.style, { position: 'absolute', margin: '0' });
    Object.assign(this.measure.style, {
      position: 'fixed',
      left: '0',
      top: '0',
      visibility: 'hidden',
      whiteSpace: 'pre',
      pointerEvents: 'none',
    });
    this.digit.textContent = '0';
    this.measure.append(this.textNode, this.digit);
  }

  follow(field: TextField): void {
    if (this.field !== field) {
      this.leave();
      this.field = field;
      field.style.setProperty('anchor-name', anchorName);
      if (!isArea(field)) {
        field.setAttribute(selectingAttribute, '');
      }
      this.moved.observe(field, {
        attributes: true,
        attributeFilter: isArea(field)
          ? ['style', 'readonly', 'disabled']
          : ['type', 'readonly', 'disabled'],
      });
      this.watched.observe(field);
      if (field.parentElement !== null) {
        this.moved.observe(field.parentElement, { childList: true });
      }
    }
    this.schedule();
  }

  leave(): void {
    this.field?.style.removeProperty('anchor-name');
    this.field?.removeAttribute(selectingAttribute);
    if (this.field !== undefined) {
      paintSelection(this.field, []);
    }
    this.field = undefined;
    this.last = undefined;
    this.font = '';
    this.watched.disconnect();
    this.moved.disconnect();
    this.mark.hide();
    this.measure.remove();
  }

  schedule(): void {
    if (this.frame === undefined) {
      this.frame = requestAnimationFrame(() => {
        this.frame = undefined;
        this.draw();
      });
    }
  }

  private draw(): void {
    const { field } = this;
    if (field !== undefined && (!field.isConnected || !isTextField(field))) {
      this.leave();
      return;
    }
    if (field === undefined || document.activeElement !== field) {
      this.mark.hide();
      if (field !== undefined) {
        paintSelection(field, []);
      }
      this.last = undefined;
      return;
    }
    if (this.element.previousSibling !== field) {
      field.after(this.element);
    }
    const look = pageCursorLook();
    const text = shownText(field);
    const head = headOf(field);
    const style = getComputedStyle(field);
    const exactLineHeight = exactLineHeightPixels(field);
    const rect = field.getBoundingClientRect();
    const key = JSON.stringify([
      text,
      head,
      field.selectionStart,
      field.selectionEnd,
      look,
      devicePixelRatio,
      field.scrollLeft,
      field.scrollTop,
      style.font,
      exactLineHeight,
      rect.left,
      rect.top,
      rect.width,
      rect.height,
    ]);
    if (this.last?.key !== key) {
      const { drawn, selection, clip } = isArea(field)
        ? this.areaDrawing(
            field,
            style,
            exactLineHeight,
            rect,
            text,
            head,
            look,
          )
        : this.drawing(field, style, exactLineHeight, rect, text, head, look);
      this.mark.paint(drawn, anchorName);
      this.element.style.clipPath = clip;
      if (!isArea(field)) {
        paintSelection(field, selection);
      }
      this.last = { key, drawn };
    }
    this.mark.blinkAt(JSON.stringify([field.value, head]), look.blink);
  }

  private drawing(
    field: HTMLInputElement,
    style: CSSStyleDeclaration,
    exactLineHeight: number | undefined,
    rect: DOMRect,
    text: string,
    head: number,
    look: ReturnType<typeof pageCursorLook>,
  ): Drawing {
    const end = head < text.length ? clusterBreak(text, head) : head;
    this.prepare(style, text);
    wrapNoMore(this.mirror);
    const origin = this.measure.getBoundingClientRect().left;
    const at = (from: number, to: number) => {
      const range = scratchRange();
      range.setStart(this.textNode, from);
      range.setEnd(this.textNode, to);
      return range.getBoundingClientRect();
    };
    const offsetOf = (index: number) =>
      index === 0 ? 0 : at(0, index).right - origin;
    const under = end > head ? at(head, end) : undefined;
    const before = under === undefined ? offsetOf(head) : under.left - origin;
    const padding = {
      left: rect.left + pixels(style.borderLeftWidth),
      top: rect.top + pixels(style.borderTopWidth),
    };
    const left = padding.left + pixels(style.paddingLeft);
    const top = padding.top + pixels(style.paddingTop);
    const line = {
      content: {
        left,
        top,
        width:
          rect.right -
          pixels(style.borderRightWidth) -
          pixels(style.paddingRight) -
          left,
        height:
          rect.bottom -
          pixels(style.borderBottomWidth) -
          pixels(style.paddingBottom) -
          top,
      },
      lineHeight: exactLineHeight ?? this.lineHeightOf(style),
      scrolled: field.scrollLeft,
    };
    const ratio = devicePixelRatio;
    const from = Math.min(field.selectionStart ?? 0, field.selectionEnd ?? 0);
    const to = Math.max(field.selectionStart ?? 0, field.selectionEnd ?? 0);
    const range = scratchRange();
    range.setStart(this.textNode, from);
    range.setEnd(this.textNode, to);
    const pieces = to > from ? [...range.getClientRects()] : [];
    const selected = pieces.flatMap((piece) => {
      const box = fieldSelection(
        line,
        piece.left - origin,
        piece.right - origin,
      );
      return box === undefined ? [] : [box];
    });
    const made = drawnCursor({
      cell: fieldCell({
        ...line,
        before,
        through: under === undefined ? undefined : under.right - origin,
        emptyCell: this.digit.getBoundingClientRect().width,
      }),
      text: text.slice(head, end),
      shape: look.style,
      thickness: look.width,
      ratio,
      origin: { left: rect.left, top: rect.top },
      font: style.font,
    });
    const drawn: DrawnCursor =
      made.glyph === undefined
        ? made
        : {
            ...made,
            glyph: {
              ...made.glyph,
              boxCopy: {
                value: text,
                left: line.content.left - rect.left - made.box.left,
                top: line.content.top - rect.top - made.box.top,
                width: line.content.width,
                height: line.content.height,
                scrolled: field.scrollLeft,
                lineHeight:
                  exactLineHeight === undefined
                    ? style.lineHeight
                    : `${exactLineHeight}px`,
                styles: textStylesOf(style),
              },
            },
          };
    return {
      drawn,
      clip: clipAcross(
        drawn.box,
        pixels(style.borderLeftWidth) + pixels(style.paddingLeft),
        rect.width - pixels(style.borderRightWidth),
      ),
      selection: selected.map((box) =>
        placedBox(pixelBox(box, ratio), ratio, padding),
      ),
    };
  }

  private areaDrawing(
    area: HTMLTextAreaElement,
    style: CSSStyleDeclaration,
    exactLineHeight: number | undefined,
    rect: DOMRect,
    text: string,
    head: number,
    look: ReturnType<typeof pageCursorLook>,
  ): Drawing {
    this.prepare(style, text);
    const lineHeight = exactLineHeight ?? this.lineHeightOf(style);
    const box = areaBoxOf(area, style, rect);
    wrapLikeArea(this.mirror, style, box.width, lineHeight);
    const end = head < text.length ? clusterBreak(text, head) : head;
    const origin = { left: rect.left, top: rect.top };
    const scrolls = style.overflowY !== 'hidden';
    const cell = caretCell(this.mirror, head, end, lineHeight, box, {
      left: area.scrollLeft,
      top: area.scrollTop,
    });
    const across =
      look.style === 'bar'
        ? thicknessPixels(look.width, devicePixelRatio) / devicePixelRatio
        : cell.width;
    const made = drawnCursor({
      cell: scrolls ? keptAcross(cell, box.content, across) : cell,
      text: text.slice(head, end).trim(),
      shape: look.style,
      thickness: look.width,
      ratio: devicePixelRatio,
      origin,
      font: style.font,
    });
    const shown = {
      ...box.content,
      left: box.content.left - origin.left,
      top: box.content.top - origin.top,
    };
    const drawn: DrawnCursor =
      made.glyph === undefined
        ? made
        : {
            ...made,
            glyph: {
              ...made.glyph,
              boxCopy: {
                value: text,
                left: shown.left - made.box.left,
                top: shown.top - made.box.top,
                width: box.width,
                height: box.height,
                scrolled: area.scrollLeft,
                lineHeight: `${lineHeight}px`,
                styles: {
                  ...textStylesOf(style),
                  whiteSpace: style.whiteSpace,
                  overflowWrap: style.overflowWrap,
                  wordBreak: style.wordBreak,
                  tabSize: style.tabSize,
                  textAlign: style.textAlign,
                },
                area: { scrolled: area.scrollTop, scale: box.scale },
              },
            },
          };
    return {
      drawn,
      clip: scrolls ? clipInside(drawn.box, shown) : '',
      selection: [],
    };
  }

  private prepare(style: CSSStyleDeclaration, text: string): void {
    if (!this.measure.isConnected) {
      document.body.append(this.measure);
    }
    const font = JSON.stringify(measuredStyles.map((name) => style[name]));
    if (font !== this.font) {
      for (const name of measuredStyles) {
        this.measure.style[name] = style[name];
      }
      this.measure.style.direction = style.direction;
      this.font = font;
    }
    if (this.textNode.data !== text) {
      this.textNode.data = text;
    }
  }

  private lineHeightOf(style: CSSStyleDeclaration): number {
    const lineHeight = parseFloat(style.lineHeight);
    return Number.isFinite(lineHeight)
      ? lineHeight
      : this.measure.getBoundingClientRect().height;
  }
}

export function installTextCursors(): () => void {
  const cursor = new TextCursor();
  const followFocus = () => {
    const focused = document.activeElement;
    if (isTextField(focused)) {
      cursor.follow(focused);
    } else {
      cursor.leave();
    }
  };
  const schedule = () => cursor.schedule();
  const stopWatching = watchDevicePixels(schedule);
  const listened: [EventTarget, string, () => void][] = [
    [document, 'focusin', followFocus],
    [document, 'focusout', () => requestAnimationFrame(followFocus)],
    [document, 'selectionchange', schedule],
    [document, 'input', schedule],
    [document, 'scroll', schedule],
    [window, 'resize', schedule],
    [window, 'focus', schedule],
    [window, 'blur', schedule],
  ];
  for (const [target, type, listener] of listened) {
    target.addEventListener(type, listener, true);
  }
  followFocus();
  return () => {
    for (const [target, type, listener] of listened) {
      target.removeEventListener(type, listener, true);
    }
    stopWatching();
    cursor.leave();
  };
}
