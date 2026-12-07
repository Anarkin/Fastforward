import { isObject } from '../../lib/main/json';
import type { SavedTab } from './savedTabs';

export interface TabWindow {
  readonly id: string;
  readonly tabs: readonly SavedTab[];
  readonly active?: string;
}

export type Layout = readonly TabWindow[];

interface SavedWindow {
  readonly id: string;
  readonly tabs: readonly unknown[];
  readonly active?: unknown;
}

function isSavedWindow(value: unknown): value is SavedWindow {
  return (
    isObject(value) && typeof value.id === 'string' && Array.isArray(value.tabs)
  );
}

function windowWith(
  id: string,
  tabs: readonly SavedTab[],
  active: unknown,
): TabWindow {
  return {
    id,
    tabs,
    ...(typeof active === 'string' &&
      tabs.some((tab) => tab.id === active) && { active }),
  };
}

export function savedLayout(
  tabs: readonly SavedTab[],
  windows: unknown,
  active: unknown,
): Layout {
  const byId = new Map(tabs.map((tab) => [tab.id, tab]));
  const placed = new Set<string>();
  const ids = new Set<string>();
  const saved = (Array.isArray(windows) ? windows : [])
    .filter(isSavedWindow)
    .filter((window) => !ids.has(window.id) && Boolean(ids.add(window.id)));
  const layout = saved.map((window) => {
    const own = window.tabs.flatMap((id) => {
      const tab = typeof id === 'string' ? byId.get(id) : undefined;
      if (tab === undefined || placed.has(tab.id)) {
        return [];
      }
      placed.add(tab.id);
      return [tab];
    });
    return windowWith(window.id, own, window.active);
  });
  const left = tabs.filter((tab) => !placed.has(tab.id));
  const [first, ...rest] = layout;
  return first === undefined
    ? [windowWith('1', left, active)]
    : [{ ...first, tabs: [...first.tabs, ...left] }, ...rest];
}

export type Emptied = 'closed' | 'kept';

interface History {
  after(
    closed: string,
    rest: readonly { readonly id: string }[],
    index: number,
  ): string | undefined;
}

export function windowOf(layout: Layout, tab: string): TabWindow | undefined {
  return layout.find((window) => window.tabs.some((each) => each.id === tab));
}

export function activeTabOf(
  window: TabWindow | undefined,
): SavedTab | undefined {
  return window?.tabs.find((tab) => tab.id === window.active);
}

export function nextWindowId(layout: Layout): string {
  const ids = layout
    .map((window) => Number(window.id))
    .filter(Number.isInteger);
  return String(Math.max(0, ...ids) + 1);
}

export function spareWindowIds(layout: Layout): () => string {
  let made = Math.max(
    0,
    ...layout.flatMap((window) => {
      const number = /^s(\d+)$/.exec(window.id)?.[1];
      return number === undefined ? [] : [Number(number)];
    }),
  );
  return () => `s${++made}`;
}

export function nextTabId(layout: Layout): string {
  const ids = layout.flatMap((window) =>
    window.tabs.map((tab) => Number(tab.id)).filter(Number.isInteger),
  );
  return String(Math.max(0, ...ids) + 1);
}

function withWindow(
  layout: Layout,
  id: string,
  change: (window: TabWindow) => TabWindow,
): Layout {
  return layout.map((window) => (window.id === id ? change(window) : window));
}

function activeOf(
  tabs: readonly SavedTab[],
  active: string | undefined,
): { readonly active?: string } {
  return active !== undefined && tabs.some((tab) => tab.id === active)
    ? { active }
    : {};
}

function settled(window: TabWindow): TabWindow {
  const { active, ...rest } = window;
  return { ...rest, ...activeOf(rest.tabs, active) };
}

export function withActive(
  layout: Layout,
  window: string,
  tab: string | undefined,
): Layout {
  return withWindow(layout, window, (each) =>
    settled({
      id: each.id,
      tabs: each.tabs,
      ...(tab !== undefined && { active: tab }),
    }),
  );
}

export function withOpened(
  layout: Layout,
  window: string,
  tabs: readonly SavedTab[],
): Layout {
  return layout.some((each) => each.id === window)
    ? withWindow(layout, window, (each) => {
        const active = each.tabs.findIndex((tab) => tab.id === each.active);
        const at = active === -1 ? each.tabs.length : active + 1;
        return {
          ...each,
          tabs: [...each.tabs.slice(0, at), ...tabs, ...each.tabs.slice(at)],
        };
      })
    : layout;
}

export function withChanged(layout: Layout, tab: SavedTab): Layout {
  return layout.map((window) =>
    window.tabs.some((each) => each.id === tab.id)
      ? {
          ...window,
          tabs: window.tabs.map((each) => (each.id === tab.id ? tab : each)),
        }
      : window,
  );
}

export function withClosed(
  layout: Layout,
  tab: string,
  history: History,
  emptied: Emptied = 'closed',
): Layout {
  const from = windowOf(layout, tab);
  if (from === undefined) {
    return layout;
  }
  const index = from.tabs.findIndex((each) => each.id === tab);
  const rest = from.tabs.toSpliced(index, 1);
  if (rest.length === 0 && layout.length > 1 && emptied === 'closed') {
    return layout.filter((window) => window !== from);
  }
  const active =
    from.active === tab ? history.after(tab, rest, index) : from.active;
  return withWindow(layout, from.id, (window) =>
    settled({
      id: window.id,
      tabs: rest,
      ...(active !== undefined && { active }),
    }),
  );
}

export function withMoved(
  layout: Layout,
  tab: string,
  window: string,
  index: number,
  history: History,
  emptied: Emptied = 'closed',
): Layout {
  const from = windowOf(layout, tab);
  const moved = from?.tabs.find((each) => each.id === tab);
  if (
    from === undefined ||
    moved === undefined ||
    !layout.some((each) => each.id === window)
  ) {
    return layout;
  }
  if (from.id === window) {
    return withWindow(layout, window, (each) => ({
      ...each,
      tabs: each.tabs
        .filter((other) => other.id !== tab)
        .toSpliced(index, 0, moved),
    }));
  }
  return withWindow(
    withClosed(layout, tab, history, emptied),
    window,
    (each) => ({
      ...each,
      tabs: each.tabs.toSpliced(index, 0, moved),
      active: tab,
    }),
  );
}
