export function isRecord(
  value: unknown,
): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function isUnknownArray(value: unknown): value is readonly unknown[] {
  return Array.isArray(value);
}

export function propertyOf(value: unknown, key: string): unknown {
  return isRecord(value) ? value[key] : undefined;
}

export function ownPropertyOf(value: unknown, key: string): unknown {
  return isRecord(value) && Object.hasOwn(value, key) ? value[key] : undefined;
}

export function sameJson(one: unknown, other: unknown): boolean {
  if (one === other) {
    return true;
  }
  if (
    typeof one !== 'object' ||
    typeof other !== 'object' ||
    one === null ||
    other === null
  ) {
    return false;
  }
  if (isUnknownArray(one) || isUnknownArray(other)) {
    return (
      isUnknownArray(one) &&
      isUnknownArray(other) &&
      one.length === other.length &&
      one.every((item, index) => sameJson(item, other[index]))
    );
  }
  if (!isRecord(one) || !isRecord(other)) {
    return false;
  }
  const oneKeys = Object.keys(one).filter((key) => one[key] !== undefined);
  const otherKeys = Object.keys(other).filter(
    (key) => other[key] !== undefined,
  );
  return (
    oneKeys.length === otherKeys.length &&
    oneKeys.every(
      (key) => Object.hasOwn(other, key) && sameJson(one[key], other[key]),
    )
  );
}
