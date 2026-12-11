const paintTypes: ReadonlyMap<string, string> = new Map([
  ['png', 'image/png'],
  ['jpg', 'image/jpeg'],
  ['jpeg', 'image/jpeg'],
  ['webp', 'image/webp'],
  ['bmp', 'image/bmp'],
]);

export const paintExtensions: readonly string[] = [...paintTypes.keys()];

export function paintImageType(path: string): string | undefined {
  const slash = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'));
  const name = path.slice(slash + 1);
  const dot = name.lastIndexOf('.');
  return dot > 0
    ? paintTypes.get(name.slice(dot + 1).toLowerCase())
    : undefined;
}

export function isPaintFile(path: string): boolean {
  return paintImageType(path) !== undefined;
}
