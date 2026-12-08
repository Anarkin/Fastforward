import * as path from 'node:path';
import type { ArchiveAccess, OpenedArchive } from './archives';
import { entryParts } from './archiveTree';
import type { Pane } from './sides';

function hasAncestor(
  parts: readonly string[],
  folderParts: readonly (readonly string[])[],
): boolean {
  return folderParts.some(
    (ancestor) =>
      ancestor.length < parts.length &&
      ancestor.every((segment, index) => segment === parts[index]),
  );
}

export function archiveItems(
  archives: ArchiveAccess | undefined,
  pane: Pane,
  names: readonly string[],
):
  | {
      readonly archives: ArchiveAccess;
      readonly archive: OpenedArchive;
      readonly inner: readonly string[];
      readonly names: readonly string[];
      readonly paths: readonly string[];
      readonly withoutFolders: boolean;
      readonly extractedPaths?: readonly (readonly string[])[];
      readonly files: number;
      readonly bytes: number;
      readonly encrypted: boolean;
    }
  | undefined {
  const inside = archives?.within(pane.folder);
  if (archives === undefined || inside === undefined) {
    return undefined;
  }
  const items = names.flatMap((name) => {
    const parts = name.split(path.sep);
    const last = parts.at(-1) ?? name;
    const inner = [...inside.inner, ...parts.slice(0, -1)];
    const item = inside.archive.tree.item(inner, last);
    if (item === undefined) {
      return [];
    }
    const folder =
      inside.archive.tree
        .entries(inner)
        ?.some((entry) => entry.name === last && entry.folder) === true;
    return [
      { name, inner, last, folder, parts: entryParts(item.path), ...item },
    ];
  });
  if (items.length !== names.length) {
    return undefined;
  }
  const inSearch = pane.search !== undefined;
  const searchHasFolder = inSearch && items.some((item) => item.folder);
  const selected = searchHasFolder
    ? (() => {
        const folderParts = items
          .filter((item) => item.folder)
          .map((item) => item.parts);
        return items.filter((item) => !hasAncestor(item.parts, folderParts));
      })()
    : items;
  const withoutFolders =
    pane.flat !== undefined || (inSearch && !searchHasFolder);
  return {
    archives,
    archive: inside.archive,
    inner: inside.inner,
    names: selected.map((item) => item.name),
    paths: selected.map((item) => item.path),
    withoutFolders,
    ...(searchHasFolder && {
      extractedPaths: selected.map((item) => item.parts),
    }),
    ...inside.archive.tree.totals(
      selected.map((item) => ({ inner: item.inner, name: item.last })),
    ),
  };
}
