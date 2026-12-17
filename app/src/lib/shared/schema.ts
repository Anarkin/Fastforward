import { isRecord, isUnknownArray, ownPropertyOf } from './objects';
import { recordShape, type Shape } from './shapes';

export type Json =
  | string
  | number
  | boolean
  | null
  | readonly Json[]
  | { readonly [key: string]: Json };

export interface Decoder<out T> {
  readonly decode: (value: unknown) => T | undefined;
}

export type Decoded<D> = D extends Decoder<infer T> ? T : never;

export interface Schema<T> extends Decoder<T> {
  readonly encode: (value: T) => Json | undefined;
  readonly shape?: Shape | undefined;
}

export interface Optional<T> {
  readonly optional: Schema<T>;
}

export type Infer<S> = S extends Schema<infer T> ? T : never;

interface AnySchema {
  decode(value: unknown): unknown;
  encode(value: unknown): Json | undefined;
  readonly shape?: Shape | undefined;
}

interface AnyOptional {
  readonly optional: AnySchema;
}

type Fields = Readonly<Record<string, AnySchema | AnyOptional>>;

type Expanded<T> = { readonly [K in keyof T]: T[K] };

type Needed<F extends Fields> = {
  readonly [K in keyof F as F[K] extends AnyOptional ? never : K]: Infer<F[K]>;
};

type Optionals<F extends Fields> = {
  readonly [
    K in keyof F as F[K] extends AnyOptional ? K : never
  ]?: F[K] extends Optional<infer T> ? T : never;
};

export type RecordOf<F extends Fields> = Expanded<Needed<F> & Optionals<F>>;

export function text({ max }: { readonly max?: number } = {}): Schema<string> {
  const fits = (value: string) => max === undefined || value.length <= max;
  return {
    decode: (value) =>
      typeof value === 'string' && fits(value) ? value : undefined,
    encode: (value) => (fits(value) ? value : undefined),
    shape: { kind: 'text' },
  };
}

export function count({
  min = -Infinity,
  max = Infinity,
  integer = false,
}: {
  readonly min?: number;
  readonly max?: number;
  readonly integer?: boolean;
} = {}): Schema<number> {
  const fits = (value: unknown): value is number =>
    typeof value === 'number' &&
    Number.isFinite(value) &&
    value >= min &&
    value <= max &&
    (!integer || Number.isSafeInteger(value));
  return {
    decode: (value) => (fits(value) ? value : undefined),
    encode: (value) => (fits(value) ? value : undefined),
    shape: {
      kind: 'number',
      ...(min !== -Infinity && { min }),
      ...(max !== Infinity && { max }),
    },
  };
}

export function flag(): Schema<boolean> {
  return {
    decode: (value) => (typeof value === 'boolean' ? value : undefined),
    encode: (value) => value,
    shape: { kind: 'flag' },
  };
}

export function oneOf<const V extends string | number | boolean>(
  values: readonly V[],
): Schema<V> {
  return {
    decode: (value) => values.find((each) => each === value),
    encode: (value) => value,
    shape: {
      kind: 'choice',
      choices: values.filter((each) => typeof each === 'string'),
    },
  };
}

export function literal<const V extends string | number | boolean>(
  expected: V,
): Schema<V> {
  return {
    decode: (value) => (value === expected ? expected : undefined),
    encode: (value) => value,
  };
}

export function filtered<T>(
  schema: Schema<T>,
  check: (value: T) => boolean,
): Schema<T> {
  return {
    decode: (value) => {
      const decoded = schema.decode(value);
      return decoded !== undefined && check(decoded) ? decoded : undefined;
    },
    encode: (value) => (check(value) ? schema.encode(value) : undefined),
    shape: schema.shape,
  };
}

export function shaped<T>(schema: Schema<T>, shape: Shape): Schema<T> {
  return { decode: schema.decode, encode: schema.encode, shape };
}

const maxJsonDepth = 64;
const maxJsonNodes = 100_000;

function isPlainRecord(
  value: unknown,
): value is Readonly<Record<string, unknown>> {
  if (!isRecord(value)) {
    return false;
  }
  const prototype: unknown = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function isJson(value: unknown): value is Json {
  const seen = new Set<object>();
  let remaining = maxJsonNodes;
  const check = (current: unknown, depth: number): boolean => {
    remaining -= 1;
    if (remaining < 0 || depth > maxJsonDepth) {
      return false;
    }
    if (
      current === null ||
      typeof current === 'string' ||
      typeof current === 'boolean'
    ) {
      return true;
    }
    if (typeof current === 'number') {
      return Number.isFinite(current);
    }
    if (isUnknownArray(current)) {
      if (seen.has(current)) {
        return false;
      }
      seen.add(current);
      for (let index = 0; index < current.length; index += 1) {
        if (
          !Object.hasOwn(current, index) ||
          !check(current[index], depth + 1)
        ) {
          return false;
        }
      }
      return true;
    }
    if (isPlainRecord(current)) {
      if (seen.has(current)) {
        return false;
      }
      seen.add(current);
      for (const key of Object.keys(current)) {
        if (!check(current[key], depth + 1)) {
          return false;
        }
      }
      return true;
    }
    return false;
  };
  return check(value, 0);
}

export function json(): Schema<Json> {
  return {
    decode: (value) => (isJson(value) ? value : undefined),
    encode: (value) => value,
  };
}

export function present(): Schema<unknown> {
  return {
    decode: (value) => value,
    encode: () => undefined,
  };
}

export function bytes(): Schema<Uint8Array> {
  return {
    decode: (value) => {
      if (!(value instanceof Uint8Array)) {
        return undefined;
      }
      return value.byteOffset === 0 &&
        value.byteLength === value.buffer.byteLength
        ? value
        : new Uint8Array(value);
    },
    encode: () => undefined,
  };
}

export function decoderSchema<T>(decoder: Decoder<T>): Schema<T> {
  return {
    decode: decoder.decode,
    encode: () => undefined,
  };
}

export function anyOf<const T extends readonly unknown[]>(
  ...decoders: { readonly [K in keyof T]: Decoder<T[K]> }
): Decoder<T[number]> {
  return {
    decode: (value) => {
      for (const decoder of decoders) {
        const decoded = decoder.decode(value);
        if (decoded !== undefined) {
          return decoded;
        }
      }
      return undefined;
    },
  };
}

export interface TaggedDecoder<
  Tag extends string,
  Kind extends string,
  out T extends Readonly<Record<Tag, Kind>>,
> extends Decoder<T> {
  readonly tag: Tag;
  readonly kind: Kind;
}

export function typed<const Kind extends string, const F extends Fields>(
  type: Kind,
  fields: F,
): TaggedDecoder<
  'type',
  Kind,
  Expanded<{ readonly type: Kind } & RecordOf<F>>
> {
  const body = record(fields, { rejectInvalidOptional: true });
  return {
    tag: 'type',
    kind: type,
    decode: (value) => {
      if (ownPropertyOf(value, 'type') !== type) {
        return undefined;
      }
      const decoded = body.decode(value);
      return decoded === undefined ? undefined : { ...decoded, type };
    },
  };
}

export function kinded<const Kind extends string, const F extends Fields>(
  kind: Kind,
  fields: F,
): TaggedDecoder<
  'kind',
  Kind,
  Expanded<{ readonly kind: Kind } & RecordOf<F>>
> {
  const body = record(fields, { rejectInvalidOptional: true });
  return {
    tag: 'kind',
    kind,
    decode: (value) => {
      if (ownPropertyOf(value, 'kind') !== kind) {
        return undefined;
      }
      const decoded = body.decode(value);
      return decoded === undefined ? undefined : { ...decoded, kind };
    },
  };
}

export function tagged<
  const Tag extends string,
  const T extends readonly Readonly<Record<Tag, string>>[],
>(
  tag: Tag,
  ...variants: { readonly [K in keyof T]: TaggedDecoder<Tag, string, T[K]> }
): Decoder<T[number]> {
  const byKind = new Map<string, TaggedDecoder<Tag, string, T[number]>>();
  for (const entry of variants) {
    if (byKind.has(entry.kind)) {
      throw new Error(`Duplicate ${tag}: ${entry.kind}`);
    }
    byKind.set(entry.kind, entry);
  }
  return {
    decode: (value) => {
      if (!isRecord(value)) {
        return undefined;
      }
      const kind = ownPropertyOf(value, tag);
      if (typeof kind !== 'string') {
        return undefined;
      }
      return byKind.get(kind)?.decode(value);
    },
  };
}

export function optional<T>(schema: Schema<T>): Optional<T> {
  return { optional: schema };
}

export function maybe<T>(schema: Schema<T>): Optional<T | undefined> {
  return {
    optional: {
      decode: (value) => schema.decode(value),
      encode: (value) =>
        value === undefined ? undefined : schema.encode(value),
    },
  };
}

export function never<T>(): Optional<T> {
  return {
    optional: { decode: () => undefined, encode: () => undefined },
  };
}

function schemaOf(field: AnySchema | AnyOptional): AnySchema {
  return 'optional' in field ? field.optional : field;
}

export function record<const F extends Fields>(
  fields: F,
  {
    strict = false,
    rejectInvalidOptional = false,
  }: {
    readonly strict?: boolean;
    readonly rejectInvalidOptional?: boolean;
  } = {},
): Schema<RecordOf<F>> {
  const entries = Object.entries(fields).map(
    ([name, field]) => [name, schemaOf(field), 'optional' in field] as const,
  );
  const allowed = strict ? new Set(Object.keys(fields)) : undefined;
  const rejectBadOptional = strict || rejectInvalidOptional;
  return {
    shape: recordShape(
      Object.fromEntries(entries.map(([name, schema]) => [name, schema.shape])),
      entries.flatMap(([name, , isOptional]) => (isOptional ? [name] : [])),
    ),
    decode: (value) => {
      if (!isRecord(value)) {
        return undefined;
      }
      if (
        allowed !== undefined &&
        Object.keys(value).some((key) => !allowed.has(key))
      ) {
        return undefined;
      }
      const decoded: Record<string, unknown> = {};
      for (const [name, schema, isOptional] of entries) {
        const has = Object.hasOwn(value, name);
        const raw = has ? value[name] : undefined;
        const field = raw === undefined ? undefined : schema.decode(raw);
        if (field !== undefined) {
          decoded[name] = field;
        } else if (!isOptional || (rejectBadOptional && raw !== undefined)) {
          return undefined;
        }
      }
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion
      return decoded as RecordOf<F>;
    },
    encode: (value) => {
      const given: Readonly<Record<string, unknown>> = value;
      const encoded: Record<string, Json> = {};
      for (const [name, schema, isOptional] of entries) {
        const field =
          given[name] === undefined ? undefined : schema.encode(given[name]);
        if (field !== undefined) {
          encoded[name] = field;
        } else if (!isOptional) {
          return undefined;
        }
      }
      return encoded;
    },
  };
}

const forbiddenDictionaryKeys = new Set([
  '__proto__',
  'constructor',
  'prototype',
]);

export function dictionary<V>(
  item: Schema<V>,
  { keys }: { readonly keys?: (key: string) => boolean } = {},
): Schema<Readonly<Record<string, V>>> {
  const validKey = (key: string): boolean =>
    !forbiddenDictionaryKeys.has(key) && (keys === undefined || keys(key));
  return {
    shape: item.shape && { kind: 'dictionary', item: item.shape },
    decode: (value) => {
      if (!isRecord(value)) {
        return undefined;
      }
      const decoded: [string, V][] = [];
      for (const [key, entry] of Object.entries(value)) {
        if (!validKey(key)) {
          return undefined;
        }
        const parsed = item.decode(entry);
        if (parsed === undefined) {
          return undefined;
        }
        decoded.push([key, parsed]);
      }
      return Object.fromEntries(decoded);
    },
    encode: (value) => {
      const encoded: [string, Json][] = [];
      for (const [key, entry] of Object.entries(value)) {
        if (!validKey(key)) {
          return undefined;
        }
        const serialized = item.encode(entry);
        if (serialized === undefined) {
          return undefined;
        }
        encoded.push([key, serialized]);
      }
      return Object.fromEntries(encoded);
    },
  };
}

function kept<T>(items: readonly T[], max: number | undefined): readonly T[] {
  return max === undefined
    ? items
    : items.slice(Math.max(0, items.length - max));
}

export function list<T>(
  item: Schema<T>,
  {
    min,
    max,
    whole = false,
  }: {
    readonly min?: number;
    readonly max?: number;
    readonly whole?: boolean;
  } = {},
): Schema<readonly T[]> {
  return {
    shape: item.shape && { kind: 'list', item: item.shape },
    decode: (value) => {
      if (!Array.isArray(value)) {
        return undefined;
      }
      if (whole && max !== undefined && value.length > max) {
        return undefined;
      }
      const decoded: T[] = [];
      for (const each of value) {
        const one = item.decode(each);
        if (one !== undefined) {
          decoded.push(one);
        } else if (whole) {
          return undefined;
        }
      }
      const result = kept(decoded, max);
      return min !== undefined && result.length < min ? undefined : result;
    },
    encode: (value) => {
      if (whole && max !== undefined && value.length > max) {
        return undefined;
      }
      const items = kept(value, max);
      if (min !== undefined && items.length < min) {
        return undefined;
      }
      const encoded: Json[] = [];
      for (const each of items) {
        const one = item.encode(each);
        if (one !== undefined) {
          encoded.push(one);
        } else if (whole) {
          return undefined;
        }
      }
      return min !== undefined && encoded.length < min ? undefined : encoded;
    },
  };
}

export function keyed<K, V>(
  key: Schema<K>,
  value: Schema<V>,
  { max }: { readonly max?: number } = {},
): Schema<ReadonlyMap<K, V>> {
  const entry: Schema<readonly [K, V]> = {
    decode: (each) => {
      if (!isUnknownArray(each) || each.length !== 2) {
        return undefined;
      }
      const [named, held] = each;
      const decodedKey = key.decode(named);
      const decodedValue = value.decode(held);
      return decodedKey === undefined || decodedValue === undefined
        ? undefined
        : [decodedKey, decodedValue];
    },
    encode: ([named, held]) => {
      const encodedKey = key.encode(named);
      const encodedValue = value.encode(held);
      return encodedKey === undefined || encodedValue === undefined
        ? undefined
        : [encodedKey, encodedValue];
    },
  };
  const entries = list(entry, max === undefined ? {} : { max });
  return {
    decode: (each) => {
      const decoded = entries.decode(each);
      return decoded === undefined ? undefined : new Map(decoded);
    },
    encode: (map) => entries.encode([...map]),
  };
}
