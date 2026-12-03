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

export function menuFont(
  items: readonly ContextMenuItem[],
): 'monospace' | 'proportional' {
  const leaves = leavesOf(items);
  return leaves.length > 0 &&
    leaves.every(
      (leaf) =>
        !('separator' in leaf) && (leaf.name === true || leaf.path === true),
    )
    ? 'monospace'
    : 'proportional';
}
