export interface NormalizedSelection {
  readonly path: string | undefined;
  readonly paths: readonly string[] | undefined;
}

export function normalizeSelection(
  path: string | undefined,
  paths: readonly string[] | undefined,
): NormalizedSelection {
  if (paths === undefined || paths.length === 0) {
    return { path, paths: undefined };
  }
  const unique = [...new Set(paths)];
  if (unique.length === 1) {
    return { path: unique[0], paths: undefined };
  }
  return { path: undefined, paths: unique };
}

export function sameSelectedPaths(
  one: readonly string[] | undefined,
  other: readonly string[] | undefined,
): boolean {
  if (one === other) {
    return true;
  }
  if (one === undefined || other === undefined || one.length !== other.length) {
    return false;
  }
  return one.every((value, index) => value === other[index]);
}

export function selectedSet(
  path: string | undefined,
  paths: readonly string[] | undefined,
): ReadonlySet<string> {
  if (paths !== undefined && paths.length > 0) {
    return new Set(paths);
  }
  return path === undefined ? new Set() : new Set([path]);
}
