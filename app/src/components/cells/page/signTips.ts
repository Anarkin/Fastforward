import type { Box } from '../../../lib/shared/geometry';
import { blankSignOf } from './blankSigns';
import { invisibleParts } from '../../../lib/page/invisibles';
import { TipAnchor } from '../../../lib/page/tipAnchor';
import { characterTipText } from './characterNames';
import { strings } from '../../../lib/shared/strings';
import type { TextLine } from './lines';

export type TipOf = (
  row: TextLine,
  from: number,
  text: string,
) => string | undefined;

export function signedText(text: string): string {
  if (blankSignOf(text, true) === strings.symbols.invisible) {
    return text;
  }
  return (invisibleParts(text) ?? [])
    .filter((part) => part.hidden)
    .map((part) => part.text)
    .join('');
}

export const characterTipOf: TipOf = (_row, _from, text) => {
  const signed = signedText(text);
  return signed === '' ? undefined : characterTipText(signed);
};

export class SignTips {
  private readonly anchor: TipAnchor;

  constructor(page: Document) {
    this.anchor = new TipAnchor(page);
  }

  at(
    place: string,
    tip: string | undefined,
    box: Box,
  ): HTMLElement | undefined {
    return this.anchor.at(place, tip, box, { character: true });
  }

  clear(): void {
    this.anchor.clear();
  }
}
