import { isRecord } from './objects';

interface NumberShape {
  readonly kind: 'number';
  readonly min?: number;
  readonly max?: number;
}

export interface ChoiceShape {
  readonly kind: 'choice';
  readonly choices: readonly string[];
}

export interface ListShape {
  readonly kind: 'list';
  readonly item: Shape;
  readonly length?: number;
}

export interface RecordShape {
  readonly kind: 'record';
  readonly fields: Readonly<Record<string, Shape>>;
  readonly optional: readonly string[];
}

export interface EitherShape {
  readonly kind: 'either';
  readonly choices: readonly string[];
  readonly otherwise: Shape;
}

export type Shape =
  | { readonly kind: 'flag' }
  | { readonly kind: 'text' }
  | { readonly kind: 'color' }
  | NumberShape
  | ChoiceShape
  | ListShape
  | RecordShape
  | EitherShape
  | { readonly kind: 'dictionary'; readonly item: Shape };

export interface Leaf {
  readonly keys: readonly string[];
  readonly shape: Shape;
}

export function recordShape(
  fields: Readonly<Record<string, Shape | undefined>>,
  optional: readonly string[],
): RecordShape | undefined {
  const known: Record<string, Shape> = {};
  for (const [name, shape] of Object.entries(fields)) {
    if (shape === undefined) {
      return undefined;
    }
    known[name] = shape;
  }
  return { kind: 'record', fields: known, optional };
}

export function leavesOf(
  shape: Shape,
  value: unknown,
  keys: readonly string[] = [],
): readonly Leaf[] {
  if (shape.kind === 'record') {
    return Object.entries(shape.fields).flatMap(([name, field]) =>
      leavesOf(field, isRecord(value) ? value[name] : undefined, [
        ...keys,
        name,
      ]),
    );
  }
  if (shape.kind === 'dictionary') {
    return isRecord(value)
      ? Object.entries(value).flatMap(([name, item]) =>
          leavesOf(shape.item, item, [...keys, name]),
        )
      : [];
  }
  return [{ keys, shape }];
}

const blankColor = '#808080';

export function blankOf(shape: Shape): unknown {
  switch (shape.kind) {
    case 'flag':
      return false;
    case 'text':
      return '';
    case 'color':
      return blankColor;
    case 'number':
      return Math.min(shape.max ?? Infinity, Math.max(shape.min ?? 0, 0));
    case 'choice':
      return shape.choices[0] ?? '';
    case 'list':
      return Array.from({ length: shape.length ?? 0 }, () =>
        blankOf(shape.item),
      );
    case 'record':
      return Object.fromEntries(
        Object.entries(shape.fields)
          .filter(([name]) => !shape.optional.includes(name))
          .map(([name, field]) => [name, blankOf(field)]),
      );
    case 'either':
      return blankOf(shape.otherwise);
    case 'dictionary':
      return {};
    default:
      return shape satisfies never;
  }
}
