const maxFormattedJsonChars = 10 * 1024 * 1024;

type JsonTokenKind =
  'openObj' | 'closeObj' | 'openArr' | 'closeArr' | 'colon' | 'comma' | 'atom';

type JsonToken = {
  readonly kind: JsonTokenKind;
  readonly raw: string;
};

function tokenizeValidJson(source: string): JsonToken[] {
  const tokens: JsonToken[] = [];
  let i = 0;
  while (i < source.length) {
    const ch = source[i] ?? '';
    if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n') {
      i += 1;
      continue;
    }
    if (ch === '{') {
      tokens.push({ kind: 'openObj', raw: '{' });
      i += 1;
      continue;
    }
    if (ch === '}') {
      tokens.push({ kind: 'closeObj', raw: '}' });
      i += 1;
      continue;
    }
    if (ch === '[') {
      tokens.push({ kind: 'openArr', raw: '[' });
      i += 1;
      continue;
    }
    if (ch === ']') {
      tokens.push({ kind: 'closeArr', raw: ']' });
      i += 1;
      continue;
    }
    if (ch === ':') {
      tokens.push({ kind: 'colon', raw: ':' });
      i += 1;
      continue;
    }
    if (ch === ',') {
      tokens.push({ kind: 'comma', raw: ',' });
      i += 1;
      continue;
    }
    if (ch === '"') {
      const start = i;
      i += 1;
      while (i < source.length) {
        const c = source[i] ?? '';
        if (c === '\\') {
          i += 2;
          continue;
        }
        if (c === '"') {
          i += 1;
          break;
        }
        i += 1;
      }
      tokens.push({ kind: 'atom', raw: source.slice(start, i) });
      continue;
    }
    const start = i;
    while (i < source.length) {
      const c = source[i] ?? '';
      if (
        c === ' ' ||
        c === '\t' ||
        c === '\r' ||
        c === '\n' ||
        c === '{' ||
        c === '}' ||
        c === '[' ||
        c === ']' ||
        c === ':' ||
        c === ','
      ) {
        break;
      }
      i += 1;
    }
    tokens.push({ kind: 'atom', raw: source.slice(start, i) });
  }
  return tokens;
}

export function formatJsonLossless(
  input: string,
  maxChars = maxFormattedJsonChars,
): string | undefined {
  const trimmed = input.trim();
  if (trimmed === '' || trimmed.length > maxChars) {
    return undefined;
  }
  try {
    JSON.parse(trimmed);
  } catch {
    return undefined;
  }

  const tokens = tokenizeValidJson(trimmed);
  const parts: string[] = [];
  let totalChars = 0;
  let depth = 0;
  const push = (piece: string): boolean => {
    totalChars += piece.length;
    if (totalChars > maxChars) {
      return false;
    }
    parts.push(piece);
    return true;
  };

  for (let idx = 0; idx < tokens.length; idx += 1) {
    const token = tokens[idx];
    if (token === undefined) {
      continue;
    }
    if (token.kind === 'openObj' || token.kind === 'openArr') {
      const closeKind = token.kind === 'openObj' ? 'closeObj' : 'closeArr';
      if (tokens[idx + 1]?.kind === closeKind) {
        if (!push(token.kind === 'openObj' ? '{}' : '[]')) {
          return undefined;
        }
        idx += 1;
        continue;
      }
      depth += 1;
      if (!push(`${token.raw}\n${'  '.repeat(depth)}`)) {
        return undefined;
      }
      continue;
    }
    if (token.kind === 'closeObj' || token.kind === 'closeArr') {
      depth = Math.max(0, depth - 1);
      if (!push(`\n${'  '.repeat(depth)}${token.raw}`)) {
        return undefined;
      }
      continue;
    }
    if (token.kind === 'colon') {
      if (!push(': ')) {
        return undefined;
      }
      continue;
    }
    if (token.kind === 'comma') {
      if (!push(`,\n${'  '.repeat(depth)}`)) {
        return undefined;
      }
      continue;
    }
    if (!push(token.raw)) {
      return undefined;
    }
  }

  return parts.join('');
}
