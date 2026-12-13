import { createContext, useContext } from 'react';
import { createStore, useStore, type StoreApi } from 'zustand';
import { TabLife } from '../../../lib/page/tabLife';
import { withEntry } from '../../../lib/page/tabKeyed';
import type { Infer } from '../../../lib/shared/schema';
import { json, type Json } from '../../../lib/shared/schema';
import { strings } from '../../../lib/shared/strings';
import { noViews, type ToolViews } from '../../../shell/page/toolViews';
import type { ListedSettings, SettingsToHost } from '../shared/protocol';
import {
  settingsDefaults,
  shownView,
  type SettingsActions,
  type SettingsSource,
  type SettingsState,
} from './state';
import {
  blankView,
  settingsViewSchema,
  type Draft,
  type SettingsView,
  type Typed,
} from './tabView';
import { filled, plain, same } from './values';

function withKnown(
  before: ListedSettings | undefined,
  { settings, problems, changeable }: ListedSettings,
): ListedSettings {
  const known = new Map(before?.settings.map((each) => [each.path, each]));
  return {
    settings: settings.map((setting) => {
      const was = known.get(setting.path);
      return was !== undefined && same(was, setting) ? was : setting;
    }),
    problems,
    changeable,
  };
}

const settingIn = (field: string): string => field.replace(/\[.*$/s, '');

const withoutDrafts = (
  view: SettingsView,
  gone: (path: string, draft: Draft) => boolean,
): SettingsView => ({
  ...view,
  drafts: Object.fromEntries(
    Object.entries(view.drafts).filter(([path, draft]) => !gone(path, draft)),
  ),
});

const keptView = (view: SettingsView): Infer<typeof settingsViewSchema> => {
  const { typed, scroll, focus, ...rest } = view;
  return {
    ...rest,
    ...(typed !== undefined && { typed }),
    ...(scroll !== undefined && { scroll }),
    ...(focus !== undefined && { focus }),
  };
};

export function createSettingsStore(
  post: (message: SettingsToHost) => void,
  initial: Partial<SettingsSource> = {},
  views: ToolViews = noViews,
): StoreApi<SettingsState> {
  let life: TabLife<Infer<typeof settingsViewSchema>> | undefined;
  const store = createStore<SettingsState>()((set, get) => {
    const tabs = new TabLife(
      views,
      settingsViewSchema,
      {
        viewOf: (tab) => keptView(get().views.get(tab) ?? blankView),
        restore: (tab, view) =>
          set((state) => ({
            views: withEntry(state.views, tab, { ...blankView, ...view }),
          })),
        forget: (tab) =>
          set((state) => ({ views: withEntry(state.views, tab, undefined) })),
      },
      () => get().tab,
    );
    life = tabs;
    const changeView = (change: (view: SettingsView) => SettingsView) =>
      set((state) =>
        state.tab === undefined
          ? {}
          : {
              views: withEntry(
                state.views,
                state.tab,
                change(shownView(state)),
              ),
            },
      );
    const settingOf = (path: string) =>
      get().listed?.settings.find((each) => each.path === path);
    const dropDraft = (path: string) =>
      changeView((view) => withoutDrafts(view, (each) => each === path));
    const keepDraft = (path: string, value: Json) => {
      const from = json().decode(plain(settingOf(path)?.value));
      if (from !== undefined) {
        changeView((view) => ({
          ...view,
          drafts: { ...view.drafts, [path]: { value, from } },
        }));
      }
    };
    const hidden = {
      tab: undefined,
      section: undefined,
      wanted: undefined,
      confirming: false,
    };
    const actions: SettingsActions = {
      receive: (message) => {
        const leaving = get().tab;
        switch (message.type) {
          case 'show':
            tabs.showing(message.tab, leaving);
            set({ tab: message.tab });
            break;
          case 'hide':
            set(hidden);
            break;
          case 'closed':
            if (leaving === message.tab) {
              set(hidden);
            }
            tabs.closed(message.tab);
            break;
          case 'listed': {
            const { type: _type, ...listed } = message;
            const { sent } = get();
            const saved = new Map(
              listed.settings.map(({ path, value }) => [path, plain(value)]),
            );
            const changedSince = (path: string, from: Json) =>
              !same(saved.get(path), from);
            const typedStill = (typed: Typed | undefined) => {
              if (typed === undefined) {
                return undefined;
              }
              const path = settingIn(typed.field);
              const from = json().decode(saved.get(path));
              return from === undefined ||
                (!sent.has(path) && changedSince(path, typed.from))
                ? undefined
                : { ...typed, from };
            };
            changeView((view) => ({
              ...withoutDrafts(
                view,
                (path, { from }) => sent.has(path) || changedSince(path, from),
              ),
              typed: typedStill(view.typed),
            }));
            set((state) => ({
              listed: withKnown(state.listed, listed),
              sent: settingsDefaults.sent,
            }));
            break;
          }
          case 'refused':
            changeView((view) => {
              const draft = view.drafts[message.path];
              return {
                ...view,
                drafts: {
                  ...view.drafts,
                  ...(draft !== undefined && {
                    [message.path]: { ...draft, refused: message.problems },
                  }),
                },
              };
            });
            set((state) => ({
              sent: new Set(
                [...state.sent].filter((path) => path !== message.path),
              ),
            }));
            break;
          case 'reveal':
            changeView((view) => ({
              ...view,
              query: '',
              changedOnly: false,
              scroll: undefined,
              focus: undefined,
            }));
            set({ wanted: { field: message.path } });
            break;
          default:
            message satisfies never;
        }
        if (message.type === 'show' || message.type === 'hide') {
          tabs.settled(leaving, get().tab);
        }
      },
      change: (path, next) => {
        const value = json().decode(filled(plain(next)));
        const setting = settingOf(path);
        if (value === undefined || setting === undefined) {
          return;
        }
        if (
          same(value, plain(setting.value)) &&
          setting.problems === undefined
        ) {
          dropDraft(path);
          return;
        }
        keepDraft(path, value);
        set((state) => ({ sent: new Set([...state.sent, path]) }));
        post({ type: 'change', path, value });
      },
      draft: (path, next) => {
        const value = json().decode(plain(next));
        if (value !== undefined) {
          keepDraft(path, value);
        }
      },
      reset: (path) => {
        dropDraft(path);
        post({ type: 'reset', path });
      },
      resetAll: () => {
        changeView((view) => ({ ...view, drafts: {}, typed: undefined }));
        set({ confirming: false });
        post({ type: 'resetAll' });
        post({ type: 'asking', open: false });
      },
      confirm: (confirming) => {
        set({ confirming });
        post({ type: 'asking', open: confirming });
      },
      type: (field, text) => {
        const from = json().decode(plain(settingOf(settingIn(field))?.value));
        changeView((view) => ({
          ...view,
          typed:
            text === undefined || from === undefined
              ? undefined
              : { field, text, from },
        }));
        if (text !== undefined) {
          post({ type: 'typing' });
        }
      },
      expand: (item, expanded) =>
        changeView((view) => ({
          ...view,
          expanded: [
            ...view.expanded.filter((each) => each !== item),
            ...(expanded ? [item] : []),
          ],
        })),
      updateView: (patch) => {
        changeView((view) => ({ ...view, ...patch }));
        if (patch.query !== undefined) {
          post({ type: 'typing' });
        }
      },
      atSection: (section) => {
        if (get().section !== section) {
          set({ section });
        }
      },
      want: (wanted) => set({ wanted }),
      keepTabs: () => tabs.flush(),
      releaseTab: (tab) => tabs.release(tab, get().tab),
    };
    return { ...settingsDefaults, ...initial, ...actions };
  });
  store.subscribe((next, prev) => {
    if (next.views !== prev.views) {
      for (const [tab, view] of next.views) {
        if (prev.views.get(tab) !== view) {
          life?.changed(tab);
        }
      }
    }
  });
  return store;
}

export const SettingsStore = createContext<StoreApi<SettingsState> | undefined>(
  undefined,
);

export function useSettingsStore(): StoreApi<SettingsState> {
  const store = useContext(SettingsStore);
  if (store === undefined) {
    throw new Error(strings.errors.storeOutsideProvider('settings'));
  }
  return store;
}

export function useSettings<T>(select: (state: SettingsState) => T): T {
  return useStore(useSettingsStore(), select);
}

export function useSettingsActions(): SettingsActions {
  return useSettingsStore().getState();
}
