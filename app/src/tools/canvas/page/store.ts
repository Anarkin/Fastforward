import { pastedLink, pastedPaths } from './links';
import { droppedSize, fileBox, ghostId, placedSizes } from './placing';
import { typedTextOf } from './typedTexts';
import { createContext, useContext } from 'react';
import { createStore, useStore, type StoreApi } from 'zustand';
import { strings } from '../../../lib/shared/strings';
import { TabLife } from '../../../lib/page/tabLife';
import { noViews, type ToolViews } from '../../../shell/page/toolViews';
import type { Board } from '../shared/board';
import type { CanvasToHost, CanvasDrop } from '../shared/protocol';
import { canvasViewSchema } from './tabView';
import { snapped } from './pan';
import {
  canvasDefaults,
  noFind,
  type CanvasActions,
  type CanvasSource,
  type CanvasState,
  type Typing,
} from './state';

interface Kept {
  readonly id: string;
  readonly anchor: number;
  readonly head: number;
  readonly scroll?: number | undefined;
}

function typingIn(
  text: string,
  { id, anchor, head, scroll }: Kept,
  session: number,
): Typing {
  const within = (at: number) => Math.max(0, Math.min(text.length, at));
  return {
    id,
    text,
    anchor: within(anchor),
    head: within(head),
    session,
    ...(scroll !== undefined && { scroll, scrollFree: true as const }),
  };
}

const hidden = { tab: undefined, file: undefined };

function without<T>(
  map: ReadonlyMap<string, T>,
  tab: string,
): ReadonlyMap<string, T> {
  if (!map.has(tab)) {
    return map;
  }
  const next = new Map(map);
  next.delete(tab);
  return next;
}

const noScrolls: ReadonlyMap<string, number> = new Map();

const maxPageTitles = 500;

function keptTitles(
  existing: ReadonlyMap<string, string>,
  added: Readonly<Record<string, string>>,
): Map<string, string> {
  const next = new Map(existing);
  for (const [url, title] of Object.entries(added)) {
    next.delete(url);
    next.set(url, title);
  }
  while (next.size > maxPageTitles) {
    const oldest = next.keys().next().value;
    if (oldest === undefined) {
      break;
    }
    next.delete(oldest);
  }
  return next;
}

export function createCanvasStore(
  post: (message: CanvasToHost) => void,
  initial: Partial<CanvasSource> = {},
  views: ToolViews = noViews,
  dropped: (files: readonly File[], message: CanvasDrop) => void = () => {},
): StoreApi<CanvasState> {
  return createStore<CanvasState>()((set, get) => {
    let sessions = Date.now();
    const kept = new Map<string, Kept>();
    const pendingTexts = new Map<string, string[]>();
    const typingAfter = (
      tab: string,
      board: Board | undefined,
      made: string | undefined,
      reloaded: true | undefined,
    ): Typing | undefined => {
      if (made !== undefined) {
        pendingTexts.delete(tab);
        const text =
          board?.nodes.find((each) => each.id === made)?.type === 'text'
            ? typedTextOf(board, made)
            : undefined;
        return text === undefined
          ? undefined
          : typingIn(
              text,
              { id: made, anchor: text.length, head: text.length },
              ++sessions,
            );
      }
      const waiting = kept.get(tab);
      if (waiting !== undefined) {
        kept.delete(tab);
        pendingTexts.delete(tab);
        const text = typedTextOf(board, waiting.id);
        return text === undefined
          ? undefined
          : typingIn(text, waiting, ++sessions);
      }
      const typing = get().typings.get(tab);
      if (typing === undefined) {
        pendingTexts.delete(tab);
        return undefined;
      }
      const nextText = typedTextOf(board, typing.id);
      if (nextText === undefined) {
        pendingTexts.delete(tab);
        return undefined;
      }
      if (reloaded === true) {
        if (nextText !== typing.text) {
          pendingTexts.delete(tab);
          return undefined;
        }
        return typing;
      }
      const pending = pendingTexts.get(tab);
      if (pending !== undefined && pending.length > 0) {
        const matched = pending.indexOf(nextText);
        if (matched >= 0) {
          pending.splice(0, matched + 1);
          if (pending.length === 0) {
            pendingTexts.delete(tab);
          }
          return typing;
        }
        const previousText = typedTextOf(
          get().boards.get(tab)?.board,
          typing.id,
        );
        if (nextText === previousText || nextText === typing.text) {
          return typing;
        }
      }
      if (nextText !== typing.text) {
        pendingTexts.delete(tab);
        return undefined;
      }
      return typing;
    };
    const tabs = new TabLife(
      views,
      canvasViewSchema,
      {
        viewOf: (tab) => {
          const origin = get().origins.get(tab);
          const selected = get().selections.get(tab);
          const coloring = get().colorings.get(tab);
          const typing = get().typings.get(tab) ?? kept.get(tab);
          return {
            ...(origin !== undefined && { origin }),
            ...(selected !== undefined && { selected }),
            ...(coloring !== undefined && { coloring }),
            ...get().finds.get(tab),
            ...(typing !== undefined && {
              typing: {
                id: typing.id,
                anchor: typing.anchor,
                head: typing.head,
                ...(typing.scroll !== undefined && {
                  scroll: typing.scroll,
                }),
              },
            }),
            scrolls: [...(get().scrolls.get(tab) ?? noScrolls)].map(
              ([id, scroll]) => ({ id, scroll }),
            ),
          };
        },
        restore: (
          tab,
          {
            origin,
            selected,
            typing,
            coloring,
            scrolls,
            finding,
            search,
            current,
          },
        ) => {
          const text =
            typing === undefined
              ? undefined
              : typedTextOf(get().boards.get(tab)?.board, typing.id);
          if (typing !== undefined && text === undefined) {
            kept.set(tab, typing);
          }
          set((state) => ({
            origins:
              origin === undefined
                ? without(state.origins, tab)
                : new Map(state.origins).set(tab, snapped(origin)),
            scrolls:
              scrolls === undefined || scrolls.length === 0
                ? without(state.scrolls, tab)
                : new Map(state.scrolls).set(
                    tab,
                    new Map(scrolls.map(({ id, scroll }) => [id, scroll])),
                  ),
            selections:
              selected === undefined
                ? without(state.selections, tab)
                : new Map(state.selections).set(tab, selected),
            colorings:
              coloring === undefined
                ? without(state.colorings, tab)
                : new Map(state.colorings).set(tab, coloring),
            finds:
              search === undefined
                ? without(state.finds, tab)
                : new Map(state.finds).set(tab, {
                    finding: finding === true,
                    search,
                    current: current ?? 0,
                  }),
            typings:
              typing === undefined || text === undefined
                ? without(state.typings, tab)
                : new Map(state.typings).set(
                    tab,
                    typingIn(text, typing, ++sessions),
                  ),
          }));
        },
        forget: (tab) => {
          kept.delete(tab);
          pendingTexts.delete(tab);
          set((state) => ({
            boards: without(state.boards, tab),
            files: without(state.files, tab),
            typings: without(state.typings, tab),
            origins: without(state.origins, tab),
            scrolls: without(state.scrolls, tab),
            selections: without(state.selections, tab),
            colorings: without(state.colorings, tab),
            finds: without(state.finds, tab),
          }));
        },
      },
      () => get().tab,
    );
    const actions: CanvasActions = {
      receive: (message) => {
        const leaving = get().tab;
        switch (message.type) {
          case 'show':
            tabs.showing(message.tab, leaving);
            set({ tab: message.tab, file: message.file });
            break;
          case 'hide':
            set({ ...hidden, placing: undefined });
            break;
          case 'files':
            set((state) => ({
              files: new Map(state.files).set(message.tab, message.files),
            }));
            break;
          case 'titles':
            set((state) => ({
              titles: keptTitles(state.titles, message.titles),
            }));
            break;
          case 'closed': {
            if (get().tab === message.tab) {
              set(hidden);
            }
            tabs.closed(message.tab);
            break;
          }
          case 'board': {
            const { type: _type, tab, made, reloaded, ...shown } = message;
            const ids = new Set([
              ...(shown.board?.nodes.map((node) => node.id) ?? []),
              ...(shown.board?.edges.map((edge) => edge.id) ?? []),
            ]);
            const still = (get().selections.get(tab) ?? []).filter((id) =>
              ids.has(id),
            );
            const typing = typingAfter(tab, shown.board, made, reloaded);
            set((state) => ({
              boards: new Map(state.boards).set(tab, shown),
              selections: new Map(state.selections).set(
                tab,
                made === undefined ? still : [made],
              ),
              typings:
                typing === undefined
                  ? without(state.typings, tab)
                  : new Map(state.typings).set(tab, typing),
            }));
            tabs.changed(tab);
            break;
          }
          default:
            message satisfies never;
        }
        if (message.type === 'show' || message.type === 'hide') {
          tabs.settled(leaving, get().tab);
        }
      },
      pan: (tab, origin) => {
        set((state) => ({ origins: new Map(state.origins).set(tab, origin) }));
        tabs.changed(tab);
      },
      panHome: (tab) => {
        set((state) => ({ origins: without(state.origins, tab) }));
        tabs.changed(tab);
      },
      originOf: (tab) => get().origins.get(tab),
      typingOf: (tab) => get().typings.get(tab),
      select: (tab, ids) => {
        set((state) => ({
          selections: new Map(state.selections).set(tab, ids),
        }));
        tabs.changed(tab);
      },
      selectedOf: (tab) => get().selections.get(tab) ?? [],
      place: (placing) => set({ placing }),
      startTyping: (tab, id, span) => {
        const text = typedTextOf(get().boards.get(tab)?.board, id);
        if (text === undefined) {
          return;
        }
        pendingTexts.delete(tab);
        const scroll = get().scrolls.get(tab)?.get(id);
        const typing = {
          ...typingIn(
            text,
            {
              id,
              anchor: span?.anchor ?? text.length,
              head: span?.head ?? text.length,
            },
            ++sessions,
          ),
          ...(scroll !== undefined && {
            scroll,
            scrollFree: true as const,
          }),
        };
        set((state) => ({
          typings: new Map(state.typings).set(tab, typing),
          selections: new Map(state.selections).set(tab, [id]),
        }));
        tabs.changed(tab);
      },
      typed: (tab, caret) => {
        const typing = get().typings.get(tab);
        if (typing === undefined) {
          return;
        }
        set((state) => ({
          typings: new Map(state.typings).set(tab, {
            id: typing.id,
            session: typing.session,
            ...(typing.scroll !== undefined && { scroll: typing.scroll }),
            ...caret,
          }),
        }));
        if (caret.text !== typing.text) {
          const queued = pendingTexts.get(tab);
          if (queued === undefined) {
            pendingTexts.set(tab, [caret.text]);
          } else {
            queued.push(caret.text);
          }
          post({
            type: 'edit',
            tab,
            edit: {
              kind: 'text',
              id: typing.id,
              text: caret.text,
              session: typing.session,
            },
          });
        }
        tabs.changed(tab);
      },
      scrollNode: (tab, id, scroll) => {
        if (get().scrolls.get(tab)?.get(id) === scroll) {
          return;
        }
        set((state) => ({
          scrolls: new Map(state.scrolls).set(
            tab,
            new Map(state.scrolls.get(tab)).set(id, scroll),
          ),
        }));
        tabs.changed(tab);
      },
      scrollsOf: (tab) => get().scrolls.get(tab) ?? noScrolls,
      scrollTyped: (tab, scroll, free = false) => {
        const typing = get().typings.get(tab);
        if (
          typing === undefined ||
          (typing.scroll === scroll && (typing.scrollFree === true) === free)
        ) {
          return;
        }
        const { scrollFree: _was, ...rest } = typing;
        set((state) => ({
          typings: new Map(state.typings).set(tab, {
            ...rest,
            scroll,
            ...(free && { scrollFree: true as const }),
          }),
        }));
        tabs.changed(tab);
      },
      stopTyping: (tab) => {
        kept.delete(tab);
        pendingTexts.delete(tab);
        const typing = get().typings.get(tab);
        set((state) => ({
          typings: without(state.typings, tab),
          ...(typing !== undefined && {
            scrolls: new Map(state.scrolls).set(
              tab,
              new Map(state.scrolls.get(tab)).set(
                typing.id,
                typing.scroll ?? 0,
              ),
            ),
          }),
        }));
        tabs.changed(tab);
      },
      edit: (tab, edit) => post({ type: 'edit', tab, edit }),
      undo: (tab) => post({ type: 'undo', tab }),
      redo: (tab) => post({ type: 'redo', tab }),
      save: (tab) => post({ type: 'save', tab }),
      dropFiles: (tab, files, box) => dropped(files, { tab, box }),
      pasteOnBoard: (tab, text, at, unit) => {
        const url = pastedLink(text);
        const paths = url === undefined ? pastedPaths(text) : undefined;
        const { id: _id, ...box } = fileBox(
          ghostId,
          { ...at, ...(url === undefined ? droppedSize : placedSizes.text) },
          unit,
        );
        if (url !== undefined) {
          post({ type: 'edit', tab, edit: { kind: 'link', url, box } });
        } else if (paths !== undefined) {
          post({ type: 'placeFiles', tab, files: paths, box });
        }
        return url !== undefined || paths !== undefined;
      },
      askColor: (tab, { nodes, edges }) => {
        set((state) => ({
          colorings: new Map(state.colorings).set(tab, { nodes, edges }),
        }));
        tabs.changed(tab);
      },
      keepColorTyped: (tab, typed) => {
        const coloring = get().colorings.get(tab);
        if (coloring === undefined) {
          return;
        }
        set((state) => ({
          colorings: new Map(state.colorings).set(tab, { ...coloring, typed }),
        }));
        tabs.changed(tab);
      },
      answerColor: (tab, color) => {
        const coloring = get().colorings.get(tab);
        set((state) => ({ colorings: without(state.colorings, tab) }));
        tabs.changed(tab);
        if (coloring !== undefined && color !== undefined) {
          post({
            type: 'edit',
            tab,
            edit: {
              kind: 'color',
              nodes: coloring.nodes,
              edges: coloring.edges,
              color,
            },
          });
        }
      },
      keepFind: (tab, find) => {
        set((state) => ({
          finds: new Map(state.finds).set(tab, {
            ...(state.finds.get(tab) ?? noFind),
            ...find,
          }),
        }));
        tabs.changed(tab);
      },
      findOf: (tab) => get().finds.get(tab) ?? noFind,
      keepTabs: () => tabs.flush(),
      releaseTab: (tab) => tabs.release(tab, get().tab),
    };
    return { ...canvasDefaults, ...initial, ...actions };
  });
}

export const CanvasStore = createContext<StoreApi<CanvasState> | undefined>(
  undefined,
);

function useCanvasStore(): StoreApi<CanvasState> {
  const store = useContext(CanvasStore);
  if (store === undefined) {
    throw new Error(strings.errors.storeOutsideProvider('canvas'));
  }
  return store;
}

export function useCanvas<T>(select: (state: CanvasState) => T): T {
  return useStore(useCanvasStore(), select);
}

export function useCanvasActions(): CanvasActions {
  return useCanvasStore().getState();
}
