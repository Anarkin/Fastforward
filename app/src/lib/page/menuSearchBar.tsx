import { SearchBar } from './searchBar';
import { keymap } from './keymap';
import { keyPressed } from './shortcuts';
import { strings } from '../shared/strings';
import type { MenuSearch } from './menuSearch';

export function MenuSearchBar({
  search,
  menu,
}: {
  search: MenuSearch;
  menu: React.RefObject<HTMLElement | null>;
}) {
  const { query, options, matches, input } = search;
  return (
    <SearchBar
      font="proportional"
      compact
      query={query}
      options={options}
      found={{ current: -1, matches }}
      placeholder={strings.search.placeholder}
      input={input}
      onQuery={(next) => search.search(next, options)}
      onOptions={(next) => search.search(query, next)}
      onKeyDown={(event) => {
        const wanted = keyPressed(keymap.menuFilter, event);
        const first = menu.current?.querySelector<HTMLButtonElement>(
          ':scope > .menu-entry > .menu-item:not(:disabled)',
        );
        if (wanted === 'items') {
          event.preventDefault();
          first?.focus();
        } else if (wanted === 'first') {
          event.preventDefault();
          first?.click();
        }
        event.stopPropagation();
      }}
    />
  );
}
