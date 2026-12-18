const geometry =
  /getBoundingClientRect|offset(?:Width|Height|Top|Left)|client(?:Width|Height)|scroll(?:Width|Height|Top|Left)/;

const tolerant = /\b(?:withinHalfDevicePixel|menuFit|nextLift)\(/;

export function roundsByItself(css: string): string[] {
  const rounded = /border(?:-[a-z]+)*-radius\s*:\s*([^;}]+)/g;
  const allowed =
    /var\(--radius\)|-\s*var\(--(?:bar-space|layer-edge|swatch-edge)\)|\binherit\b|50%|\b0(?:px)?\b|\b(?:max|calc)\b|[\s(),-]/g;
  return Array.from(css.matchAll(rounded), ([, value]) => value ?? '').filter(
    (value) => value.replaceAll(allowed, '') !== '',
  );
}

export function measuresIntoItsOwnState(text: string): number[] {
  const lines: number[] = [];
  for (const effect of text.matchAll(/\buse(?:Layout)?Effect\(/g)) {
    const arrow = text.indexOf('=>', effect.index);
    const open = text.indexOf('{', effect.index);
    if (text.slice(arrow + 2, open).trim() !== '') {
      continue;
    }
    let depth = 0;
    let end = open;
    for (; end < text.length; end++) {
      if (text[end] === '{') {
        depth++;
      } else if (text[end] === '}' && --depth === 0) {
        break;
      }
    }
    const body = text.slice(open, end);
    const listed = /^\}\s*,\s*\[([^\]]*)\]/.exec(text.slice(end))?.[1];
    const deps = (listed ?? '')
      .split(',')
      .map((name) => name.trim().split(/[.?]/)[0] ?? '');
    const stores = Array.from(
      body.matchAll(/\bset([A-Z]\w*)\(/g),
      ([, name = '']) => `${name.charAt(0).toLowerCase()}${name.slice(1)}`,
    );
    const again =
      listed === undefined
        ? stores.length > 0
        : stores.some((name) => deps.includes(name));
    if (geometry.test(body) && again && !tolerant.test(body)) {
      lines.push(
        text.slice(0, effect.index).split(String.fromCharCode(10)).length,
      );
    }
  }
  return lines;
}

export function titlesAnElement(text: string): boolean {
  for (const opened of text.matchAll(/<[a-z][a-z0-9]*(?=[\s/>])/g)) {
    let depth = 0;
    for (let at = opened.index + opened[0].length; at < text.length; at++) {
      const char = text[at];
      if (char === '{') {
        depth++;
      } else if (char === '}') {
        depth--;
      } else if (depth === 0 && char === '>') {
        break;
      } else if (
        depth === 0 &&
        /\s/.test(text[at - 1] ?? '') &&
        text.startsWith('title=', at)
      ) {
        return true;
      }
    }
  }
  return false;
}

function closingParen(text: string, open: number): number {
  let depth = 0;
  for (let at = open; at < text.length; at++) {
    if (text[at] === '(') {
      depth++;
    } else if (text[at] === ')' && --depth === 0) {
      return at;
    }
  }
  return text.length;
}

const fsStat = String.raw`\b(?:fs(?:\s*\.\s*promises)?|fsPromises|nodeFs(?:\s*\.\s*promises)?)\s*\.\s*(?:l|f)?stat(?:Sync)?`;

const nonInoMember =
  /^\s*\??\.\s*(?:isSymbolicLink|isDirectory|isFile|isBlockDevice|isCharacterDevice|isFIFO|isSocket|mode|size|nlink|uid|gid|rdev|blksize|blocks|(?:m|a|c|birth)time(?:Ms|Ns)?)\b/;

function destructuredStatNames(text: string): string[] {
  const names: string[] = [];
  const bindings = [
    ...text.matchAll(
      /\b(?:const|let|var)\s*\{([^}]*)\}\s*=\s*(?:fs(?:\s*\.\s*promises)?|fsPromises|nodeFs(?:\s*\.\s*promises)?)\b/g,
    ),
    ...text.matchAll(
      /\bimport\s*\{([^}]*)\}\s*from\s*['"](?:node:)?fs(?:\/promises)?['"]/g,
    ),
  ];
  for (const [, list = ''] of bindings) {
    for (const part of list.split(',')) {
      const match =
        /^\s*(?:l|f)?stat(?:Sync)?(?:\s*(?::|\bas\b)\s*([A-Za-z_$][\w$]*))?\s*$/.exec(
          part,
        );
      if (match) {
        const local = match[1] ?? part.trim();
        if (local !== '') {
          names.push(local);
        }
      }
    }
  }
  return [...new Set(names)];
}

export function floatInodeUses(text: string): string[] {
  const readsIno =
    /\.ino\b|\[['"]ino['"]\]|\bino\??\s*:\s*number\b|\{[^{}]*\bino\b(?:\s*[,}=]|\s*:\s*[A-Za-z_$])/;
  if (!readsIno.test(text)) {
    return [];
  }
  const found: string[] = [];
  if (/\bino\??\s*:\s*number\b/.test(text)) {
    found.push('ino: number');
  }
  if (/(?<![A-Za-z])Stats\b/.test(text)) {
    found.push('Stats');
  }
  const bareStat = new RegExp(
    String.raw`(?<!\btypeof\s+)${fsStat}\b(?!\s*(?:\(|\.\s*bind\b))`,
  );
  if (bareStat.test(text)) {
    found.push('bare stat reference');
  }
  const destructured = destructuredStatNames(text);
  const statCalls = new RegExp(
    String.raw`(?:${[
      fsStat,
      String.raw`\b(?:l|f)?statSync`,
      ...destructured.map((name) => String.raw`(?<!\.)\b${name}`),
    ].join('|')})\s*\(`,
    'g',
  );
  for (const call of text.matchAll(statCalls)) {
    const open = call.index + call[0].length - 1;
    const close = closingParen(text, open);
    const args = text.slice(open + 1, close);
    if (/\bbigint\s*:\s*true\b/.test(args)) {
      continue;
    }
    let after = text.slice(close + 1);
    const caught = /^\s*\.\s*catch\s*\(/.exec(after);
    if (caught) {
      const catchClose = closingParen(after, caught[0].length - 1);
      after = after.slice(catchClose + 1);
    }
    if (/(?<![A-Za-z0-9_$])\(\s*await\s+$/.test(text.slice(0, call.index))) {
      after = after.replace(/^\s*\)/, '');
    }
    if (!nonInoMember.test(after)) {
      found.push(text.slice(call.index, close + 1).replace(/\s+/g, ' '));
    }
  }
  return found;
}

export function declaredInCss(css: string): string[] {
  return Array.from(
    css.replaceAll(/\/\*[\s\S]*?\*\//g, '').matchAll(/--([\w-]+)\s*:/g),
    ([, name = '']) => name,
  );
}

export function declaredInPage(code: string): string[] {
  return [
    ...Array.from(
      code.matchAll(/\bsetProperty\(\s*['"]--([\w-]+)['"]/g),
      ([, name = '']) => name,
    ),
    ...Array.from(
      code.matchAll(/(?<!\breadonly\s+)['"]--([\w-]+)['"]:/g),
      ([, name = '']) => name,
    ),
    ...Array.from(
      code.matchAll(/\bvariable:\s*['"]--([\w-]+)['"]/g),
      ([, name = '']) => name,
    ),
  ];
}
