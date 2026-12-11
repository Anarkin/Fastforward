type PaintColorId =
  | 'white'
  | 'silver'
  | 'gray'
  | 'black'
  | 'red'
  | 'maroon'
  | 'yellow'
  | 'olive'
  | 'lime'
  | 'green'
  | 'aqua'
  | 'teal'
  | 'blue'
  | 'navy'
  | 'fuchsia'
  | 'purple';

export interface PaintColorSwatch {
  readonly id: PaintColorId;
  readonly hex: string;
}

export const paintPalette: readonly PaintColorSwatch[] = [
  { id: 'white', hex: '#ffffff' },
  { id: 'silver', hex: '#c0c0c0' },
  { id: 'gray', hex: '#808080' },
  { id: 'black', hex: '#000000' },
  { id: 'red', hex: '#ff0000' },
  { id: 'maroon', hex: '#800000' },
  { id: 'yellow', hex: '#ffff00' },
  { id: 'olive', hex: '#808000' },
  { id: 'lime', hex: '#00ff00' },
  { id: 'green', hex: '#008000' },
  { id: 'aqua', hex: '#00ffff' },
  { id: 'teal', hex: '#008080' },
  { id: 'blue', hex: '#0000ff' },
  { id: 'navy', hex: '#000080' },
  { id: 'fuchsia', hex: '#ff00ff' },
  { id: 'purple', hex: '#800080' },
];

export const paintStrokeWidths = [
  1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12,
] as const;

export const paintFontSizesEm = [
  1, 1.5, 2, 3, 4, 5, 6, 7, 8, 9, 10, 15,
] as const;

export const defaultPaintColor = '#ff0000';
export const defaultStrokeWidth = 3;
export const defaultPaintFont = 'sans' as const;
export const defaultFontSizeEm = 2;

const validHex = new Set(paintPalette.map((each) => each.hex));

export function isPaintColor(color: string): boolean {
  return validHex.has(color.toLowerCase());
}
