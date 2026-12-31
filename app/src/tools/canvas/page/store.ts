import { pastedLink, pastedPaths } from './links';
import { droppedSize, placedBox, placedSizes } from './placing';
import { editableTextOf, isOneLineLabel, normalizedLabel } from './typedTexts';
import {
  plainNormalized,
  safePlainOffset,
} from '../../../components/editing/page/plainText';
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
  type BoardShown,
  type CanvasActions,
  type CanvasSource,
  type CanvasState,
  type CanvasTab,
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
  return {
    id,
    text,
    anchor: safePlainOffset(text, anchor),
    head: safePlainOffset(text, head),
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

function updateTab(
  tabs: ReadonlyMap<string, CanvasTab>,
  tab: string,
  update: (existing: CanvasTab) => CanvasTab,
): ReadonlyMap<string, CanvasTab> {
  const existing = tabs.get(tab) ?? {};
  const next = update(existing);
  return next === existing ? tabs : new Map(tabs).set(tab, next);
}

function loadedBoard(shown: BoardShown | undefined): Board | undefined {
  return shown !== undefined && 'board' in shown ? shown.board : undefined;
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
      rejectedText:
        { readonly id: string; readonly session: number } | undefined,
    ): Typing | undefined => {
      if (made !== undefined) {
        pendingTexts.delete(tab);
        const text =
          board?.nodes.find((each) => each.id === made)?.type === 'text'
            ? editableTextOf(board, made)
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
        const text = editableTextOf(board, waiting.id);
        return text === undefined
          ? undefined
          : typingIn(text, waiting, ++sessions);
      }
      const current = get().tabs.get(tab);
      const typing = current?.typing;
      if (typing === undefined) {
        pendingTexts.delete(tab);
        return undefined;
      }
      const nextText = editableTextOf(board, typing.id);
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
      if (rejectedText !== undefined) {
        if (
          rejectedText.id !== typing.id ||
          rejectedText.session !== typing.session
        ) {
          return typing;
        }
        const pending = pendingTexts.get(tab);
        if (pending !== undefined && pending.length > 0) {
          pending.shift();
          if (pending.length > 0) {
            if (pending.length === 1 && pending[0] === nextText) {
              pendingTexts.delete(tab);
            }
            return typing;
          }
          pendingTexts.delete(tab);
        }
        const { goalColumn: _goal, assoc: _assoc, ...keptTyping } = typing;
        return {
          ...keptTyping,
          text: nextText,
          anchor: safePlainOffset(nextText, typing.anchor),
          head: safePlainOffset(nextText, typing.head),
        };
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
        const previousText = editableTextOf(
          loadedBoard(current?.board),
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
          const current = get().tabs.get(tab);
          const origin = current?.origin;
          const selected = current?.selection;
          const coloring = current?.coloring;
          const typing = current?.typing ?? kept.get(tab);
          return {
            ...(origin !== undefined && { origin }),
            ...(selected !== undefined && { selected }),
            ...(coloring !== undefined && { coloring }),
            ...current?.find,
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
            scrolls: [...(current?.scrolls ?? noScrolls)].map(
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
              : editableTextOf(
                  loadedBoard(get().tabs.get(tab)?.board),
                  typing.id,
                );
          if (typing !== undefined && text === undefined) {
            kept.set(tab, typing);
          }
          set((state) => ({
            tabs: updateTab(state.tabs, tab, (existing) => ({
              ...(existing.board !== undefined && { board: existing.board }),
              ...(existing.files !== undefined && { files: existing.files }),
              ...(origin !== undefined && { origin: snapped(origin) }),
              ...(scrolls !== undefined &&
                scrolls.length > 0 && {
                  scrolls: new Map(
                    scrolls.map(({ id, scroll }) => [id, scroll]),
                  ),
                }),
              ...(selected !== undefined && { selection: selected }),
              ...(coloring !== undefined && { coloring }),
              ...(search !== undefined && {
                find: {
                  finding: finding === true,
                  search,
                  current: current ?? 0,
                },
              }),
              ...(typing !== undefined &&
                text !== undefined && {
                  typing: typingIn(text, typing, ++sessions),
                }),
            })),
          }));
        },
        forget: (tab) => {
          kept.delete(tab);
          pendingTexts.delete(tab);
          set((state) => ({ tabs: without(state.tabs, tab) }));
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
            set({ tab: message.tab, file: message.file, placing: undefined });
            break;
          case 'hide':
            set({ ...hidden, placing: undefined });
            break;
          case 'files':
            set((state) => ({
              tabs: updateTab(state.tabs, message.tab, (existing) => ({
                ...existing,
                files: message.files,
              })),
            }));
            break;
          case 'titles':
            set((state) => ({
              titles: keptTitles(state.titles, message.titles),
            }));
            break;
          case 'settings':
            set({ showGrid: message.showGrid });
            break;
          case 'askChangedOnDisk':
            set((state) => ({
              tabs: updateTab(state.tabs, message.tab, (existing) => ({
                ...existing,
                askingChanged: true,
              })),
            }));
            break;
          case 'closed': {
            if (get().tab === message.tab) {
              set({ ...hidden, placing: undefined });
            }
            tabs.closed(message.tab);
            break;
          }
          case 'board': {
            const { tab } = message;
            const shown: BoardShown =
              'board' in message
                ? {
                    file: message.file,
                    board: message.board,
                    ...(message.changed === true && { changed: true }),
                    ...(message.newFile === true && { newFile: true }),
                  }
                : { file: message.file, error: message.error };
            const board = 'board' in message ? message.board : undefined;
            const made = 'board' in message ? message.made : undefined;
            const reloaded = 'board' in message ? message.reloaded : undefined;
            const rejectedText =
              'board' in message ? message.rejectedText : undefined;
            const ids = new Set([
              ...(board?.nodes.map((node) => node.id) ?? []),
              ...(board?.edges.map((edge) => edge.id) ?? []),
            ]);
            const still = (get().tabs.get(tab)?.selection ?? []).filter((id) =>
              ids.has(id),
            );
            const typing = typingAfter(
              tab,
              board,
              made,
              reloaded,
              rejectedText,
            );
            set((state) => ({
              tabs: updateTab(state.tabs, tab, (existing) => {
                const {
                  typing: _was,
                  askingChanged: _wasAsking,
                  ...rest
                } = existing;
                const keepAsking =
                  existing.askingChanged === true &&
                  reloaded !== true &&
                  'board' in message &&
                  message.changed === true;
                return {
                  ...rest,
                  board: shown,
                  selection: made === undefined ? still : [made],
                  ...(typing !== undefined && { typing }),
                  ...(keepAsking && { askingChanged: true as const }),
                };
              }),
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
        set((state) => ({
          tabs: updateTab(state.tabs, tab, (existing) => ({
            ...existing,
            origin,
          })),
        }));
        tabs.changed(tab);
      },
      panHome: (tab) => {
        set((state) => ({
          tabs: updateTab(state.tabs, tab, (existing) => {
            if (existing.origin === undefined) {
              return existing;
            }
            const { origin: _was, ...rest } = existing;
            return rest;
          }),
        }));
        tabs.changed(tab);
      },
      originOf: (tab) => get().tabs.get(tab)?.origin,
      typingOf: (tab) => get().tabs.get(tab)?.typing,
      select: (tab, ids) => {
        set((state) => ({
          tabs: updateTab(state.tabs, tab, (existing) => ({
            ...existing,
            selection: ids,
          })),
        }));
        tabs.changed(tab);
      },
      selectedOf: (tab) => get().tabs.get(tab)?.selection ?? [],
      place: (placing) => set({ placing }),
      startTyping: (tab, id, span) => {
        const current = get().tabs.get(tab);
        const text = editableTextOf(loadedBoard(current?.board), id);
        if (text === undefined) {
          return;
        }
        pendingTexts.delete(tab);
        const scroll = current?.scrolls?.get(id);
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
          tabs: updateTab(state.tabs, tab, (existing) => ({
            ...existing,
            typing,
            selection: [id],
          })),
        }));
        tabs.changed(tab);
      },
      typed: (tab, caret) => {
        const current = get().tabs.get(tab);
        const typing = current?.typing;
        if (typing === undefined) {
          return;
        }
        const label = isOneLineLabel(loadedBoard(current?.board), typing.id);
        const changed = caret.text !== typing.text;
        const normalizedCaret =
          changed && label
            ? (() => {
                const text = normalizedLabel(caret.text);
                const mapOffset = (offset: number) =>
                  safePlainOffset(
                    text,
                    normalizedLabel(caret.text.slice(0, Math.max(0, offset)))
                      .length,
                  );
                return {
                  ...caret,
                  text,
                  anchor: mapOffset(caret.anchor),
                  head: mapOffset(caret.head),
                };
              })()
            : caret;
        const next = changed
          ? plainNormalized(normalizedCaret)
          : {
              ...caret,
              anchor: safePlainOffset(caret.text, caret.anchor),
              head: safePlainOffset(caret.text, caret.head),
            };
        set((state) => ({
          tabs: updateTab(state.tabs, tab, (existing) => ({
            ...existing,
            typing: {
              id: typing.id,
              session: typing.session,
              ...(typing.scroll !== undefined && { scroll: typing.scroll }),
              ...next,
            },
          })),
        }));
        if (next.text !== typing.text) {
          const queued = pendingTexts.get(tab);
          if (queued === undefined) {
            pendingTexts.set(tab, [next.text]);
          } else {
            queued.push(next.text);
          }
          post({
            type: 'edit',
            tab,
            edit: {
              kind: 'text',
              id: typing.id,
              text: next.text,
              session: typing.session,
            },
          });
        }
        tabs.changed(tab);
      },
      scrollNode: (tab, id, scroll) => {
        if (get().tabs.get(tab)?.scrolls?.get(id) === scroll) {
          return;
        }
        set((state) => ({
          tabs: updateTab(state.tabs, tab, (existing) => ({
            ...existing,
            scrolls: new Map(existing.scrolls).set(id, scroll),
          })),
        }));
        tabs.changed(tab);
      },
      scrollsOf: (tab) => get().tabs.get(tab)?.scrolls ?? noScrolls,
      scrollTyped: (tab, scroll, free = false) => {
        const typing = get().tabs.get(tab)?.typing;
        if (
          typing === undefined ||
          (typing.scroll === scroll && (typing.scrollFree === true) === free)
        ) {
          return;
        }
        const { scrollFree: _was, ...rest } = typing;
        set((state) => ({
          tabs: updateTab(state.tabs, tab, (existing) => ({
            ...existing,
            typing: {
              ...rest,
              scroll,
              ...(free && { scrollFree: true as const }),
            },
          })),
        }));
        tabs.changed(tab);
      },
      stopTyping: (tab) => {
        kept.delete(tab);
        pendingTexts.delete(tab);
        const typing = get().tabs.get(tab)?.typing;
        set((state) => ({
          tabs: updateTab(state.tabs, tab, (existing) => {
            if (existing.typing === undefined && typing === undefined) {
              return existing;
            }
            const { typing: _was, ...rest } = existing;
            return {
              ...rest,
              ...(typing !== undefined && {
                scrolls: new Map(existing.scrolls).set(
                  typing.id,
                  typing.scroll ?? 0,
                ),
              }),
            };
          }),
        }));
        tabs.changed(tab);
      },
      edit: (tab, edit) => post({ type: 'edit', tab, edit }),
      undo: (tab) => post({ type: 'undo', tab }),
      redo: (tab) => post({ type: 'redo', tab }),
      save: (tab, options) =>
        post({
          type: 'save',
          tab,
          ...(options?.overwriteChanged === true && { overwriteChanged: true }),
        }),
      reload: (tab) => post({ type: 'reload', tab }),
      answerChanged: (tab) =>
        set((state) => ({
          tabs: updateTab(state.tabs, tab, (existing) => {
            if (existing.askingChanged !== true) {
              return existing;
            }
            const { askingChanged: _was, ...rest } = existing;
            return rest;
          }),
        })),
      toggleGrid: () => {
        const shown = !get().showGrid;
        set({ showGrid: shown });
        post({ type: 'showGrid', shown });
      },
      dropFiles: (tab, files, box) => dropped(files, { tab, box }),
      pasteOnBoard: (tab, text, at, unit) => {
        const url = pastedLink(text);
        const paths = url === undefined ? pastedPaths(text) : undefined;
        const box = placedBox(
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
          tabs: updateTab(state.tabs, tab, (existing) => ({
            ...existing,
            coloring: { nodes, edges },
          })),
        }));
        tabs.changed(tab);
      },
      keepColorTyped: (tab, typed) => {
        const coloring = get().tabs.get(tab)?.coloring;
        if (coloring === undefined) {
          return;
        }
        set((state) => ({
          tabs: updateTab(state.tabs, tab, (existing) => ({
            ...existing,
            coloring: { ...coloring, typed },
          })),
        }));
        tabs.changed(tab);
      },
      answerColor: (tab, color) => {
        const coloring = get().tabs.get(tab)?.coloring;
        set((state) => ({
          tabs: updateTab(state.tabs, tab, (existing) => {
            if (existing.coloring === undefined) {
              return existing;
            }
            const { coloring: _was, ...rest } = existing;
            return rest;
          }),
        }));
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
          tabs: updateTab(state.tabs, tab, (existing) => ({
            ...existing,
            find: {
              ...(existing.find ?? noFind),
              ...find,
            },
          })),
        }));
        tabs.changed(tab);
      },
      findOf: (tab) => get().tabs.get(tab)?.find ?? noFind,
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
