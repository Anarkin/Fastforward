import { markCharacter } from '../../../components/encodings/shared/byteOrderMarks';
import type { JsonObject } from '../../../lib/main/json';

export interface Layout {
  readonly style: 'objectsALine' | 'indented' | 'oneLine';
  readonly indent: string;
  readonly ending: '\n' | '\r\n';
  readonly finalEnding: boolean;
  readonly bom: boolean;
  readonly kept: ReadonlyMap<string, string>;
}

const emptyObject = /^\{\s*\}$/;

const objectStartingALine = /^[ \t]*\{"/m;

const keyWithoutSpace = /^[ \t]+"(?:[^"\\]|\\.)*":[^ ]/m;

const firstIndent = /^([ \t]+)\S/m;

const itemLine = /^[ \t]*(\{.*\}),?$/;

const valueLine = /^[ \t]*("(?:[^"\\]|\\.)*"):([^[].*?),?$/;

const itemKey = (item: unknown): string => `item ${JSON.stringify(item)}`;

const valueKey = (key: string, value: unknown): string =>
  `value ${JSON.stringify(key)}:${JSON.stringify(value)}`;

function parsedOr(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

function keptLines(body: string): Map<string, string> {
  const kept = new Map<string, string>();
  for (const line of body.split(/\r?\n/)) {
    const item = itemLine.exec(line)?.[1];
    if (item !== undefined) {
      const parsed = parsedOr(item);
      if (parsed !== undefined) {
        kept.set(itemKey(parsed), item);
      }
      continue;
    }
    const value = valueLine.exec(line);
    if (value?.[1] !== undefined && value[2] !== undefined) {
      const key = parsedOr(value[1]);
      const parsed = parsedOr(value[2]);
      if (typeof key === 'string' && parsed !== undefined) {
        kept.set(valueKey(key, parsed), value[2]);
      }
    }
  }
  return kept;
}

export function layoutOf(text: string): Layout {
  const bom = text.startsWith(markCharacter);
  const json = bom ? text.slice(1) : text;
  const ending = json.includes('\r\n') ? '\r\n' : '\n';
  const body = json.trimEnd();
  const indent = firstIndent.exec(body)?.[1] ?? '\t';
  const empty = body === '' || emptyObject.test(body);
  const style =
    !empty && !body.includes('\n')
      ? 'oneLine'
      : empty || objectStartingALine.test(body) || keyWithoutSpace.test(body)
        ? 'objectsALine'
        : 'indented';
  return {
    style,
    indent,
    ending,
    finalEnding: body !== '' && json.endsWith('\n'),
    bom,
    kept: style === 'objectsALine' ? keptLines(body) : new Map(),
  };
}

function objectsALine(
  raw: JsonObject,
  unit: string,
  kept: ReadonlyMap<string, string>,
): string {
  const entries = Object.entries(raw).map(([key, value]) => {
    const named = `${unit}${JSON.stringify(key)}:`;
    if (!Array.isArray(value)) {
      return `${named}${kept.get(valueKey(key, value)) ?? JSON.stringify(value)}`;
    }
    if (value.length === 0) {
      return `${named}[]`;
    }
    const items = value.map(
      (item) =>
        `${unit}${unit}${kept.get(itemKey(item)) ?? JSON.stringify(item)}`,
    );
    return `${named}[\n${items.join(',\n')}\n${unit}]`;
  });
  return entries.length === 0 ? '{}' : `{\n${entries.join(',\n')}\n}`;
}

export function written(raw: JsonObject, layout: Layout): string {
  const body =
    layout.style === 'objectsALine'
      ? objectsALine(raw, layout.indent, layout.kept)
      : layout.style === 'indented'
        ? JSON.stringify(raw, null, layout.indent)
        : JSON.stringify(raw);
  const ended = body.replaceAll('\n', layout.ending);
  return `${layout.bom ? markCharacter : ''}${ended}${layout.finalEnding ? layout.ending : ''}`;
}
