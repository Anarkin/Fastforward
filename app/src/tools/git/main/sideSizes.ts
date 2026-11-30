import { fs } from '../../../lib/main/files';
import * as path from 'node:path';
import { workingTreeSide } from '../../../lib/shared/comparisons';
import { blobSizes } from './objects';
import { changesOf } from './tabState';
import type { Context } from './tabContext';

export interface SideBlobs {
  readonly old: string | undefined;
  readonly new: string | undefined;
}

export interface SideSizes {
  readonly old: number;
  readonly new: number;
}

const missing = /^0+$/;

export function sideBlobs(patch: string): SideBlobs | undefined {
  const index = /^index ([0-9a-f]+)\.\.([0-9a-f]+)/m.exec(patch);
  if (index === null) {
    return undefined;
  }
  const [, old = '', changed = ''] = index;
  return {
    old: missing.test(old) ? undefined : old,
    new: missing.test(changed) ? undefined : changed,
  };
}

async function sizeOnDisk(root: string, file: string): Promise<number> {
  return (await fs.promises.lstat(path.join(root, file))).size;
}

export async function sideSizes(
  context: Context,
  hash: string,
  file: string,
  patch: string,
): Promise<SideSizes | undefined> {
  const blobs = sideBlobs(patch);
  if (blobs === undefined) {
    return undefined;
  }
  const onDisk =
    context.tab.area === 'staged' ? undefined : workingTreeSide(hash);
  const sizes = await blobSizes(
    context.gitPath,
    context.root,
    [blobs.old, blobs.new].filter(
      (blob, at): blob is string =>
        blob !== undefined && (at === 0 ? 'old' : 'new') !== onDisk,
    ),
  );
  const sizeOf = async (side: 'old' | 'new'): Promise<number | undefined> => {
    const blob = blobs[side];
    if (blob === undefined) {
      return 0;
    }
    if (side === onDisk) {
      const shown =
        (side === 'old'
          ? changesOf(context.tab).get(file)?.oldPath
          : undefined) ?? file;
      return sizeOnDisk(context.root, shown).catch(() => undefined);
    }
    return sizes.get(blob);
  };
  const [old, changed] = await Promise.all([sizeOf('old'), sizeOf('new')]);
  return old === undefined || changed === undefined
    ? undefined
    : { old, new: changed };
}
