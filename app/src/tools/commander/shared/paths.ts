export function folderKey(
  folder: string,
  platform: string | undefined,
): string {
  return platform === 'win32' || platform === 'darwin'
    ? folder.toLowerCase()
    : folder;
}

export function pruneDescendants(
  names: readonly string[],
  isFolder: (name: string) => boolean,
  platform: string | undefined,
  exactCase: boolean,
  sep: string = platform === 'win32' ? '\\' : '/',
): readonly string[] {
  if (names.length <= 1) {
    return names;
  }
  const keyOf = (name: string) =>
    exactCase ? name : folderKey(name, platform);
  const folders = new Set<string>();
  for (const name of names) {
    if (isFolder(name)) {
      folders.add(keyOf(name));
    }
  }
  const seen = new Set<string>();
  const kept: string[] = [];
  for (const name of names) {
    const key = keyOf(name);
    if (seen.has(key)) {
      continue;
    }
    let hasAncestor = false;
    for (
      let slash = key.indexOf(sep);
      slash !== -1;
      slash = key.indexOf(sep, slash + 1)
    ) {
      if (folders.has(key.slice(0, slash))) {
        hasAncestor = true;
        break;
      }
    }
    if (!hasAncestor) {
      seen.add(key);
      kept.push(name);
    }
  }
  return kept;
}
