import { labelled, tip } from './tips';
import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { CloseIcon, SevenZipIcon, SubmenuIcon, ToolIcon } from './icons';
import { NamedPath, Words } from './name';
import { hashed, named } from '../shared/sentences';
import { HighlightWords } from './highlight';
import { keymap } from './keymap';
import { strings } from '../shared/strings';
import { keyPressed } from './shortcuts';
import {
  menuRows,
  onMenuKeyDown,
  openedSubmenu,
  submenuPlace,
  useMenuFocus,
} from './menuControls';
import {
  detailText,
  type ContextMenuItem,
  type MenuIcon,
} from './contextMenuItem';
import { noFilter, type Filter } from '../shared/filter';
import { typedIntoSearch, useMenuSearch } from './menuSearch';
import { MenuSearchBar } from './menuSearchBar';
import {
  openSubmenuStore,
  useSubmenuOpen,
  type OpenSubmenuStore,
} from './openSubmenu';
import type { ScrollSettings } from './scrollSettings';
import { useWholeRows } from './wholeRows';

function MenuIconOf({ icon }: { icon: MenuIcon }) {
  switch (icon) {
    case 'sevenZip':
      return <SevenZipIcon />;
    case 'terminal':
    case 'commander':
    case 'git':
    case 'viewer':
    case 'diff':
    case 'editor':
    case 'canvas':
    case 'http':
    case 'paint':
    case 'settings':
      return <ToolIcon tool={icon} />;
    default:
      return icon satisfies never;
  }
}

function submenuKey(item: ContextMenuItem | undefined): string | undefined {
  if (
    item === undefined ||
    'separator' in item ||
    item.disabled === true ||
    item.submenu === undefined
  ) {
    return undefined;
  }
  return item.identity ?? item.label;
}

export function MenuItems({
  items,
  filter = noFilter,
  scrolling,
  onClose,
}: {
  items: readonly ContextMenuItem[];
  filter?: Filter;
  scrolling: ScrollSettings;
  onClose: () => void;
}) {
  const [opened] = useState(openSubmenuStore);
  const entries = useRef<(HTMLButtonElement | null)[]>([]);
  const removedAt = useRef<number>(undefined);
  const previousFilter = useRef(filter);
  const committedItems = useRef(items);
  const openedKey = useRef<string>(undefined);
  const closing = useRef(onClose);
  useLayoutEffect(() => {
    closing.current = onClose;
  });
  const close = useCallback(() => closing.current(), []);
  const register = useCallback(
    (index: number, button: HTMLButtonElement | null) => {
      entries.current[index] = button;
    },
    [],
  );
  const removing = useCallback((index: number) => {
    removedAt.current = index;
  }, []);
  const back = useCallback((index: number) => {
    entries.current[index]?.focus();
  }, []);
  useLayoutEffect(
    () =>
      opened.subscribe(() => {
        const at = opened.get().at;
        openedKey.current =
          at === undefined ? undefined : submenuKey(committedItems.current[at]);
      }),
    [opened],
  );
  useEffect(() => {
    const menu = entries.current.find(Boolean)?.closest('.menu');
    if (!menu) {
      return undefined;
    }
    menu.addEventListener('scroll', opened.scrolled);
    return () => {
      menu.removeEventListener('scroll', opened.scrolled);
      opened.stop();
    };
  }, [opened]);
  useLayoutEffect(() => {
    const filterChanged = previousFilter.current !== filter;
    previousFilter.current = filter;
    const openAt = opened.get().at;
    if (filterChanged) {
      opened.clear();
    } else if (openAt !== undefined) {
      const currentKey = submenuKey(items[openAt]);
      if (
        currentKey === undefined ||
        (openedKey.current !== undefined && openedKey.current !== currentKey)
      ) {
        opened.clear();
      } else {
        openedKey.current = currentKey;
      }
    }
    committedItems.current = items;
    const removed = removedAt.current;
    removedAt.current = undefined;
    if (removed !== undefined) {
      entries.current
        .slice(0, removed + 1)
        .findLast((entry) => entry?.isConnected)
        ?.focus();
    }
  });
  return (
    <>
      {items.map((item, index) =>
        'separator' in item ? (
          <div key={index} className="menu-separator" />
        ) : (
          <MenuEntry
            key={index}
            item={item}
            index={index}
            filter={filter}
            scrolling={scrolling}
            opened={opened}
            register={register}
            removing={removing}
            back={back}
            close={close}
          />
        ),
      )}
    </>
  );
}

const MenuEntry = memo(function MenuEntry({
  item,
  index,
  filter,
  scrolling,
  opened,
  register,
  removing,
  back,
  close,
}: {
  item: Exclude<ContextMenuItem, { readonly separator: true }>;
  index: number;
  filter: Filter;
  scrolling: ScrollSettings;
  opened: OpenSubmenuStore;
  register: (index: number, button: HTMLButtonElement | null) => void;
  removing: (index: number) => void;
  back: (index: number) => void;
  close: () => void;
}) {
  const { open, byKey } = useSubmenuOpen(opened, index);
  const choose = opened.open;
  return (
    <div
      className="menu-entry"
      onMouseEnter={() => {
        opened.hover(item.submenu && !item.disabled ? index : undefined);
      }}
    >
      <button
        type="button"
        ref={(button) => register(index, button)}
        onMouseMove={(event) => {
          const active = document.activeElement;
          if (
            active !== event.currentTarget &&
            !(
              active !== null &&
              event.currentTarget.parentElement?.contains(active)
            )
          ) {
            event.currentTarget.focus({ preventScroll: true });
          }
        }}
        className={[
          'menu-item',
          ...(item.submenu ? ['has-submenu'] : []),
          ...(item.note !== undefined ? ['has-note'] : []),
        ].join(' ')}
        role={item.checked === undefined ? 'menuitem' : 'menuitemcheckbox'}
        aria-checked={item.checked}
        data-access-key={item.accessKey}
        aria-keyshortcuts={item.accessKey}
        {...tip(
          item.title,
          item.titleCut === true ? { at: 'below', cut: true } : undefined,
        )}
        aria-haspopup={item.submenu ? 'menu' : undefined}
        aria-expanded={item.submenu ? open && !item.disabled : undefined}
        disabled={item.disabled}
        onKeyDown={(event) => {
          if (item.onRemove && keyPressed(keymap.removeItem, event)) {
            event.preventDefault();
            removing(index);
            item.onRemove();
          }
        }}
        onClick={(event) => {
          const submenu = openedSubmenu(item, event.detail);
          if (submenu) {
            choose(index, submenu.focusFirst);
          } else {
            close();
            item.onClick?.();
          }
        }}
      >
        <span className="menu-check">
          {item.icon === undefined ? (
            item.checked ? (
              strings.symbols.checked
            ) : (
              ''
            )
          ) : (
            <MenuIconOf icon={item.icon} />
          )}
        </span>
        {item.details?.map((detail, at) => (
          <span
            key={at}
            className={[
              'menu-detail',
              ...(typeof detail === 'string' ? [] : ['hash']),
              ...(item.detailsBlank === true ? ['blank'] : []),
            ].join(' ')}
          >
            <HighlightWords text={detailText(detail)} filter={filter} />
          </span>
        ))}
        {item.content !== undefined ? (
          item.content
        ) : item.sentence !== undefined && item.struck === true ? (
          <span className="menu-struck">
            <Words filter={filter}>{item.sentence}</Words>
          </span>
        ) : item.sentence !== undefined ? (
          <Words filter={filter}>{item.sentence}</Words>
        ) : item.path === true ? (
          <NamedPath path={item.label} filter={filter} />
        ) : item.hash === true ? (
          <Words filter={filter}>{[hashed(item.label)]}</Words>
        ) : item.name === true ? (
          <Words filter={filter}>{[named(item.label)]}</Words>
        ) : (
          <HighlightWords text={item.label} filter={filter} />
        )}
        {item.note !== undefined && (
          <span className="menu-note">
            <HighlightWords text={item.note} filter={filter} />
          </span>
        )}
        {item.submenu && (
          <span className="submenu-arrow">
            <SubmenuIcon />
          </span>
        )}
      </button>
      {item.onRemove && (
        <button
          type="button"
          className="menu-remove"
          {...(item.removeTitle !== undefined && labelled(item.removeTitle))}
          tabIndex={-1}
          onMouseDown={(event) => event.preventDefault()}
          onClick={(event) => {
            event.stopPropagation();
            item.onRemove?.();
          }}
        >
          <CloseIcon />
        </button>
      )}
      {item.submenu && !item.disabled && open && (
        <Submenu
          items={item.submenu}
          filtered={item.filtered === true}
          scrolling={scrolling}
          onClose={close}
          focusFirst={byKey}
          onBack={() => {
            choose(undefined, false);
            back(index);
          }}
        />
      )}
    </div>
  );
});

function Submenu({
  items,
  filtered,
  scrolling,
  onClose,
  focusFirst,
  onBack,
}: {
  items: readonly ContextMenuItem[];
  filtered: boolean;
  scrolling: ScrollSettings;
  onClose: () => void;
  focusFirst: boolean;
  onBack: () => void;
}) {
  const element = useRef<HTMLDivElement>(null);
  const search = useMenuSearch(items);
  const { shown, filter } = search;
  useMenuFocus(element, focusFirst, filtered ? search.input : undefined);
  useWholeRows(element, menuRows, scrolling, 'children');
  const [place, setPlace] = useState<{
    left: number;
    top: number;
    height: number;
  }>();
  useLayoutEffect(() => {
    const menu = element.current;
    if (!menu) {
      return undefined;
    }
    const placed = () => {
      const entry = menu.parentElement?.getBoundingClientRect();
      if (!entry) {
        return;
      }
      const box = menu.getBoundingClientRect();
      const row = menu.querySelector('.menu-item')?.getBoundingClientRect();
      const searchBar = menu
        .querySelector(':scope > .search-bar')
        ?.getBoundingClientRect();
      const style = getComputedStyle(menu);
      const topPadding = parseFloat(style.paddingTop) || 0;
      const menuPadding =
        parseFloat(style.getPropertyValue('--menu-padding')) || 0;
      const borderTop = parseFloat(style.borderTopWidth) || 0;
      const borderBottom = parseFloat(style.borderBottomWidth) || 0;
      const extraBottom = Math.max(
        0,
        (parseFloat(style.paddingBottom) || 0) - menuPadding,
      );
      const lift =
        (searchBar === undefined ? topPadding : menuPadding) + borderTop;
      const next = submenuPlace(
        entry,
        {
          width: box.width,
          height: menu.scrollHeight - extraBottom + borderTop + borderBottom,
        },
        { width: window.innerWidth, height: window.innerHeight },
        {
          lift,
          row: row?.height || entry.height || 1,
          chrome:
            borderTop +
            (searchBar === undefined ? topPadding : searchBar.height) +
            menuPadding +
            borderBottom,
          margin: parseFloat(style.getPropertyValue('--menu-margin')) || 0,
        },
      );
      setPlace((before) =>
        before?.left === next.left &&
        before.top === next.top &&
        before.height === next.height
          ? before
          : next,
      );
    };
    placed();
    const observer = new ResizeObserver(placed);
    observer.observe(menu);
    const changed = new MutationObserver(placed);
    changed.observe(menu, { childList: true });
    const parentMenu = menu.parentElement?.closest('.menu');
    parentMenu?.addEventListener('scroll', placed, { passive: true });
    window.addEventListener('resize', placed);
    return () => {
      observer.disconnect();
      changed.disconnect();
      parentMenu?.removeEventListener('scroll', placed);
      window.removeEventListener('resize', placed);
    };
  }, []);
  return (
    <div
      ref={element}
      className={`menu submenu${filtered ? ' filtered-menu' : ''}`}
      style={
        place === undefined
          ? { opacity: 0 }
          : { left: place.left, top: place.top, maxHeight: place.height }
      }
      role="menu"
      onKeyDown={(event) => {
        if (filtered && typedIntoSearch(event, search)) {
          return;
        }
        onMenuKeyDown(event, onBack);
      }}
    >
      {filtered && <MenuSearchBar search={search} menu={element} />}
      <MenuItems
        items={shown}
        filter={filter}
        scrolling={scrolling}
        onClose={onClose}
      />
    </div>
  );
}
