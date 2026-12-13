import type { Setting } from '../shared/protocol';

const themeOf = /(?:^|\.)colors\.(light|dark)(?:\.|$)/;

const reference = /^var\(--color-([a-z0-9-]+)\)$/;

const farthest = 8;

export function drawnColor(
  color: string,
  path: string,
  settings: readonly Setting[],
): string | undefined {
  const theme = themeOf.exec(path)?.[1];
  let drawn = color.trim();
  for (let step = 0; step < farthest; step += 1) {
    const name = reference.exec(drawn)?.[1];
    if (name === undefined) {
      return drawn === '' ? undefined : drawn;
    }
    const held = settings.find(
      (setting) => setting.path === `colors.${theme}.${name}`,
    )?.value;
    if (typeof held !== 'string') {
      return undefined;
    }
    drawn = held.trim();
  }
  return undefined;
}

export const isColor = (color: string): boolean =>
  typeof CSS !== 'undefined' && CSS.supports('color', color);
