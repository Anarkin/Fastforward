import type { ChangeArea } from '../shared/protocol';

export function diffSelection(
  root: string | undefined,
  hash: string | undefined,
  path: string | undefined,
  area?: ChangeArea,
  paths?: readonly string[],
): string {
  return paths === undefined
    ? JSON.stringify([root, hash, path, area])
    : JSON.stringify([root, hash, path, area, paths]);
}
