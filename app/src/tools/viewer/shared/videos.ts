const videoTypes: ReadonlyMap<string, string> = new Map([
  ['mp4', 'video/mp4'],
  ['webm', 'video/webm'],
]);

export const videoExtensions: readonly string[] = [...videoTypes.keys()];

export function videoType(path: string): string | undefined {
  const slash = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'));
  const name = path.slice(slash + 1);
  const dot = name.lastIndexOf('.');
  return dot > 0
    ? videoTypes.get(name.slice(dot + 1).toLowerCase())
    : undefined;
}
