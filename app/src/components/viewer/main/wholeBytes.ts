import { strings } from '../../../lib/shared/strings';
import { isPrintable } from '../shared/byteText';

const digitCodes = Buffer.from('0123456789ABCDEF', 'latin1');

const spaceCode = 0x20;

export function hexPairs(bytes: Buffer): string {
  const written = Buffer.alloc(Math.max(0, bytes.length * 3 - 1), spaceCode);
  for (let at = 0; at < bytes.length; at++) {
    const byte = bytes.readUInt8(at);
    written[at * 3] = digitCodes.readUInt8(Math.trunc(byte / 16));
    written[at * 3 + 1] = digitCodes.readUInt8(byte % 16);
  }
  return written.toString('latin1');
}

export function wholeByteText(bytes: Buffer): string {
  const invisible = strings.symbols.invisible.charCodeAt(0);
  return Buffer.from(
    bytes.map((byte) => (isPrintable(byte) ? byte : invisible)),
  ).toString('latin1');
}
