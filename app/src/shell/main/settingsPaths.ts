import { isObject, type JsonObject } from '../../lib/main/json';
import { sameJson } from '../../lib/shared/objects';

export function valueAt(json: unknown, keys: readonly string[]): unknown {
  return keys.reduce<unknown>(
    (value, key) => (isObject(value) ? value[key] : undefined),
    json,
  );
}

export function nested(keys: readonly string[], value: unknown): JsonObject {
  const [key, ...rest] = keys;
  return key === undefined
    ? {}
    : { [key]: rest.length === 0 ? value : nested(rest, value) };
}

export function withValue(
  json: JsonObject,
  keys: readonly string[],
  value: unknown,
): JsonObject {
  const [key, ...rest] = keys;
  if (key === undefined) {
    return json;
  }
  const result = { ...json };
  const inner =
    rest.length === 0
      ? value
      : withValue(isObject(json[key]) ? json[key] : {}, rest, value);
  if (
    inner === undefined ||
    (isObject(inner) && Object.keys(inner).length === 0)
  ) {
    delete result[key];
  } else {
    result[key] = inner;
  }
  return result;
}

export function same(a: unknown, b: unknown): boolean {
  return sameJson(a, b);
}
