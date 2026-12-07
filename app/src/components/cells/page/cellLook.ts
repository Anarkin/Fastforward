import {
  filled,
  over,
  parsedColor,
  tryParsedColor,
  type Rgba,
} from './cellColors';
import type { CellMetrics } from './glyphTiles';
import { probed } from './listLooks';
import type { TextLook } from './textCells';

const kinds = [
  'plain',
  'keyword',
  'type',
  'function',
  'string',
  'number',
  'comment',
];

const colorOf = (element: Element) => getComputedStyle(element).color;

export const backgroundOf = (style: CSSStyleDeclaration): Rgba =>
  parsedColor(style.backgroundColor);

export const layerOf = (element: Element): Rgba =>
  backgroundOf(getComputedStyle(element));

export function groundUnder(element: Element): Rgba {
  const layers: Rgba[] = [];
  for (let at: Element | null = element; at !== null; at = at.parentElement) {
    const layer = layerOf(at);
    if (layer[3] > 0) {
      layers.push(layer);
      if (layer[3] >= 1) {
        break;
      }
    }
  }
  return layers.reduceRight<Rgba>(
    (under, layer) => filled(under, layer),
    [255, 255, 255, 1],
  );
}

const gradientOpen = /linear-gradient\(/gi;

const gradientDirection =
  /^(?:to\s+[a-z]+|in\s+[a-z-]+|[+-]?\d*\.?\d+(?:e[-+]?\d+)?(?:deg|rad|grad|turn)(?:\s|$)|[+-]?0(?:\s|$))/i;

function splitTopLevel(content: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let at = 0; at < content.length; at++) {
    const ch = content[at];
    if (ch === '(') {
      depth++;
    } else if (ch === ')') {
      depth = Math.max(0, depth - 1);
    } else if (ch === ',' && depth === 0) {
      parts.push(content.slice(start, at).trim());
      start = at + 1;
    }
  }
  parts.push(content.slice(start).trim());
  return parts;
}

function stopColorToken(stop: string): string {
  const trimmed = stop.trim();
  const open = trimmed.indexOf('(');
  const space = trimmed.search(/\s/);
  if (open !== -1 && (space === -1 || open < space)) {
    let depth = 0;
    for (let at = open; at < trimmed.length; at++) {
      if (trimmed[at] === '(') {
        depth++;
      } else if (trimmed[at] === ')') {
        depth--;
        if (depth === 0) {
          return trimmed.slice(0, at + 1);
        }
      }
    }
    return trimmed;
  }
  return space === -1 ? trimmed : trimmed.slice(0, space);
}

function gradientColors(backgroundImage: string): string[] {
  const colors: string[] = [];
  for (const match of backgroundImage.matchAll(gradientOpen)) {
    const from = match.index + match[0].length;
    let depth = 1;
    let end = from;
    while (end < backgroundImage.length && depth > 0) {
      const ch = backgroundImage[end];
      if (ch === '(') {
        depth++;
      } else if (ch === ')') {
        depth--;
      }
      end++;
    }
    if (depth !== 0) {
      continue;
    }
    const args = splitTopLevel(backgroundImage.slice(from, end - 1));
    const first = args[0] ?? '';
    const stop = gradientDirection.test(first) ? (args[1] ?? '') : first;
    if (stop !== '') {
      colors.push(stopColorToken(stop));
    }
  }
  return colors;
}

function resolvedColor(color: string): Rgba {
  const direct = tryParsedColor(color);
  if (direct !== undefined) {
    return direct;
  }
  if (typeof document !== 'undefined' && document.documentElement !== null) {
    const probe = document.createElement('span');
    probe.style.backgroundColor = color;
    if (probe.style.backgroundColor === '') {
      return parsedColor('');
    }
    document.documentElement.append(probe);
    const computed = getComputedStyle(probe).backgroundColor;
    probe.remove();
    const resolved = tryParsedColor(computed);
    if (resolved !== undefined) {
      return resolved;
    }
  }
  return parsedColor(color);
}

export function tintedGround(style: CSSStyleDeclaration, under: Rgba): Rgba {
  let ground = filled(under, backgroundOf(style));
  const tints = gradientColors(style.backgroundImage).map(resolvedColor);
  for (const tint of tints.toReversed()) {
    ground = filled(ground, tint);
  }
  return ground;
}

export function probedRow(host: Element, rowClass: string): HTMLDivElement {
  const row = probed(host, '');
  row.className = rowClass;
  return row;
}

export function probedIn(
  within: Element,
  tag: string,
  className: string,
): HTMLElement {
  const element = document.createElement(tag);
  element.className = className;
  within.append(element);
  return element;
}

export const solidOn = (ground: Rgba, element: Element): Rgba =>
  over(ground, layerOf(element));

export const groundBehind = (behind: Element | null): Rgba =>
  over([0, 0, 0, 1], behind === null ? parsedColor('') : layerOf(behind));

export function lookWithin(
  row: HTMLElement,
  ground: Rgba,
  more: readonly (readonly [kind: string, className: string])[] = [],
): TextLook {
  const made = (tag: string, className: string) =>
    probedIn(row, tag, className);
  const colored = kinds.map(
    (kind) => [kind, made('span', `syntax-${kind}`)] as const,
  );
  const muted = made('span', '');
  muted.style.color = 'var(--muted-foreground)';
  for (const [kind, className] of more) {
    colored.push([kind, made('span', className)]);
  }
  const match = made('mark', 'find-match');
  const current = made('mark', 'find-match current');
  const occurrence = made('mark', 'occurrence-match');
  const selected = made('span', '');
  selected.style.background = 'var(--selection-background)';
  return {
    ground,
    muted: colorOf(muted),
    dots: over(ground, parsedColor(colorOf(muted))),
    dot: parsedColor(colorOf(muted)),
    plain: colorOf(row),
    kinds: new Map(colored.map(([kind, element]) => [kind, colorOf(element)])),
    match: { ink: colorOf(match), ground: layerOf(match) },
    current: { ink: colorOf(current), ground: layerOf(current) },
    occurrence: { ink: colorOf(occurrence), ground: layerOf(occurrence) },
    selected: layerOf(selected),
  };
}

const sized = /(\d+(?:\.\d+)?)px/;

export interface CellFont {
  readonly char: number;
  readonly family: string;
  readonly spacing: number;
}

export function cellMetricsOf(
  host: Element,
  font: CellFont,
  ratio: number,
  shift: number,
  rowClass: string,
  textClass?: string,
): CellMetrics {
  const row = probedRow(host, rowClass);
  const text = textClass === undefined ? row : probedIn(row, 'span', textClass);
  text.textContent = 'x';
  const mark = document.createElement('span');
  mark.style.display = 'inline-block';
  text.append(mark);
  const box = row.getBoundingClientRect();
  const baseline = mark.getBoundingClientRect().bottom - box.top;
  row.remove();
  const size = Math.max(1, Number(sized.exec(font.family)?.[1] ?? 12) * ratio);
  const rawAdvance = Math.round(font.char * ratio);
  const rawHeight = Math.round(box.height * ratio);
  const rowHeight = Math.max(
    1,
    Number.isFinite(rawHeight) && rawHeight > 0 ? rawHeight : Math.round(size),
  );
  const rawBaseline = Math.round(baseline * ratio);
  return {
    advance: Math.max(1, Number.isFinite(rawAdvance) ? rawAdvance : 1),
    rowHeight,
    baseline:
      Number.isFinite(rawBaseline) && rawBaseline > 0
        ? rawBaseline
        : Math.round(rowHeight * 0.8),
    spacing: font.spacing * ratio,
    shift,
    fontAt: (scale) => font.family.replace(sized, `${size * scale}px`),
  };
}
