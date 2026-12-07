export interface TerminalSettings {
  readonly shell: string;
  readonly shellArgs: readonly string[];
  readonly scrollback: number;
  readonly minimumContrastRatio: number;
}

export const scrollbackBounds = [0, 100_000] as const;

export const contrastRatioBounds = [1, 21] as const;

export function scrollbackLines(value: number): number {
  const [min, max] = scrollbackBounds;
  return Number.isFinite(value)
    ? Math.min(max, Math.max(min, Math.round(value)))
    : min;
}

export function contrastRatio(value: number): number {
  const [min, max] = contrastRatioBounds;
  return Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : min;
}
