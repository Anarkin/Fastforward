import { fs } from '../../../lib/main/files';
import * as path from 'node:path';
import { sentencesOf, type Sentence } from '../../../lib/shared/sentences';
import { strings } from '../../../lib/shared/strings';
import { folderKey } from '../shared/paths';
import { arrivingFromDisk, otherKindIn } from './archiveKinds';
import { movedOut, presentIn, type Present } from './movedOut';
import { itemsAt, itemsNamed } from './archiveFiles';
import { reasonOf } from '../../../lib/main/reasons';
import type { ArchiveAccess, OpenedArchive } from './archives';
import type { Packing } from './archiveReader';
import type { ArchiveBranch } from './archiveTree';
import type { AddOptions } from './archiveChanges';
import { removed as removeWork } from './workFolders';

export interface ItemsOfArchive {
  readonly archive: OpenedArchive;
  readonly paths: readonly string[];
  readonly depth: number;
  readonly withoutFolders: boolean;
  readonly extractedPaths?: readonly (readonly string[])[];
  readonly files: number;
  readonly bytes: number;
  readonly roots: readonly ArchiveBranch[];
  readonly platform: NodeJS.Platform;
}

function leafPartsOf(branch: ArchiveBranch): readonly (readonly string[])[] {
  return branch.children.length === 0
    ? [branch.parts]
    : branch.children.flatMap(leafPartsOf);
}

const realKey = async (
  file: string,
  platform: NodeJS.Platform,
): Promise<string> =>
  folderKey(
    await fs.promises.realpath(file).catch(() => path.resolve(file)),
    platform,
  );

async function landsOnItself(
  { archive, roots, withoutFolders, platform }: ItemsOfArchive,
  into: { readonly archive: OpenedArchive; readonly inner: readonly string[] },
): Promise<boolean> {
  if (
    (await realKey(archive.file, platform)) !==
    (await realKey(into.archive.file, platform))
  ) {
    return false;
  }
  const key = (parts: readonly string[]) =>
    `${parts.map((part) => folderKey(part, platform)).join('/')}/`;
  const removed = roots.map(({ parts }) => key(parts));
  return roots.some((root) =>
    leafPartsOf(root).some((parts) => {
      const landing = key([
        ...into.inner,
        ...parts.slice(withoutFolders ? -1 : root.parts.length - 1),
      ]);
      return removed.some((each) => landing.startsWith(each));
    }),
  );
}

async function copiedWithin(
  archives: ArchiveAccess,
  from: ItemsOfArchive,
  into: { readonly archive: OpenedArchive; readonly inner: readonly string[] },
  move: boolean,
  options: AddOptions,
  leftOut: string[],
): Promise<Packing> {
  if (move && (await landsOnItself(from, into))) {
    return {
      kind: 'refused',
      reason: strings.commander.movedOntoItself,
    };
  }
  const { signal, onProgress } = options;
  options.onTotals?.({ files: from.files, bytes: from.bytes });
  const extracted = await archives.extract(from.archive, from.paths, {
    withoutFolders: from.withoutFolders,
    ...(signal !== undefined && { signal }),
    ...(onProgress !== undefined && { onProgress }),
  });
  if (extracted.kind === 'refused') {
    if (extracted.needsPassword === true) {
      archives.usePassword(from.archive.file, undefined);
    }
    return {
      kind: 'refused',
      reason: strings.commander.couldNotExtract(extracted.reason),
    };
  }
  try {
    const leave = (item: string) => leftOut.push(item);
    const items =
      from.extractedPaths !== undefined
        ? await itemsNamed(extracted.folder, from.extractedPaths, leave)
        : await itemsAt(
            extracted.folder,
            from.withoutFolders ? 0 : from.depth,
            leave,
          );
    if (items.length === 0) {
      return {
        kind: 'refused',
        reason: strings.commander.couldNotExtract(
          leftOut.length > 0
            ? strings.commander.unsafeLeftOut(leftOut)
            : strings.commander.nothingTakenOut,
        ),
      };
    }
    const groups = new Map<string, string[]>();
    for (const item of items) {
      const parent = path.dirname(item);
      const names = groups.get(parent) ?? [];
      names.push(path.basename(item));
      groups.set(parent, names);
    }
    const free = options.free;
    let replaceableKeys: Set<string> | undefined;
    if (free !== undefined) {
      const freeKeys = new Set(
        free.map((name) => folderKey(name, from.platform)),
      );
      replaceableKeys = new Set(
        from.roots
          .map((root) => folderKey(root.parts.at(-1) ?? '', from.platform))
          .filter((key) => key !== '' && !freeKeys.has(key)),
      );
      const existingKeys = new Set(
        (into.archive.tree.entries(into.inner) ?? []).map((entry) =>
          folderKey(entry.name, from.platform),
        ),
      );
      for (const [parent, names] of groups) {
        const clashing = names.filter((name) => {
          const key = folderKey(name, from.platform);
          return !replaceableKeys?.has(key) && existingKeys.has(key);
        });
        if (clashing.length > 0) {
          return {
            kind: 'refused',
            reason: strings.commander.takenMeanwhile(clashing),
          };
        }
        const replacing = names
          .filter((name) => {
            const key = folderKey(name, from.platform);
            return replaceableKeys?.has(key) === true && existingKeys.has(key);
          })
          .map((name) => path.join(parent, name));
        if (replacing.length > 0) {
          const other = await otherKindIn(
            into.archive.tree,
            into.inner,
            await arrivingFromDisk(replacing),
            from.platform,
          );
          if (other !== undefined) {
            return {
              kind: 'refused',
              reason: strings.commander.otherKindInArchive(
                other.item,
                other.folderThere,
              ),
            };
          }
        }
      }
    }
    let added: Packing = { kind: 'packed' };
    const warnings: Sentence[] = [];
    for (const [parent, names] of groups) {
      const groupFree =
        replaceableKeys === undefined
          ? undefined
          : names.filter(
              (name) => !replaceableKeys.has(folderKey(name, from.platform)),
            );
      added = await archives.addItems(
        into.archive,
        into.inner,
        parent,
        names,
        groupFree === undefined ? options : { ...options, free: groupFree },
      );
      if (added.kind === 'refused') {
        if (added.needsPassword === true) {
          archives.usePassword(into.archive.file, undefined);
        }
        return added;
      }
      if (added.warning !== undefined) {
        warnings.push(added.warning);
      }
    }
    if (warnings.length > 0) {
      added = { kind: 'packed', warning: sentencesOf(warnings) };
    }
    if (!move) {
      return added;
    }
    if (added.warning !== undefined) {
      return {
        kind: 'packed',
        warning: sentencesOf([added.warning, strings.commander.originalsKept]),
      };
    }
    const name = from.archive.file;
    let present: Present;
    try {
      present = await presentIn(extracted.folder, from.platform);
    } catch (error) {
      return {
        kind: 'packed',
        warning: strings.commander.movedOutKept(name, reasonOf(error)),
      };
    }
    const accepted = items.map((item) =>
      folderKey(path.relative(extracted.folder, item), from.platform),
    );
    const notAccepted = {
      has: (key: string) =>
        !accepted.some(
          (root) => key === root || key.startsWith(`${root}${path.sep}`),
        ),
    };
    const { paths: moved, unmatched } = movedOut(
      from.roots,
      present,
      notAccepted,
      from.withoutFolders,
      from.platform,
    );
    const kept =
      unmatched > 0
        ? strings.commander.keptUnmatched(name, unmatched)
        : undefined;
    if (moved.length === 0) {
      return kept === undefined ? added : { kind: 'packed', warning: kept };
    }
    const removed = await archives.remove(
      from.archive,
      moved,
      signal === undefined ? {} : { signal },
    );
    if (removed.kind === 'refused') {
      if (removed.needsPassword === true) {
        archives.usePassword(from.archive.file, undefined);
      }
      return {
        kind: 'packed',
        warning: strings.commander.movedOutKept(name, removed.reason),
      };
    }
    return kept === undefined ? added : { kind: 'packed', warning: kept };
  } finally {
    await removeWork(extracted.folder).catch(() => undefined);
  }
}

export async function copiedBetween(
  archives: ArchiveAccess,
  from: ItemsOfArchive,
  into: { readonly archive: OpenedArchive; readonly inner: readonly string[] },
  move: boolean,
  options: AddOptions,
): Promise<Packing> {
  const leftOut: string[] = [];
  const copied = await copiedWithin(
    archives,
    from,
    into,
    move,
    options,
    leftOut,
  );
  return copied.kind === 'refused' || leftOut.length === 0
    ? copied
    : {
        kind: 'packed',
        warning: sentencesOf([
          strings.commander.unsafeLeftOut(leftOut),
          ...(copied.warning === undefined ? [] : [copied.warning]),
        ]),
      };
}
