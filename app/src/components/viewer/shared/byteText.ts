import { lastPrintable } from '../../../lib/shared/characterCodes';
import { strings } from '../../../lib/shared/strings';

const firstPrintable = 0x20;
export const isPrintable = (byte: number): boolean =>
  byte >= firstPrintable && byte <= lastPrintable;

export function byteText(bytes: Iterable<number>): string {
  let text = '';
  for (const byte of bytes) {
    text += isPrintable(byte)
      ? String.fromCharCode(byte)
      : strings.symbols.invisible;
  }
  return text;
}
