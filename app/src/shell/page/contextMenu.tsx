import { useLayoutEffect, useRef, useState } from 'react';
import { MenuItems } from '../../lib/page/menuItems';
import {
  menuRows,
  menuScrolls,
  onMenuKeyDown,
  useMenuFocus,
} from '../../lib/page/menuControls';
import { typedIntoSearch, useMenuSearch } from '../../lib/page/menuSearch';
import { MenuSearchBar } from '../../lib/page/menuSearchBar';
import type { OpenMenu } from '../../lib/page/contextMenuItem';
import { useDismiss } from '../../lib/page/dismiss';
import { useWholeRows } from '../../lib/page/wholeRows';
import { useShell } from './store';

type Position =
  | { readonly left: number; readonly top: number }
  | { readonly left: number; readonly top: 'auto'; readonly bottom: number };

export function ContextMenu({
  menu,
  onClose,
  className,
}: {
  menu: OpenMenu;
  onClose: () => void;
  className?: string;
}) {
  const element = useRef<HTMLDivElement>(null);
  const scrolling = useShell((state) => state.scrolling);
  const filtered = menu.filtered === true;
  const search = useMenuSearch(menu.items);
  const scrolled = menuScrolls(menu.items);
  const [position, setPosition] = useState<Position>({
    left: menu.x,
    top: menu.y,
  });

  useLayoutEffect(() => {
    const box = element.current?.getBoundingClientRect();
    if (!box) {
      return;
    }
    const left =
      menu.x + box.width > window.innerWidth
        ? Math.max(0, menu.x - box.width)
        : menu.x;
    setPosition(
      menu.y + box.height <= window.innerHeight
        ? { left, top: menu.y }
        : menu.y - box.height >= 0
          ? { left, top: 'auto', bottom: window.innerHeight - menu.y }
          : { left, top: 0 },
    );
  }, [menu]);

  useDismiss(element, onClose, { onScroll: true, ignore: menu.trigger });
  useMenuFocus(element, true, filtered ? search.input : undefined);
  useWholeRows(element, scrolled ? menuRows : undefined, scrolling, 'children');

  return (
    <div
      ref={element}
      className={`menu context-menu${scrolled ? ' scrolls' : ''}${filtered ? ' filtered-menu' : ''}${className === undefined ? '' : ` ${className}`}`}
      role="menu"
      style={position}
      onContextMenu={(event) => event.preventDefault()}
      onKeyDown={(event) => {
        if (filtered && typedIntoSearch(event, search)) {
          return;
        }
        onMenuKeyDown(event);
      }}
    >
      {filtered && <MenuSearchBar search={search} menu={element} />}
      <MenuItems
        items={filtered ? search.shown : menu.items}
        filter={search.filter}
        scrolling={scrolling}
        onClose={onClose}
      />
    </div>
  );
}
