import type { Sentence } from '../shared/sentences';

export interface HintedChip {
  readonly said: Sentence;
  readonly hint: string;
}

export type ChipText = Sentence | HintedChip;

export type ChipTexts = readonly ChipText[];

export const hinted = (said: Sentence, hint: string): HintedChip => ({
  said,
  hint,
});

export const isHinted = (chip: ChipText): chip is HintedChip =>
  typeof chip === 'object' && 'hint' in chip;
