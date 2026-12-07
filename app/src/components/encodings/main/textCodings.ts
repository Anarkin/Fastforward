import type { TextEncoding } from '../shared/textEncodings';

export interface TextCoding {
  readonly encoding: TextEncoding;
  readonly unit: 1 | 2;
  readonly newline: Buffer;
  readonly carriageReturn: Buffer;
  readonly decode: (bytes: Buffer) => string;
  readonly boundaryBefore: (bytes: Buffer, at: number) => number;
}

const continuation = (byte: number | undefined) =>
  byte !== undefined && (byte & 0xc0) === 0x80;

function utf8LeadLength(byte: number): number {
  if (byte >= 0xc2 && byte <= 0xdf) {
    return 2;
  }
  if (byte >= 0xe0 && byte <= 0xef) {
    return 3;
  }
  if (byte >= 0xf0 && byte <= 0xf4) {
    return 4;
  }
  return 1;
}

export function utf8BoundaryBefore(bytes: Uint8Array, at: number): number {
  const end = Math.max(0, Math.min(at, bytes.length));
  for (let back = 1; back <= Math.min(3, end); back++) {
    const byte = bytes[end - back] ?? 0;
    if (!continuation(byte)) {
      return utf8LeadLength(byte) > back ? end - back : end;
    }
  }
  return end;
}

export const utf8: TextCoding = {
  encoding: 'utf-8',
  unit: 1,
  newline: Buffer.from([0x0a]),
  carriageReturn: Buffer.from([0x0d]),
  decode: (bytes) => bytes.toString('utf8'),
  boundaryBefore: utf8BoundaryBefore,
};

function singleByte(encoding: TextEncoding): TextCoding {
  const decoder = new TextDecoder(encoding);
  return {
    encoding,
    unit: 1,
    newline: utf8.newline,
    carriageReturn: utf8.carriageReturn,
    decode: (bytes) => decoder.decode(bytes),
    boundaryBefore: (_bytes, at) => at,
  };
}

export const high = (value: number) => value >= 0xd800 && value <= 0xdbff;

function utf16(encoding: 'utf-16le' | 'utf-16be'): TextCoding {
  const little = encoding === 'utf-16le';
  const decoder = new TextDecoder(encoding, { ignoreBOM: true });
  const unitOf = (code: number) => Buffer.from(little ? [code, 0] : [0, code]);
  const valueAt = (bytes: Buffer, index: number) =>
    little
      ? (bytes[index] ?? 0) | ((bytes[index + 1] ?? 0) << 8)
      : ((bytes[index] ?? 0) << 8) | (bytes[index + 1] ?? 0);
  return {
    encoding,
    unit: 2,
    newline: unitOf(0x0a),
    carriageReturn: unitOf(0x0d),
    decode: (bytes) => decoder.decode(bytes),
    boundaryBefore: (bytes, at) => {
      const index = at - (at % 2);
      return index >= 2 && high(valueAt(bytes, index - 2)) ? index - 2 : index;
    },
  };
}

const codings = new Map<TextEncoding, TextCoding>();

export function codingOf(encoding: TextEncoding): TextCoding {
  let coding = codings.get(encoding);
  if (coding === undefined) {
    coding =
      encoding === 'utf-8'
        ? utf8
        : encoding === 'utf-16le' || encoding === 'utf-16be'
          ? utf16(encoding)
          : singleByte(encoding);
    codings.set(encoding, coding);
  }
  return coding;
}
