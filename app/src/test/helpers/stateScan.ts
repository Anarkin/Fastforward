import { tools } from '../../shell/shared/tools';

const storeHookNames = [
  'Shell',
  'Store',
  'OverlayState',
  ...tools.map((tool) => `${tool.charAt(0).toUpperCase()}${tool.slice(1)}`),
];

const storeSelectPattern = new RegExp(
  String.raw`\bconst\s+(\w+)\s*(?::[^=]*)?=\s*use(?:${storeHookNames.join('|')})\b`,
  'g',
);

export function statesIn(text: string): string[] {
  const named = [
    ...text.matchAll(
      /\bconst\s+(\[[^\]]*\]|\w+)\s*(?::[^=]*)?=\s*use(?:State|Reducer)\b/g,
    ),
  ].map(([, held = '']) => {
    const [first = '', setter = ''] = held.startsWith('[')
      ? held
          .slice(1, -1)
          .split(/,(?![^{]*\})/)
          .map((part) => part.trim())
      : [held];
    return /^\w+$/.test(first)
      ? first
      : setter.replace(/^set(\w)/, (_, letter: string) => letter.toLowerCase());
  });
  const calls = text.match(/\buse(?:State|Reducer)\s*[<(]/g)?.length ?? 0;
  return calls === named.length ? named : [...named, '?'];
}

function argumentAt(text: string, open: number): string {
  let depth = 0;
  for (let at = open; at < text.length; at++) {
    const char = text[at];
    if (char === '(') {
      depth += 1;
    } else if (char === ')') {
      depth -= 1;
      if (depth === 0) {
        return text.slice(open + 1, at);
      }
    }
  }
  return text.slice(open + 1);
}

export function seededFromStore(text: string): string[] {
  const actions = [
    ...text.matchAll(/const\s*\{([^}]*)\}\s*=\s*use\w*Actions\(\)/g),
  ].flatMap(([, names = '']) =>
    names
      .split(',')
      .map((name) => name.split(':').at(-1)?.trim() ?? '')
      .filter((name) => name !== ''),
  );
  const selected = [...text.matchAll(storeSelectPattern)].map(
    ([, name = '']) => name,
  );
  const reads = new RegExp(
    [String.raw`\.getState\(\)`, String.raw`\buse[A-Z]\w*\(`]
      .concat(actions.map((name) => String.raw`\b${name}\(`))
      .concat(selected.map((name) => String.raw`(?<![.\w])${name}\b(?!\s*:)`))
      .join('|'),
  );
  return [
    ...text.matchAll(
      /\bconst\s+(\[[^\]]*\]|\w+)\s*(?::[^=]*)?=\s*use(?:State|Reducer)\s*(?:<[^(]*>)?\(/g,
    ),
  ].flatMap((match) => {
    const open = match.index + match[0].length - 1;
    return reads.test(argumentAt(text, open)) ? [match[1] ?? '?'] : [];
  });
}

function splitArguments(text: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let at = 0; at < text.length; at += 1) {
    const char = text[at];
    if (char === '(' || char === '[' || char === '{') {
      depth += 1;
    } else if (char === ')' || char === ']' || char === '}') {
      depth -= 1;
    } else if (char === ',' && depth === 0) {
      parts.push(text.slice(start, at).trim());
      start = at + 1;
    }
  }
  const last = text.slice(start).trim();
  if (last !== '') {
    parts.push(last);
  }
  return parts;
}

function topLevelArrow(text: string): number {
  let depth = 0;
  for (let at = 0; at < text.length - 1; at += 1) {
    const char = text[at];
    if (char === '(' || char === '[' || char === '{') {
      depth += 1;
    } else if (char === ')' || char === ']' || char === '}') {
      depth -= 1;
    } else if (depth === 0 && char === '=' && text[at + 1] === '>') {
      return at;
    }
  }
  return -1;
}

function selectorIsBroad(selector: string): boolean {
  const arrow = topLevelArrow(selector);
  if (arrow === -1) {
    return false;
  }
  const params = selector.slice(0, arrow).trim();
  const body = selector.slice(arrow + 2).trim();
  if (/^(?:\(\s*\{|\[|\{\s*return\s*(?:\{|\[))/.test(body)) {
    return true;
  }
  const param = /^(?:\(\s*)?([A-Za-z_$][\w$]*)(?:\s*:[^)]*)?\s*\)?$/.exec(
    params,
  )?.[1];
  if (param === undefined) {
    return false;
  }
  const escaped = param.replaceAll('$', '\\$');
  const identity = new RegExp(
    String.raw`^(?:${escaped}|\{\s*return\s+${escaped}\s*;?\s*\})$`,
  );
  return identity.test(body);
}

export function broadStoreReads(
  text: string,
  storeHooks: readonly string[],
  twoArgHooks: readonly string[] = ['Store', 'OverlayState'],
): string[] {
  const twoArg = new Set(twoArgHooks);
  const calls = new RegExp(
    String.raw`\buse(${[...twoArgHooks, ...storeHooks].join('|')})(?:<[^(]*>)?\(`,
    'g',
  );
  const found: string[] = [];
  for (const call of text.matchAll(calls)) {
    const hook = call[1] ?? '';
    const open = call.index + call[0].length - 1;
    const rawArgs = argumentAt(text, open);
    const args = splitArguments(rawArgs);
    const broad = twoArg.has(hook)
      ? args.length < 2 || selectorIsBroad(args[1] ?? '')
      : args.length < 1 || selectorIsBroad(args[0] ?? '');
    if (broad) {
      found.push(`${call[0]}${rawArgs.trim().replace(/\s+/g, ' ')})`);
    }
  }
  return found;
}

export function exportsOtherThanComponents(text: string): number {
  const declarations = [
    ...text.matchAll(
      /^export (?:async )?(function|const|let|class|enum) ([A-Za-z_$][\w$]*)/gm,
    ),
  ].filter(
    ([, kind, name = '']) =>
      !/^[A-Z]/.test(name) ||
      (kind === 'class' &&
        !new RegExp(
          `class ${name}\\b[^{]*\\bextends (?:React\\.)?(?:Pure)?Component\\b`,
        ).test(text)),
  ).length;
  const reexports = [...text.matchAll(/^export\s+\{([^}]*)\}/gm)].reduce(
    (count, [, names = '']) =>
      count +
      names
        .split(',')
        .map((part) => part.trim())
        .filter((part) => part !== '' && !/^type\s+/.test(part))
        .map(
          (part) =>
            part
              .split(/\s+as\s+/)
              .at(-1)
              ?.trim() ?? '',
        )
        .filter((name) => !/^[A-Z]/.test(name)).length,
    0,
  );
  const starExports = [...text.matchAll(/^export\s+\*(?!\s+type\b)/gm)].length;
  const defaultExports = [
    ...text.matchAll(/^export\s+default\s+([^\n]+)/gm),
  ].filter(([, rest = '']) => {
    const fn = /^(?:async\s+)?function\s+([A-Z][\w$]*)/.exec(rest);
    if (fn !== null) {
      return false;
    }
    const cls = /^class\s+([A-Z][\w$]*)\b/.exec(rest);
    if (cls !== null) {
      return !new RegExp(
        `class ${cls[1]}\\b[^{]*\\bextends (?:React\\.)?(?:Pure)?Component\\b`,
      ).test(text);
    }
    return true;
  }).length;
  return declarations + reexports + starExports + defaultExports;
}

export function createStoreCalls(text: string): number {
  let count = 0;
  for (const match of text.matchAll(/\bcreateStore\b/g)) {
    let at = match.index + match[0].length;
    while (at < text.length && /\s/.test(text[at] ?? '')) {
      at += 1;
    }
    if (text[at] === '<') {
      let depth = 0;
      while (at < text.length) {
        const char = text[at];
        if (char === '<') {
          depth += 1;
        } else if (char === '>' && text[at - 1] !== '=') {
          depth -= 1;
          if (depth === 0) {
            at += 1;
            break;
          }
        }
        at += 1;
      }
      while (at < text.length && /\s/.test(text[at] ?? '')) {
        at += 1;
      }
    }
    if (text[at] === '(') {
      count += 1;
    }
  }
  return count;
}
