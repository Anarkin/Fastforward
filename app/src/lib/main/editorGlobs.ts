type Node =
  | { readonly kind: 'char'; readonly test: (character: string) => boolean }
  | { readonly kind: 'star'; readonly slash: boolean }
  | { readonly kind: 'number'; readonly low: number; readonly high: number }
  | { readonly kind: 'seq'; readonly items: readonly Node[] }
  | { readonly kind: 'alt'; readonly options: readonly Node[] };

type State =
  | { readonly kind: 'end' }
  | {
      readonly kind: 'char';
      readonly test: (character: string) => boolean;
      readonly next: number;
    }
  | { readonly kind: 'split'; readonly to: number[] }
  | {
      readonly kind: 'number';
      readonly low: number;
      readonly high: number;
      readonly next: number;
    };

interface Matcher {
  readonly states: readonly State[];
  readonly start: number;
}

const mostDigits = 15;

const mostGlobs = 500;

const maxGlobLength = 4096;

const maxBraceDepth = 32;

const numberRange = /^(-?\d{1,15})\.\.(-?\d{1,15})$/;

interface Delimiters {
  readonly classEnd: Int32Array;
  readonly braceEnd: Int32Array;
}

function delimitersOf(chars: readonly string[]): Delimiters {
  const { length } = chars;
  const escaped = new Uint8Array(length);
  const braceEnd = new Int32Array(length).fill(-1);
  const stack: number[] = [];
  for (let at = 0; at < length; at++) {
    const ch = chars[at];
    if (ch === '\\') {
      if (at + 1 < length) {
        escaped[at + 1] = 1;
        at++;
      }
    } else if (ch === '{') {
      stack.push(at);
    } else if (ch === '}') {
      const open = stack.pop();
      if (open !== undefined) {
        braceEnd[open] = at;
      }
    }
  }
  const classEnd = new Int32Array(length).fill(-1);
  let nextBracket = -1;
  for (let at = length - 1; at >= 0; at--) {
    classEnd[at] = nextBracket;
    if (chars[at] === ']' && escaped[at] === 0) {
      nextBracket = at;
    }
  }
  return { classEnd, braceEnd };
}

const literal = (character: string): Node => ({
  kind: 'char',
  test: (each) => each === character,
});

const anyFolders: Node = {
  kind: 'alt',
  options: [
    { kind: 'seq', items: [] },
    { kind: 'seq', items: [{ kind: 'star', slash: true }, literal('/')] },
  ],
};

const notSlash = (character: string): boolean => character !== '/';

function classOf(inside: readonly string[]): (character: string) => boolean {
  const negated = inside[0] === '!';
  const items = negated ? inside.slice(1) : inside;
  const ranges: (readonly [string, string])[] = [];
  for (let at = 0; at < items.length; at++) {
    if (items[at] === '\\' && at + 1 < items.length) {
      at++;
    }
    const low = items[at] ?? '';
    if (items[at + 1] === '-' && at + 2 < items.length) {
      ranges.push([low, items[at + 2] ?? low]);
      at += 2;
    } else {
      ranges.push([low, low]);
    }
  }
  const within = (character: string) =>
    ranges.some(([low, high]) => character >= low && character <= high);
  return negated
    ? (character) => notSlash(character) && !within(character)
    : within;
}

function parts(chars: readonly string[], from: number, to: number) {
  const found: (readonly [number, number])[] = [];
  let depth = 0;
  let start = from;
  for (let at = from; at < to; at++) {
    if (chars[at] === '\\') {
      at++;
    } else if (chars[at] === '{') {
      depth++;
    } else if (chars[at] === '}') {
      depth--;
    } else if (chars[at] === ',' && depth === 0) {
      found.push([start, at]);
      start = at + 1;
    }
  }
  found.push([start, to]);
  return found;
}

function braced(
  chars: readonly string[],
  delimiters: Delimiters,
  from: number,
  to: number,
  depth: number,
): Node {
  const range = numberRange.exec(chars.slice(from, to).join(''));
  if (range !== null) {
    const [one, other] = [Number(range[1]), Number(range[2])];
    return {
      kind: 'number',
      low: Math.min(one, other),
      high: Math.max(one, other),
    };
  }
  const options = parts(chars, from, to);
  if (options.length < 2) {
    return {
      kind: 'seq',
      items: [
        literal('{'),
        parsed(chars, delimiters, from, to, depth + 1),
        literal('}'),
      ],
    };
  }
  return {
    kind: 'alt',
    options: options.map(([start, end]) =>
      parsed(chars, delimiters, start, end, depth + 1),
    ),
  };
}

function parsed(
  chars: readonly string[],
  delimiters: Delimiters,
  from: number,
  to: number,
  depth: number,
): Node {
  const items: Node[] = [];
  for (let at = from; at < to; at++) {
    const character = chars[at] ?? '';
    if (character === '\\' && at + 1 < to) {
      at++;
      items.push(literal(chars[at] ?? ''));
    } else if (character === '*') {
      const both = at + 1 < to && chars[at + 1] === '*';
      const startsFolder = at === 0 || chars[at - 1] === '/';
      if (both && startsFolder && at + 2 < to && chars[at + 2] === '/') {
        items.push(anyFolders);
        at += 2;
        continue;
      }
      items.push({ kind: 'star', slash: both });
      at += both ? 1 : 0;
    } else if (character === '?') {
      items.push({ kind: 'char', test: notSlash });
    } else if (character === '[' && at + 1 < to) {
      const end = delimiters.classEnd[at + 1] ?? -1;
      if (end !== -1 && end < to) {
        items.push({ kind: 'char', test: classOf(chars.slice(at + 1, end)) });
        at = end;
      } else {
        items.push(literal(character));
      }
    } else if (character === '{' && depth < maxBraceDepth) {
      const end = delimiters.braceEnd[at] ?? -1;
      if (end > at + 1 && end < to) {
        items.push(braced(chars, delimiters, at + 1, end, depth));
        at = end;
      } else {
        items.push(literal(character));
      }
    } else {
      items.push(literal(character));
    }
  }
  return { kind: 'seq', items };
}

function compiled(node: Node, next: number, states: State[]): number {
  switch (node.kind) {
    case 'char':
      states.push({ kind: 'char', test: node.test, next });
      return states.length - 1;
    case 'number':
      states.push({ kind: 'number', low: node.low, high: node.high, next });
      return states.length - 1;
    case 'seq':
      return node.items.reduceRight(
        (after, item) => compiled(item, after, states),
        next,
      );
    case 'alt': {
      const to = node.options.map((option) => compiled(option, next, states));
      states.push({ kind: 'split', to });
      return states.length - 1;
    }
    case 'star': {
      const loop = states.length;
      states.push({ kind: 'split', to: [loop + 1, next] });
      states.push({
        kind: 'char',
        test: node.slash ? () => true : notSlash,
        next: loop,
      });
      return loop;
    }
    default:
      return node satisfies never;
  }
}

function numberEnds(
  chars: readonly string[],
  at: number,
  low: number,
  high: number,
): number[] {
  const signed = chars[at] === '-' ? 1 : 0;
  const ends: number[] = [];
  let digits = '';
  for (
    let end = at + signed;
    end < chars.length && end - at - signed < mostDigits;
    end++
  ) {
    const character = chars[end] ?? '';
    if (character < '0' || character > '9') {
      break;
    }
    digits += character;
    const value = Number(digits) * (signed === 1 ? -1 : 1);
    const canonical = digits === '0' ? signed === 0 : !digits.startsWith('0');
    if (canonical && value >= low && value <= high) {
      ends.push(end + 1);
    }
  }
  return ends;
}

function matcherOf(glob: string): Matcher {
  const anchored = glob.startsWith('/');
  const chars = Array.from(anchored ? glob.slice(1) : glob);
  const delimiters = delimitersOf(chars);
  const body = parsed(chars, delimiters, 0, chars.length, 0);
  const node: Node =
    anchored || chars.includes('/')
      ? body
      : {
          kind: 'seq',
          items: [anyFolders, body],
        };
  const states: State[] = [{ kind: 'end' }];
  return { states, start: compiled(node, 0, states) };
}

function matched({ states, start }: Matcher, text: string): boolean {
  const chars = Array.from(text);
  const waiting = new Map<number, Set<number>>([[0, new Set([start])]]);
  const add = (at: number, state: number) => {
    const set = waiting.get(at) ?? new Set<number>();
    waiting.set(at, set.add(state));
  };
  for (let at = 0; at <= chars.length; at++) {
    const here = waiting.get(at);
    waiting.delete(at);
    const stack = [...(here ?? [])];
    const seen = new Set<number>();
    for (let index = stack.pop(); index !== undefined; index = stack.pop()) {
      const state = states[index];
      if (seen.has(index) || state === undefined) {
        continue;
      }
      seen.add(index);
      switch (state.kind) {
        case 'end':
          if (at === chars.length) {
            return true;
          }
          break;
        case 'split':
          stack.push(...state.to);
          break;
        case 'char':
          if (at < chars.length && state.test(chars[at] ?? '')) {
            add(at + 1, state.next);
          }
          break;
        case 'number':
          for (const end of numberEnds(chars, at, state.low, state.high)) {
            add(end, state.next);
          }
          break;
        default:
          state satisfies never;
      }
    }
  }
  return false;
}

const kept = new Map<string, Matcher>();

export function globMatches(glob: string, file: string): boolean {
  if (glob.length > maxGlobLength) {
    return false;
  }
  let matcher = kept.get(glob);
  if (matcher === undefined) {
    if (kept.size >= mostGlobs) {
      kept.clear();
    }
    matcher = matcherOf(glob);
    kept.set(glob, matcher);
  }
  return matched(matcher, file);
}
