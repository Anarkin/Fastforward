import { onDevicePixels } from '../../../lib/page/devicePixels';
import { lineHeightOf } from '../../../lib/page/lineHeight';
export interface TerminalFont {
  readonly fontFamily: string;
  readonly fontSize: number;
}

const fontVariables = {
  family: 'var(--monospace-font-family)',
  size: 'var(--monospace-font-size)',
  rowHeight: 'var(--terminal-row-height)',
  advance: 'var(--terminal-advance)',
} as const;

export function lineHeightFor(
  rowHeight: number,
  glyphHeight: number,
  ratio: number,
): number {
  const glyph = Math.ceil(glyphHeight * ratio);
  const row = Math.round(rowHeight * ratio);
  return Math.max(1, (row + 0.5) / glyph);
}

export function cellHeightFor(
  rowHeight: number,
  glyphHeight: number,
  ratio: number,
): number {
  const glyph = Math.ceil(glyphHeight * ratio) / ratio;
  return Number.isFinite(glyph) && glyph > rowHeight ? glyph : rowHeight;
}

export function letterSpacingFor(
  advance: number,
  glyphWidth: number,
  ratio: number,
): number {
  return Math.round(advance * ratio) - Math.floor(glyphWidth * ratio);
}

export function terminalFont(family: string, size: string): TerminalFont {
  const pixels = Number.parseFloat(size);
  return {
    fontFamily: family,
    fontSize: Number.isFinite(pixels) && pixels > 0 ? pixels : 12,
  };
}

function fontOf(probe: HTMLElement): TerminalFont {
  probe.style.fontFamily = fontVariables.family;
  probe.style.fontSize = fontVariables.size;
  const style = getComputedStyle(probe);
  return terminalFont(style.fontFamily, style.fontSize);
}

function glyphOf(font: TerminalFont): TextMetrics | undefined {
  const context = new OffscreenCanvas(1, 1).getContext('2d');
  if (context === null) {
    return undefined;
  }
  context.font = `${font.fontSize}px ${font.fontFamily}`;
  return context.measureText('W');
}

export function cellsOf(probe: HTMLElement): TerminalFont & {
  readonly lineHeight: number;
  readonly letterSpacing: number;
} {
  const font = fontOf(probe);
  probe.style.lineHeight = fontVariables.rowHeight;
  probe.style.width = fontVariables.advance;
  const probed = getComputedStyle(probe);
  const rowHeight = lineHeightOf(probe, Number.NaN, devicePixelRatio);
  const advance = onDevicePixels(
    Number.parseFloat(probed.width),
    devicePixelRatio,
  );
  const glyph = Number.isFinite(rowHeight) ? glyphOf(font) : undefined;
  if (glyph === undefined) {
    return {
      ...font,
      lineHeight: 1,
      letterSpacing: 0,
    };
  }
  return {
    ...font,
    lineHeight: lineHeightFor(
      rowHeight,
      glyph.fontBoundingBoxAscent + glyph.fontBoundingBoxDescent,
      devicePixelRatio,
    ),
    letterSpacing: Number.isFinite(advance)
      ? letterSpacingFor(advance, glyph.width, devicePixelRatio)
      : 0,
  };
}

export function cellOf(probe: HTMLElement): {
  readonly width: number;
  readonly height: number;
} {
  const font = fontOf(probe);
  probe.style.lineHeight = fontVariables.rowHeight;
  probe.style.width = fontVariables.advance;
  const width = onDevicePixels(
    Number.parseFloat(getComputedStyle(probe).width),
    devicePixelRatio,
  );
  const rowHeight = lineHeightOf(probe, Number.NaN, devicePixelRatio);
  const glyph = Number.isFinite(rowHeight) ? glyphOf(font) : undefined;
  const height =
    glyph === undefined
      ? rowHeight
      : cellHeightFor(
          rowHeight,
          glyph.fontBoundingBoxAscent + glyph.fontBoundingBoxDescent,
          devicePixelRatio,
        );
  return { width, height };
}
