const maxDroppedFiles = 100_000;

export function droppedFilePaths<T>(
  files: unknown,
  isFile: (value: unknown) => value is T,
  pathOf: (file: T) => string,
): string[] {
  if (!Array.isArray(files) || files.length > maxDroppedFiles) {
    return [];
  }
  const paths: string[] = [];
  for (let index = 0; index < files.length; index += 1) {
    if (!Object.hasOwn(files, index)) {
      continue;
    }
    const item: unknown = files[index];
    if (!isFile(item)) {
      continue;
    }
    const resolved = pathOf(item);
    if (resolved !== '') {
      paths.push(resolved);
    }
  }
  return paths;
}
