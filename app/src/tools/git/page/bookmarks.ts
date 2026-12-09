import type { Bookmark, BookmarkRef } from '../shared/protocol';
import { hasRef, sameRef, withoutRemote } from '../shared/refNames';

const kindOrder: Record<BookmarkRef['kind'], number> = {
  branch: 0,
  remote: 1,
  tag: 2,
  'remote-tag': 3,
};

type SortedBookmark = Bookmark & { readonly remote?: string };

function onRemote(bookmark: Bookmark): boolean {
  return bookmark.kind === 'remote' || bookmark.kind === 'remote-tag';
}

function sortName(bookmark: SortedBookmark): string {
  return onRemote(bookmark)
    ? withoutRemote(bookmark.name, bookmark.remote)
    : bookmark.name;
}

export function compareBookmarks(a: SortedBookmark, b: SortedBookmark): number {
  if (a.kind === 'commit' || b.kind === 'commit') {
    return Number(a.kind === 'commit') - Number(b.kind === 'commit');
  }
  const options = { sensitivity: 'base' } as const;
  return (
    sortName(a).localeCompare(sortName(b), undefined, options) ||
    kindOrder[a.kind] - kindOrder[b.kind] ||
    a.name.localeCompare(b.name, undefined, options)
  );
}

export function toggleBookmark(
  bookmarks: readonly Bookmark[],
  bookmark: Bookmark,
): Bookmark[] {
  return hasRef(bookmarks, bookmark)
    ? bookmarks.filter((other) => !sameRef(other, bookmark))
    : [...bookmarks, bookmark];
}
