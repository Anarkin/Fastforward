import type { Sentence } from '../shared/sentences';

export const bullet = { bullet: true } as const;

export interface HintedChip {
  readonly said: Sentence;
  readonly hint: string;
}

export type ChipText = Sentence | typeof bullet | HintedChip;

export type ChipTexts = readonly ChipText[];

export const isBullet = (chip: ChipText): chip is typeof bullet =>
  chip === bullet;

export const hinted = (said: Sentence, hint: string): HintedChip => ({
  said,
  hint,
});

export const isHinted = (chip: ChipText): chip is HintedChip =>
  typeof chip === 'object' && 'hint' in chip;
