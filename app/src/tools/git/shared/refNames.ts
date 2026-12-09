import type { Bookmark, BookmarkRef, RefInfo } from './protocol';

export function withoutRemote(name: string, remote?: string): string {
  return remote !== undefined && name.startsWith(`${remote}/`)
    ? name.slice(remote.length + 1)
    : name.slice(name.indexOf('/') + 1);
}

export function localBranchOf(
  refs: readonly RefInfo[],
  remoteName: string,
): string {
  return withoutRemote(
    remoteName,
    findRef(refs, { kind: 'remote', name: remoteName })?.remote,
  );
}

export function refOf(ref: BookmarkRef): BookmarkRef {
  return { kind: ref.kind, name: ref.name };
}

export function sameRef(a: Bookmark, b: Bookmark): boolean {
  return a.kind === b.kind && a.name === b.name;
}

export function findRef<T extends Bookmark>(
  refs: readonly T[],
  ref: Bookmark,
): T | undefined {
  return refs.find((other) => sameRef(other, ref));
}

export function hasRef(refs: readonly Bookmark[], ref: Bookmark): boolean {
  return findRef(refs, ref) !== undefined;
}

export function bookmarkedCommits(bookmarks: readonly Bookmark[]): Set<string> {
  return new Set(
    bookmarks
      .filter((bookmark) => bookmark.kind === 'commit')
      .map((bookmark) => bookmark.name),
  );
}

export function remoteDeleteKey(
  kind: 'remote' | 'remote-tag',
  name: string,
): string {
  return `${kind}:${name}`;
}
