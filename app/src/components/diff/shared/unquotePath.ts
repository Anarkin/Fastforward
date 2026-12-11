const escapes = new Map<string, number>([
  ['a', 7],
  ['b', 8],
  ['t', 9],
  ['n', 10],
  ['v', 11],
  ['f', 12],
  ['r', 13],
  ['"', 34],
  ['\\', 92],
]);

function pushUtf8(bytes: number[], char: string): void {
  const cp = char.codePointAt(0);
  if (cp === undefined) {
    return;
  }
  if (cp < 0x80) {
    bytes.push(cp);
  } else if (cp < 0x800) {
    bytes.push(0xc0 | (cp >> 6), 0x80 | (cp & 0x3f));
  } else if (cp < 0x10000) {
    bytes.push(
      0xe0 | (cp >> 12),
      0x80 | ((cp >> 6) & 0x3f),
      0x80 | (cp & 0x3f),
    );
  } else {
    bytes.push(
      0xf0 | (cp >> 18),
      0x80 | ((cp >> 12) & 0x3f),
      0x80 | ((cp >> 6) & 0x3f),
      0x80 | (cp & 0x3f),
    );
  }
}

function decodeUtf8(bytes: readonly number[]): string {
  let out = '';
  for (let i = 0; i < bytes.length;) {
    const b0 = bytes[i];
    if (b0 < 0x80) {
      out += String.fromCharCode(b0);
      i += 1;
      continue;
    }
    if (b0 >= 0xc2 && b0 <= 0xdf && i + 1 < bytes.length) {
      const b1 = bytes[i + 1];
      if ((b1 & 0xc0) === 0x80) {
        out += String.fromCodePoint(((b0 & 0x1f) << 6) | (b1 & 0x3f));
        i += 2;
        continue;
      }
    } else if (b0 >= 0xe0 && b0 <= 0xef && i + 2 < bytes.length) {
      const b1 = bytes[i + 1];
      const b2 = bytes[i + 2];
      const minB1 = b0 === 0xe0 ? 0xa0 : 0x80;
      const maxB1 = b0 === 0xed ? 0x9f : 0xbf;
      if (b1 >= minB1 && b1 <= maxB1 && (b2 & 0xc0) === 0x80) {
        out += String.fromCodePoint(
          ((b0 & 0x0f) << 12) | ((b1 & 0x3f) << 6) | (b2 & 0x3f),
        );
        i += 3;
        continue;
      }
    } else if (b0 >= 0xf0 && b0 <= 0xf4 && i + 3 < bytes.length) {
      const b1 = bytes[i + 1];
      const b2 = bytes[i + 2];
      const b3 = bytes[i + 3];
      const minB1 = b0 === 0xf0 ? 0x90 : 0x80;
      const maxB1 = b0 === 0xf4 ? 0x8f : 0xbf;
      if (
        b1 >= minB1 &&
        b1 <= maxB1 &&
        (b2 & 0xc0) === 0x80 &&
        (b3 & 0xc0) === 0x80
      ) {
        out += String.fromCodePoint(
          ((b0 & 0x07) << 18) |
            ((b1 & 0x3f) << 12) |
            ((b2 & 0x3f) << 6) |
            (b3 & 0x3f),
        );
        i += 4;
        continue;
      }
    }
    out += '\ufffd';
    i += 1;
  }
  return out;
}

export function unquotePath(path: string): string {
  if (path.length < 2 || !path.startsWith('"') || !path.endsWith('"')) {
    return path;
  }
  const bytes: number[] = [];
  const inner = Array.from(path.slice(1, -1));
  for (let i = 0; i < inner.length; i++) {
    const char = inner[i];
    if (char !== '\\') {
      pushUtf8(bytes, char);
      continue;
    }
    const next = inner[++i];
    if (next === undefined) {
      bytes.push(0x5c);
      break;
    }
    if (/^[0-7]$/.test(next)) {
      let digits = next;
      while (digits.length < 3 && /^[0-7]$/.test(inner[i + 1] ?? '')) {
        digits += inner[++i];
      }
      bytes.push(Number.parseInt(digits, 8) & 0xff);
    } else {
      const escaped = escapes.get(next);
      if (escaped !== undefined) {
        bytes.push(escaped);
      } else {
        pushUtf8(bytes, next);
      }
    }
  }
  return decodeUtf8(bytes);
}
