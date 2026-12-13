import { isRecord } from '../../../lib/shared/objects';
import { oneOf, record, type Schema } from '../../../lib/shared/schema';
import type { PaintFont, PaintToolKind } from './objects';
import {
  defaultFontSizeEm,
  defaultPaintColor,
  defaultPaintFont,
  defaultStrokeWidth,
  isPaintColor,
  paintFontSizesEm,
  paintStrokeWidths,
} from './palette';

export interface PaintStrokePrefs {
  readonly color: string;
  readonly strokeWidth: number;
}

export interface PaintTextPrefs {
  readonly color: string;
  readonly font: PaintFont;
  readonly fontSizeEm: number;
}

export interface PaintPrefs {
  readonly tool: PaintToolKind;
  readonly pencil: PaintStrokePrefs;
  readonly text: PaintTextPrefs;
  readonly rectangle: PaintStrokePrefs;
}

export const defaultPaintPrefs: PaintPrefs = {
  tool: 'select',
  pencil: {
    color: defaultPaintColor,
    strokeWidth: defaultStrokeWidth,
  },
  text: {
    color: defaultPaintColor,
    font: defaultPaintFont,
    fontSizeEm: defaultFontSizeEm,
  },
  rectangle: {
    color: defaultPaintColor,
    strokeWidth: defaultStrokeWidth,
  },
};

const toolSchema: Schema<PaintToolKind> = oneOf([
  'select',
  'pencil',
  'text',
  'rectangle',
] as const);

const colorSchema: Schema<string> = {
  decode: (value) =>
    typeof value === 'string' && isPaintColor(value)
      ? value.toLowerCase()
      : undefined,
  encode: (value) => (isPaintColor(value) ? value.toLowerCase() : undefined),
};

const strokeWidthSchema: Schema<number> = oneOf<number>(paintStrokeWidths);
const fontSchema: Schema<PaintFont> = oneOf(['sans', 'mono'] as const);
const fontSizeEmSchema: Schema<number> = oneOf<number>(paintFontSizesEm);

const strokePrefsSchema: Schema<PaintStrokePrefs> = record({
  color: colorSchema,
  strokeWidth: strokeWidthSchema,
});

const textPrefsSchema: Schema<PaintTextPrefs> = record({
  color: colorSchema,
  font: fontSchema,
  fontSizeEm: fontSizeEmSchema,
});

export const paintPrefsSchema: Schema<PaintPrefs> = record({
  tool: toolSchema,
  pencil: strokePrefsSchema,
  text: textPrefsSchema,
  rectangle: strokePrefsSchema,
});

function readStrokePrefs(
  raw: unknown,
  fallback: PaintStrokePrefs,
): PaintStrokePrefs {
  if (!isRecord(raw)) {
    return fallback;
  }
  return {
    color: colorSchema.decode(raw.color) ?? fallback.color,
    strokeWidth:
      strokeWidthSchema.decode(raw.strokeWidth) ?? fallback.strokeWidth,
  };
}

function readTextPrefs(raw: unknown, fallback: PaintTextPrefs): PaintTextPrefs {
  if (!isRecord(raw)) {
    return fallback;
  }
  return {
    color: colorSchema.decode(raw.color) ?? fallback.color,
    font: fontSchema.decode(raw.font) ?? fallback.font,
    fontSizeEm: fontSizeEmSchema.decode(raw.fontSizeEm) ?? fallback.fontSizeEm,
  };
}

export function readPaintPrefs(raw: unknown): PaintPrefs {
  const exact = paintPrefsSchema.decode(raw);
  if (exact !== undefined) {
    return exact;
  }
  if (!isRecord(raw)) {
    return defaultPaintPrefs;
  }
  return {
    tool: toolSchema.decode(raw.tool) ?? defaultPaintPrefs.tool,
    pencil: readStrokePrefs(raw.pencil, defaultPaintPrefs.pencil),
    text: readTextPrefs(raw.text, defaultPaintPrefs.text),
    rectangle: readStrokePrefs(raw.rectangle, defaultPaintPrefs.rectangle),
  };
}

export function samePaintPrefs(a: PaintPrefs, b: PaintPrefs): boolean {
  return (
    a.tool === b.tool &&
    a.pencil.color === b.pencil.color &&
    a.pencil.strokeWidth === b.pencil.strokeWidth &&
    a.text.color === b.text.color &&
    a.text.font === b.text.font &&
    a.text.fontSizeEm === b.text.fontSizeEm &&
    a.rectangle.color === b.rectangle.color &&
    a.rectangle.strokeWidth === b.rectangle.strokeWidth
  );
}
