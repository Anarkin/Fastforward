export function withEntry<T>(
  entries: ReadonlyMap<string, T>,
  key: string | undefined,
  value: T | undefined,
): ReadonlyMap<string, T> {
  if (key === undefined || entries.get(key) === value) {
    return entries;
  }
  const next = new Map(entries);
  if (value === undefined) {
    next.delete(key);
  } else {
    next.set(key, value);
  }
  return next;
}
