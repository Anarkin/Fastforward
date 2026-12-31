import {
  isRecord,
  isUnknownArray,
  sameJson,
} from '../../../lib/shared/objects';
import type { ListShape, RecordShape, Shape } from '../../../lib/shared/shapes';
import { blankOf } from '../../../lib/shared/shapes';

export const same = (one: unknown, other: unknown): boolean =>
  sameJson(one, other);

export const itemsOf = (value: unknown): readonly unknown[] =>
  isUnknownArray(value) ? value : [];

const fieldOf = (value: unknown, name: string): unknown =>
  isRecord(value) ? value[name] : undefined;

export const textOf = (value: unknown): string =>
  typeof value === 'string' || typeof value === 'number' ? String(value) : '';

const numeric = /^[+-]?(?:\d+\.?\d*|\.\d+)$/;

export function typedValue(
  shape: Shape,
  text: string,
  optional: boolean,
): unknown {
  if (shape.kind !== 'number') {
    return text;
  }
  const trimmed = text.trim();
  if (trimmed === '' && optional) {
    return undefined;
  }
  return numeric.test(trimmed) ? Number(trimmed) : text;
}

export function withItem(
  value: unknown,
  index: number,
  item: unknown,
): readonly unknown[] {
  return itemsOf(value).map((each, at) => (at === index ? item : each));
}

export function withoutItem(value: unknown, index: number): readonly unknown[] {
  return itemsOf(value).filter((_, at) => at !== index);
}

export const isInlineList = ({ item }: ListShape): boolean =>
  item.kind !== 'record';

export function withBlank(
  value: unknown,
  shape: ListShape,
): readonly unknown[] {
  return [
    ...itemsOf(value),
    shape.item.kind === 'text' ? null : blankOf(shape.item),
  ];
}

function withField(
  value: unknown,
  name: string,
  field: unknown,
): Readonly<Record<string, unknown>> {
  const { [name]: _was, ...rest } = isRecord(value) ? value : {};
  return field === undefined
    ? rest
    : { ...(isRecord(value) ? value : {}), [name]: field };
}

export const plain = (value: unknown): unknown =>
  value === undefined ? undefined : JSON.parse(JSON.stringify(value));

export function filled(value: unknown): unknown {
  if (isUnknownArray(value)) {
    return value.filter((item) => item !== null).map(filled);
  }
  return isRecord(value)
    ? Object.fromEntries(
        Object.entries(value).map(([name, field]) => [name, filled(field)]),
      )
    : value;
}

export const sides = ['light', 'dark'] as const;

export const isPair = (shape: Shape): shape is RecordShape =>
  shape.kind === 'record' && same(Object.keys(shape.fields), sides);

export interface FlatField {
  readonly keys: readonly string[];
  readonly shape: Shape;
  readonly optional: boolean;
}

export function flatFields(
  { fields, optional }: RecordShape,
  keys: readonly string[] = [],
): readonly FlatField[] {
  return Object.entries(fields).flatMap(([name, shape]) =>
    shape.kind === 'record' && !isPair(shape)
      ? flatFields(shape, [...keys, name])
      : [{ keys: [...keys, name], shape, optional: optional.includes(name) }],
  );
}

export const colorsIn = (
  shape: Shape,
  keys: readonly string[] = [],
): readonly (readonly string[])[] => {
  if (shape.kind === 'color') {
    return [keys];
  }
  return shape.kind === 'record'
    ? Object.entries(shape.fields).flatMap(([name, field]) =>
        colorsIn(field, [...keys, name]),
      )
    : [];
};

export const deepField = (value: unknown, keys: readonly string[]): unknown =>
  keys.reduce(fieldOf, value);

export function valueAtField(
  root: unknown,
  settingPath: string,
  field: string,
): unknown {
  if (field === settingPath) {
    return root;
  }
  const rest = field.startsWith(settingPath)
    ? field.slice(settingPath.length)
    : '';
  let current: unknown = root;
  for (const [, index, key] of rest.matchAll(/\[(\d+)\]|\.([^.[\]]+)/g)) {
    if (index !== undefined) {
      current = isUnknownArray(current) ? current[Number(index)] : undefined;
    } else if (key !== undefined) {
      current = isRecord(current) ? current[key] : undefined;
    }
  }
  return current;
}

export function withDeepField(
  shape: Shape | undefined,
  value: unknown,
  keys: readonly string[],
  field: unknown,
): unknown {
  const [name, ...rest] = keys;
  if (name === undefined || shape?.kind !== 'record') {
    return field;
  }
  const held = isRecord(value) ? value : blankOf(shape);
  return withField(
    held,
    name,
    withDeepField(shape.fields[name], fieldOf(held, name), rest, field),
  );
}

export function withoutExpanded(
  expanded: readonly string[],
  list: string,
  removed: number,
): readonly string[] {
  return expanded.flatMap((item) => {
    const at = item.startsWith(`${list}[`)
      ? Number.parseInt(item.slice(list.length + 1), 10)
      : -1;
    if (at < removed) {
      return [item];
    }
    return at === removed ? [] : [`${list}[${at - 1}]`];
  });
}

const shownInSummary = 5;

export function summaryOf(shape: RecordShape, value: unknown): string {
  const [first] = Object.keys(shape.fields);
  const told = first === undefined ? undefined : fieldOf(value, first);
  const items = itemsOf(told).map(textOf).filter(Boolean);
  return items.length === 0
    ? textOf(told)
    : `${items.slice(0, shownInSummary).join(', ')}${items.length > shownInSummary ? ', …' : ''}`;
}

export function fullSummaryOf(shape: RecordShape, value: unknown): string {
  const [first] = Object.keys(shape.fields);
  const told = first === undefined ? undefined : fieldOf(value, first);
  const items = itemsOf(told).map(textOf).filter(Boolean);
  return items.length === 0 ? textOf(told) : items.join(', ');
}
