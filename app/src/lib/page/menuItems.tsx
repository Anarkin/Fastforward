import { labelled, tip } from './tips';
import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  CloseIcon,
  ImageIcon,
  SevenZipIcon,
  SubmenuIcon,
  ToolIcon,
} from './icons';
import { NamedPath, Words } from './name';
import { named } from '../shared/sentences';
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
import type { ContextMenuItem, MenuIcon } from './contextMenuItem';
import { narrows, noFilter, searchFilter, type Filter } from '../shared/filter';
import { filteredItems, leavesOf, menuFont } from './menuFilter';
import {
  openSubmenuStore,
  useSubmenuOpen,
  type OpenSubmenuStore,
} from './openSubmenu';
import { SearchBar } from './searchBar';
import { letterTyped, pressedAlone } from '../shared/keymap';
import { noSearch } from '../shared/searchOptions';
import type { ScrollSettings } from './scrollSettings';
import { useWholeRows } from './wholeRows';

function MenuIconOf({ icon }: { icon: MenuIcon }) {
  switch (icon) {
    case 'sevenZip':
      return <SevenZipIcon />;
    case 'image':
      return <ImageIcon />;
    case 'terminal':
    case 'commander':
    case 'git':
    case 'viewer':
    case 'diff':
    case 'editor':
    case 'canvas':
      return <ToolIcon tool={icon} />;
    default:
      return icon satisfies never;
  }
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
        opened.hover(item.submenu ? index : undefined);
      }}
    >
      <button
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
        className={`menu-item ${item.submenu ? 'has-submenu' : ''}`}
        role={item.checked === undefined ? 'menuitem' : 'menuitemcheckbox'}
        aria-checked={item.checked}
        data-access-key={item.accessKey}
        aria-keyshortcuts={item.accessKey}
        {...tip(item.title)}
        aria-haspopup={item.submenu ? 'menu' : undefined}
        aria-expanded={item.submenu ? open : undefined}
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
          <span key={at} className="menu-detail">
            <HighlightWords text={detail} filter={filter} />
          </span>
        ))}
        {item.sentence !== undefined && item.struck === true ? (
          <span className="menu-struck">
            <Words filter={filter}>{item.sentence}</Words>
          </span>
        ) : item.sentence !== undefined ? (
          <Words filter={filter}>{item.sentence}</Words>
        ) : item.path === true ? (
          <NamedPath path={item.label} filter={filter} />
        ) : item.name === true ? (
          <Words filter={filter}>{[named(item.label)]}</Words>
        ) : (
          <HighlightWords text={item.label} filter={filter} />
        )}
        {item.submenu && (
          <span className="submenu-arrow">
            <SubmenuIcon />
          </span>
        )}
      </button>
      {item.onRemove && (
        <button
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
      {item.submenu && open && (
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
  const input = useRef<HTMLInputElement>(null);
  const [{ query, options }, setSearch] = useState(noSearch);
  const filter = useMemo(() => searchFilter(query, options), [query, options]);
  const shown = narrows(filter)
    ? filteredItems(leavesOf(items), filter)
    : items;
  useMenuFocus(element, focusFirst, filtered ? input : undefined);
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
      const box = menu.getBoundingClientRect();
      const entry = menu.parentElement?.getBoundingClientRect();
      if (!entry) {
        return;
      }
      const row = menu.querySelector('.menu-item')?.getBoundingClientRect();
      const style = getComputedStyle(menu);
      const lift =
        (parseFloat(style.paddingTop) || 0) +
        (parseFloat(style.borderTopWidth) || 0);
      const next = submenuPlace(
        entry,
        { width: box.width, height: menu.scrollHeight },
        { width: window.innerWidth, height: window.innerHeight },
        {
          lift,
          row: row?.height || 1,
          chrome:
            lift +
            (parseFloat(style.getPropertyValue('--menu-padding')) || 0) +
            (parseFloat(style.borderBottomWidth) || 0),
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
    return () => observer.disconnect();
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
        if (
          filtered &&
          event.target !== input.current &&
          pressedAlone(event) &&
          letterTyped(event) !== undefined
        ) {
          input.current?.focus();
          event.stopPropagation();
          return;
        }
        onMenuKeyDown(event, onBack);
      }}
    >
      {filtered && (
        <SearchBar
          font={menuFont(items)}
          compact
          query={query}
          options={options}
          found={{
            current: -1,
            matches: shown.filter((item) => !('separator' in item)).length,
          }}
          placeholder={strings.search.placeholder}
          input={input}
          onQuery={(next) => setSearch({ query: next, options })}
          onOptions={(next) => setSearch({ query, options: next })}
          onKeyDown={(event) => {
            const wanted = keyPressed(keymap.menuFilter, event);
            const first = element.current?.querySelector<HTMLButtonElement>(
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
      )}
      <MenuItems
        items={shown}
        filter={filter}
        scrolling={scrolling}
        onClose={onClose}
      />
    </div>
  );
}
