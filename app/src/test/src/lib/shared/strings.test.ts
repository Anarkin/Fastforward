import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { suite, test } from 'vitest';
import { strings } from '../../../../lib/shared/strings';

function keysOf(value: object, at: readonly string[] = []): string[][] {
  return Object.entries(value).flatMap(([key, child]: [string, unknown]) =>
    isBranch(child) ? keysOf(child, [...at, key]) : [[...at, key]],
  );
}

function textsOf(value: object): string[] {
  return Object.values(value).flatMap((child: unknown) =>
    typeof child === 'object' && child !== null
      ? textsOf(child)
      : typeof child === 'string'
        ? [child]
        : [],
  );
}

const escaped = (key: string) => key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const source = path.join(__dirname, '../../../..');
const own = path.join('lib', 'shared', 'strings.ts');

const codeFiles = fs
  .readdirSync(source, { recursive: true, encoding: 'utf8' })
  .filter(
    (file) => /\.tsx?$/.test(file) && !file.startsWith('test') && file !== own,
  )
  .map((file) => ({
    file: file.replaceAll('\\', '/'),
    text: fs.readFileSync(path.join(source, file), 'utf8'),
  }));

const literalOpens = String.raw`['"\x60]`;

const textsOutsideTheDictionary = [
  new RegExp(
    String.raw`\blog\??\.(?:info|warn|error)\(\s*${literalOpens}`,
    'g',
  ),
  new RegExp(
    String.raw`\bnotice\(\s*(?:(?!'(?:info|error)'\s*,)|'(?:info|error)'\s*,\s*)${literalOpens}`,
    'g',
  ),
  new RegExp(String.raw`\bmessage:\s*${literalOpens}`, 'g'),
];

function isBranch(value: unknown): value is object {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function branchAt(value: unknown, dotPath: string): unknown {
  if (dotPath === '') {
    return value;
  }
  let current: unknown = value;
  for (const part of dotPath.split('.')) {
    if (!isBranch(current)) {
      return undefined;
    }
    current = Reflect.get(current, part);
  }
  return current;
}

function joinedPath(prefix: string, suffix: string): string {
  if (prefix === '') {
    return suffix;
  }
  return suffix === '' ? prefix : `${prefix}.${suffix}`;
}

function referencesIn(text: string): {
  readonly referenced: readonly string[];
  readonly dynamic: readonly string[];
} {
  const referenced = new Set<string>();
  const dynamic = new Set<string>();
  const aliases = new Map<string, string>([['strings', '']]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const [alias, prefix] of aliases) {
      const name = escaped(alias);
      const destructured = new RegExp(
        String.raw`\{([^{}]*)\}\s*=\s*(?<!(?<!\.\.)\.)\b${name}((?:\.[A-Za-z_$][\w$]*)*)\b(?!\.)`,
        'g',
      );
      for (const [, names = '', chain = ''] of text.matchAll(destructured)) {
        const base = joinedPath(prefix, chain.slice(1));
        for (const entry of names.split(',')) {
          const match =
            /^\s*([A-Za-z_$][\w$]*)(?:\s*:\s*([A-Za-z_$][\w$]*))?\s*(?:=[\s\S]*)?$/.exec(
              entry,
            );
          if (!match) {
            continue;
          }
          const prop = match[1] ?? '';
          const local = match[2] ?? prop;
          const target = joinedPath(base, prop);
          if (isBranch(branchAt(strings, target))) {
            if (!aliases.has(local)) {
              aliases.set(local, target);
              grew = true;
            }
          } else {
            referenced.add(target);
          }
        }
      }
      const assigned = new RegExp(
        String.raw`\b(?:const|let)\s+([A-Za-z_$][\w$]*)(?:\s*:\s*[^=]+)?\s*=\s*(?<!(?<!\.\.)\.)\b${name}((?:\.[A-Za-z_$][\w$]*)+)\b(?!\.)`,
        'g',
      );
      for (const [, local = '', chain = ''] of text.matchAll(assigned)) {
        const target = joinedPath(prefix, chain.slice(1));
        if (isBranch(branchAt(strings, target))) {
          if (!aliases.has(local)) {
            aliases.set(local, target);
            grew = true;
          }
        } else {
          referenced.add(target);
        }
      }
    }
  }
  for (const [alias, prefix] of aliases) {
    const name = escaped(alias);
    const members = new RegExp(
      String.raw`(?<!(?<!\.\.)\.)\b${name}((?:\.[A-Za-z_$][\w$]*)+)`,
      'g',
    );
    for (const match of text.matchAll(members)) {
      const target = joinedPath(prefix, (match[1] ?? '').slice(1));
      referenced.add(target);
      const before = text.slice(Math.max(0, match.index - 24), match.index);
      if (isBranch(branchAt(strings, target)) && /[?:,(]\s*$/.test(before)) {
        dynamic.add(target);
      }
    }
    const indexed = new RegExp(
      String.raw`(?<!(?<!\.\.)\.)\b${name}((?:\.[A-Za-z_$][\w$]*)*)\s*\[`,
      'g',
    );
    for (const [, chain = ''] of text.matchAll(indexed)) {
      const target = joinedPath(prefix, chain.slice(1));
      if (target !== '') {
        dynamic.add(target);
      }
    }
    if (
      prefix !== '' &&
      new RegExp(String.raw`[(,]\s*${name}\s*[,)]`).test(text)
    ) {
      dynamic.add(prefix);
    }
    const passed = new RegExp(
      String.raw`[(,]\s*${name}((?:\.[A-Za-z_$][\w$]*)+)\s*[,)]`,
      'g',
    );
    for (const [, chain = ''] of text.matchAll(passed)) {
      const target = joinedPath(prefix, chain.slice(1));
      if (isBranch(branchAt(strings, target))) {
        dynamic.add(target);
      }
    }
  }
  return { referenced: [...referenced], dynamic: [...dynamic] };
}

suite('Strings', () => {
  test('uses every string, so none is translated for nothing', () => {
    assert.deepStrictEqual(
      referencesIn(
        'function f(other) { const { commander } = strings; return [...commander.archiveLines(a), other.commander.goToBookmark]; }',
      ),
      { referenced: ['commander.archiveLines'], dynamic: [] },
    );
    const referenced = new Set<string>();
    const dynamic = new Set<string>();
    for (const { text } of codeFiles) {
      const found = referencesIn(text);
      for (const each of found.referenced) {
        referenced.add(each);
      }
      for (const each of found.dynamic) {
        dynamic.add(each);
      }
    }
    const used = (keys: readonly string[]) =>
      referenced.has(keys.join('.')) ||
      keys.some((_, end) => dynamic.has(keys.slice(0, end + 1).join('.')));
    assert.deepStrictEqual(
      keysOf(strings)
        .filter((keys) => !used(keys))
        .map((keys) => keys.join('.')),
      [],
    );
  });

  test('takes the text of every line of the log and every notice from the dictionary, so none is left out of a translation', () => {
    assert.deepStrictEqual(
      codeFiles.flatMap(({ file, text }) =>
        textsOutsideTheDictionary.flatMap((pattern) =>
          Array.from(text.matchAll(pattern), (match) => {
            const line = text.slice(0, match.index).split('\n').length;
            return `${file}:${line}`;
          }),
        ),
      ),
      [],
    );
  });

  test('wraps no name of a sentence in quotes, as a name may hold quotes itself, leaving the quotes to plainOf where nothing can be styled', () => {
    const quotedPlaceholder = /(["'‘“])\$\{.*?\}(["'’”])/;
    assert.deepStrictEqual(
      [own, path.join('lib', 'shared', 'sentences.ts')].map((file) =>
        fs
          .readFileSync(path.join(source, file), 'utf8')
          .split('\n')
          .filter((line) => quotedPlaceholder.test(line))
          .map((line) => line.trim()),
      ),
      [[], ['const quoted = (name: string) => `"${name}"`;']],
    );
  });

  test('names no keys in parentheses, as they read Ctrl on macOS too, while the shortcuts screen lists the right ones', () => {
    const keys = Object.values(strings.keys).map(escaped).join('|');
    const hint = new RegExp(`\\([^)]*(?<!\\w)(?:${keys}|Cmd)(?!\\w)[^)]*\\)`);
    const texts = textsOf(strings);
    assert.ok(texts.includes(strings.actions.newTab));
    assert.deepStrictEqual(
      texts.filter((text) => hint.test(text)),
      [],
    );
  });
});
