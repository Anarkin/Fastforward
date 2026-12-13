import { tryParsedColor, type Rgba } from '../../../lib/shared/cssColor';

const white: Rgba = [255, 255, 255, 1];
const black: Rgba = [0, 0, 0, 1];

const level = (channel: number): number =>
  Math.min(255, Math.max(0, Math.round(channel)));

type Palette = Readonly<Record<string, string>>;

export function blankColorOf(
  colors: { readonly light: Palette; readonly dark: Palette },
  dark: boolean,
): Rgba {
  const chosen = tryParsedColor(
    (dark ? colors.dark : colors.light)['panel-background'] ?? '',
  );
  return chosen !== undefined && chosen[3] === 1
    ? [level(chosen[0]), level(chosen[1]), level(chosen[2]), 1]
    : dark
      ? black
      : white;
}
