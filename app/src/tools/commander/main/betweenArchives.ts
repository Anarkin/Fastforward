import { fs } from '../../../lib/main/files';
import * as path from 'node:path';
import { sentencesOf, type Sentence } from '../../../lib/shared/sentences';
import { strings } from '../../../lib/shared/strings';
import { folderKey } from '../shared/paths';
import { movedOut, presentIn, type Present } from './movedOut';
import { itemsAt, itemsNamed } from './archiveFiles';
import { reasonOf } from '../../../lib/main/reasons';
import type { ArchiveAccess, OpenedArchive } from './archives';
import type { Packing } from './archiveReader';
import type { ArchiveBranch } from './archiveTree';
import type { AddOptions } from './archiveChanges';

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

export async function copiedBetween(
  archives: ArchiveAccess,
  from: ItemsOfArchive,
  into: { readonly archive: OpenedArchive; readonly inner: readonly string[] },
  move: boolean,
  options: AddOptions,
): Promise<Packing> {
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
    const items =
      from.extractedPaths !== undefined
        ? await itemsNamed(extracted.folder, from.extractedPaths)
        : await itemsAt(extracted.folder, from.withoutFolders ? 0 : from.depth);
    if (items.length === 0) {
      return {
        kind: 'refused',
        reason: strings.commander.couldNotExtract(
          strings.commander.nothingTakenOut,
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
    let added: Packing = { kind: 'packed' };
    const warnings: Sentence[] = [];
    for (const [parent, names] of groups) {
      const groupKeys =
        free === undefined
          ? undefined
          : new Set(names.map((name) => folderKey(name, from.platform)));
      const groupFree =
        free === undefined || groupKeys === undefined
          ? undefined
          : free.filter((name) =>
              groupKeys.has(folderKey(name, from.platform)),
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
    await fs.promises
      .rm(extracted.folder, { recursive: true, force: true, maxRetries: 3 })
      .catch(() => undefined);
  }
}
