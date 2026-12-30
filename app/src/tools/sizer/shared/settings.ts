export const sizerUnits = ['physical', 'logical'] as const;

export type SizerUnit = (typeof sizerUnits)[number];

export const sizerSizeBounds = [100, 16_384] as const;

export interface SizerSettings {
  readonly enabled: boolean;
  readonly shortcut: string;
  readonly showSizeOnResize: boolean;
  readonly unit: SizerUnit;
  readonly sizes: readonly string[];
}

export interface ParsedSize {
  readonly width: number;
  readonly height: number;
  readonly raw: string;
}

const sizePattern = /^\s*(\d+)\s*[xX×]\s*(\d+)\s*$/;

export function parseSizePreset(raw: string): ParsedSize | undefined {
  const match = sizePattern.exec(raw);
  if (match === null) {
    return undefined;
  }
  const width = Number.parseInt(match[1] ?? '', 10);
  const height = Number.parseInt(match[2] ?? '', 10);
  const [min, max] = sizerSizeBounds;
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width < min ||
    width > max ||
    height < min ||
    height > max
  ) {
    return undefined;
  }
  return { width, height, raw: `${width}x${height}` };
}

export function normalizeSizePreset(raw: string): string | undefined {
  return parseSizePreset(raw)?.raw;
}

export function parseSizeList(raw: readonly string[]): ParsedSize[] {
  const parsed: ParsedSize[] = [];
  for (const item of raw) {
    const size = parseSizePreset(item);
    if (size !== undefined) {
      parsed.push(size);
    }
  }
  return parsed;
}
