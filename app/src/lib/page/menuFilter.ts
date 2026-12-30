import { detailText, type ContextMenuItem } from './contextMenuItem';
import { matchesFilter, narrows, type Filter } from '../shared/filter';

export function filteredItems(
  items: readonly ContextMenuItem[],
  filter: Filter,
): readonly ContextMenuItem[] {
  if (!narrows(filter)) {
    return items;
  }
  return items.filter(
    (item) =>
      !('separator' in item) &&
      matchesFilter(
        filter,
        item.label,
        item.keywords,
        item.note,
        ...(item.detailsBlank === true
          ? []
          : (item.details ?? []).map(detailText)),
      ),
  );
}

export function distinctItems(
  items: readonly ContextMenuItem[],
): readonly ContextMenuItem[] {
  const seen = new Set<string>();
  return items.filter((item) => {
    if ('separator' in item || item.identity === undefined) {
      return true;
    }
    if (seen.has(item.identity)) {
      return false;
    }
    seen.add(item.identity);
    return true;
  });
}

export function leavesOf(
  items: readonly ContextMenuItem[],
): readonly ContextMenuItem[] {
  return items.flatMap((item) =>
    'separator' in item
      ? []
      : item.submenu === undefined
        ? [{ ...item, label: item.keywords ?? item.label }]
        : leavesOf(item.submenu),
  );
}
