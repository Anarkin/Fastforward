import { fs } from '../../../lib/main/files';
import * as path from 'node:path';
import type { Sentence } from '../../../lib/shared/sentences';
import { strings } from '../../../lib/shared/strings';
import { folderKey } from '../shared/paths';

export function nameShared(
  sources: readonly string[],
  platform: NodeJS.Platform,
): string | undefined {
  const seen = new Set<string>();
  for (const source of sources) {
    const name = path.basename(source);
    const key = folderKey(name, platform);
    if (seen.has(key)) {
      return name;
    }
    seen.add(key);
  }
  return undefined;
}

export function refusedTarget(
  sources: readonly string[],
  target: string,
  platform: NodeJS.Platform,
  copiedBesideThemselves = false,
): Sentence | undefined {
  const shared = nameShared(sources, platform);
  if (shared !== undefined) {
    return strings.commander.namesAlike(shared);
  }
  const key = (each: string) => folderKey(path.resolve(each), platform);
  if (
    !copiedBesideThemselves &&
    sources.some((source) => key(path.dirname(source)) === key(target))
  ) {
    return strings.commander.alreadyIn(target);
  }
  const intoItself = sources.find((source) => {
    const relative = path.relative(key(source), key(target));
    return (
      relative !== '..' &&
      !relative.startsWith(`..${path.sep}`) &&
      !path.isAbsolute(relative)
    );
  });
  return intoItself === undefined
    ? undefined
    : strings.commander.intoItself(intoItself);
}

const real = (file: string) => fs.promises.realpath(file).catch(() => file);

const realPlaceOf = async (file: string) =>
  path.join(await real(path.dirname(file)), path.basename(file));

const volumeExtension = /^\.\d{3,}$/;

function containsPath(
  outer: string,
  inner: string,
  platform: NodeJS.Platform,
): boolean {
  const relative = path.relative(
    folderKey(path.resolve(outer), platform),
    folderKey(path.resolve(inner), platform),
  );
  return (
    relative !== '..' &&
    !relative.startsWith(`..${path.sep}`) &&
    !path.isAbsolute(relative)
  );
}

function isVolumeOf(
  item: string,
  archive: string,
  platform: NodeJS.Platform,
): boolean {
  const itemKey = folderKey(path.resolve(item), platform);
  const archiveKey = folderKey(path.resolve(archive), platform);
  return (
    itemKey.startsWith(archiveKey) &&
    volumeExtension.test(itemKey.slice(archiveKey.length))
  );
}

async function realPathOf(target: string): Promise<string> {
  const resolved = path.resolve(target);
  const tail: string[] = [];
  for (let at = resolved; ;) {
    const found = await fs.promises.realpath(at).catch(() => undefined);
    if (found !== undefined) {
      return tail.length === 0 ? found : path.join(found, ...tail.toReversed());
    }
    const parent = path.dirname(at);
    if (parent === at) {
      return resolved;
    }
    tail.push(path.basename(at));
    at = parent;
  }
}

export async function itemHoldingArchive(
  folder: string,
  names: readonly string[],
  targets: readonly string[],
  platform: NodeJS.Platform,
  volumeBase?: string,
): Promise<string | undefined> {
  const realTargets = await Promise.all(targets.map(realPathOf));
  const realVolumeBase =
    volumeBase === undefined ? undefined : await realPathOf(volumeBase);
  for (const name of names) {
    const item = path.join(folder, name);
    const realItem = await realPathOf(item);
    const matches =
      targets.some((target) => containsPath(item, target, platform)) ||
      realTargets.some((target) => containsPath(realItem, target, platform)) ||
      (volumeBase !== undefined &&
        (isVolumeOf(item, volumeBase, platform) ||
          (realVolumeBase !== undefined &&
            isVolumeOf(realItem, realVolumeBase, platform))));
    if (matches) {
      return name;
    }
  }
  return undefined;
}

const inRealArchive = async (archive: string, inside: string) =>
  path.join(await real(archive), path.relative(archive, inside));

export async function refusedTargetInArchives(
  sources: readonly string[],
  from: string,
  target: string,
  into: string,
  platform: NodeJS.Platform,
): Promise<Sentence | undefined> {
  return (
    refusedTarget(sources, target, platform) ??
    refusedTarget(
      await Promise.all(sources.map((source) => inRealArchive(from, source))),
      await inRealArchive(into, target),
      platform,
    )
  );
}

export async function refusedTargetOnDisk(
  sources: readonly string[],
  target: string,
  platform: NodeJS.Platform,
  copiedBesideThemselves: boolean,
): Promise<Sentence | undefined> {
  return (
    refusedTarget(sources, target, platform, copiedBesideThemselves) ??
    refusedTarget(
      await Promise.all(sources.map(realPlaceOf)),
      await real(target),
      platform,
      copiedBesideThemselves,
    )
  );
}
