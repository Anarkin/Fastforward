import { createStore, type StoreApi } from 'zustand';
import { TabLife } from '../../../lib/page/tabLife';
import { optional, record, text } from '../../../lib/shared/schema';
import {
  plainSearch,
  searchOptionsSchema,
  type SearchOptions,
} from '../../../lib/shared/searchOptions';
import type { MatchesFound } from '../../../lib/shared/textMatches';
import { noViews, type ToolViews } from '../../../shell/page/toolViews';
import type {
  TerminalToHost,
  TerminalToWebview,
  TerminalToWebviewOf,
} from '../shared/protocol';

type TerminalSettings = Omit<TerminalToWebviewOf<'settings'>, 'type'>;

type ToScreen = TerminalToWebviewOf<'screen' | 'output' | 'exited'>;

export type FromScreen = Extract<
  TerminalToHost,
  {
    readonly type:
      | 'open'
      | 'input'
      | 'inputBytes'
      | 'resize'
      | 'ack'
      | 'restart'
      | 'scrolled'
      | 'selected'
      | 'noGpu';
  }
>;

interface TerminalFind {
  readonly query: string;
  readonly options: SearchOptions;
  readonly found: MatchesFound;
  readonly asked: number;
}

const nothingFound: MatchesFound = { current: 0, matches: 0 };

const terminalViewSchema = record({
  find: optional(
    record({
      query: text(),
      options: searchOptionsSchema,
    }),
  ),
});

export interface TerminalState {
  readonly shown: string | undefined;
  readonly settings: TerminalSettings | undefined;
  readonly folders: readonly string[];
  readonly finds: ReadonlyMap<string, TerminalFind>;
  readonly openFind: (tab: string, selected: string) => void;
  readonly findFor: (
    tab: string,
    query: string,
    options: SearchOptions,
  ) => void;
  readonly foundFor: (tab: string, found: MatchesFound) => void;
  readonly closeFind: (tab: string) => void;
  readonly receive: (message: TerminalToWebview) => void;
  readonly listenScreen: (handler: (message: ToScreen) => void) => () => void;
  readonly send: (message: FromScreen) => void;
  readonly newTab: () => void;
  readonly browseFolders: () => void;
  readonly openFolder: (folder: string) => void;
  readonly forgetFolder: (folder: string) => void;
  readonly keepTabs: () => void;
  readonly releaseTab: (tab: string) => string | undefined;
}

function withFind(
  finds: ReadonlyMap<string, TerminalFind>,
  tab: string,
  change: (find: TerminalFind) => TerminalFind,
): ReadonlyMap<string, TerminalFind> {
  const find = finds.get(tab);
  return find === undefined ? finds : new Map(finds).set(tab, change(find));
}

export function createTerminalStore(
  post: (message: TerminalToHost) => void,
  views: ToolViews = noViews,
): StoreApi<TerminalState> {
  const screens = new Set<(message: ToScreen) => void>();
  return createStore<TerminalState>()((set, get) => {
    const tabs = new TabLife(
      views,
      terminalViewSchema,
      {
        viewOf: (tab) => {
          const find = get().finds.get(tab);
          return find === undefined
            ? {}
            : { find: { query: find.query, options: find.options } };
        },
        restore: (tab, restored) => {
          if (restored.find === undefined) {
            return;
          }
          const { query, options } = restored.find;
          set((state) => ({
            finds: new Map(state.finds).set(tab, {
              query,
              options,
              found: nothingFound,
              asked: 0,
            }),
          }));
        },
        forget: (tab) => {
          set((state) => {
            if (!state.finds.has(tab)) {
              return state;
            }
            const finds = new Map(state.finds);
            finds.delete(tab);
            return { finds };
          });
        },
      },
      () => get().shown,
    );
    return {
      shown: undefined,
      settings: undefined,
      folders: [],
      finds: new Map(),
      openFind: (tab, selected) => {
        set((state) => {
          const kept = state.finds.get(tab);
          return {
            finds: new Map(state.finds).set(tab, {
              query: selected !== '' ? selected : (kept?.query ?? ''),
              options: kept?.options ?? plainSearch,
              found: kept?.found ?? nothingFound,
              asked: (kept?.asked ?? 0) + 1,
            }),
          };
        });
        tabs.changed(tab);
      },
      findFor: (tab, query, options) => {
        set((state) => ({
          finds: withFind(state.finds, tab, (find) => ({
            ...find,
            query,
            options,
          })),
        }));
        tabs.changed(tab);
      },
      foundFor: (tab, found) =>
        set((state) => ({
          finds: withFind(state.finds, tab, (find) => ({ ...find, found })),
        })),
      closeFind: (tab) => {
        set((state) => {
          const finds = new Map(state.finds);
          finds.delete(tab);
          return { finds };
        });
        tabs.changed(tab);
      },
      receive: (message) => {
        const leaving = get().shown;
        switch (message.type) {
          case 'settings':
            set({
              settings: {
                scrollback: message.scrollback,
                minimumContrastRatio: message.minimumContrastRatio,
                windowsPty: message.windowsPty,
              },
            });
            return;
          case 'show':
            tabs.showing(message.tab, leaving);
            set({ shown: message.tab });
            tabs.settled(leaving, message.tab);
            return;
          case 'hide':
            set({ shown: undefined });
            tabs.settled(leaving, undefined);
            return;
          case 'closed':
            if (get().shown === message.tab) {
              set({ shown: undefined });
            }
            tabs.closed(message.tab);
            return;
          case 'folders':
            set({ folders: message.folders });
            return;
          default:
            for (const screen of screens) {
              screen(message);
            }
        }
      },
      listenScreen: (handler) => {
        screens.add(handler);
        return () => {
          screens.delete(handler);
        };
      },
      send: post,
      newTab: () => post({ type: 'newTab' }),
      browseFolders: () => post({ type: 'browseFolders' }),
      openFolder: (folder) => post({ type: 'openFolder', folder }),
      forgetFolder: (folder) => {
        set((state) => ({
          folders: state.folders.filter((other) => other !== folder),
        }));
        post({ type: 'forgetFolder', folder });
      },
      keepTabs: () => tabs.flush(),
      releaseTab: (tab) => tabs.release(tab, get().shown),
    };
  });
}
