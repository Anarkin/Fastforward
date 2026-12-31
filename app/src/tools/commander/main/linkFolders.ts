import { fs } from '../../../lib/main/files';
import * as path from 'node:path';

export type LinkFolder = (
  item: string,
  listedAsLink?: boolean,
) => Promise<boolean>;

async function listedAsLinkIn(item: string): Promise<boolean> {
  const base = path.basename(item);
  const target = base.toLowerCase();
  const entries = await fs.promises
    .readdir(path.dirname(item), { withFileTypes: true })
    .catch(() => []);
  const matched =
    entries.find((entry) => entry.name === base) ??
    entries.find((entry) => entry.name.toLowerCase() === target);
  return matched?.isSymbolicLink() ?? false;
}

const realOf = (item: string) =>
  fs.promises.realpath(item).then(
    (real) => real.toLowerCase(),
    () => undefined,
  );

async function windowsLinkFolder(
  item: string,
  listedAsLink?: boolean,
): Promise<boolean> {
  if (!(listedAsLink ?? (await listedAsLinkIn(item)))) {
    return false;
  }
  const [real, realParent] = await Promise.all([
    realOf(item),
    realOf(path.dirname(item)),
  ]);
  return (
    real === undefined ||
    realParent === undefined ||
    real !== path.join(realParent, path.basename(item)).toLowerCase()
  );
}

async function posixLinkFolder(item: string): Promise<boolean> {
  const resolved = path.resolve(item);
  const parent = path.dirname(resolved);
  if (parent === resolved) {
    return false;
  }
  const [here, up] = await Promise.all([
    fs.promises.lstat(resolved, { bigint: true }).catch(() => undefined),
    fs.promises.stat(parent, { bigint: true }).catch(() => undefined),
  ]);
  return here !== undefined && up !== undefined && here.dev !== up.dev;
}

export function linkFolderTest(
  platform: NodeJS.Platform = process.platform,
): LinkFolder {
  return platform === 'win32' ? windowsLinkFolder : posixLinkFolder;
}
