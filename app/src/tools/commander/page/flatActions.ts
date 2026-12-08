import { type CommanderToWebviewOf } from '../shared/protocol';
import { plainSearch } from '../../../lib/shared/searchOptions';
import { sides } from '../shared/sides';
import type { CommanderActions } from './state';
import type { StoreParts } from './dialogActions';
import {
  FlatLists,
  flatPanesOf,
  searchListKey,
  type FlatTiming,
  type FlatWorker,
} from './flatLists';
import { filterKey, filterOf } from './sideFilters';
import { reduceView, type ViewAction } from './view';

export function startFlatWorker(): FlatWorker {
  const worker = new Worker(new URL('flatWorker.js', location.href), {
    type: 'module',
  });
  return {
    postMessage: (message) => worker.postMessage(message),
    onAnswer: (listener) => worker.addEventListener('message', listener),
    onError: (listener) =>
      worker.addEventListener('error', (event) => {
        event.preventDefault();
        listener({ error: event.error ?? new Error(event.message) });
      }),
    terminate: () => worker.terminate(),
  };
}

export interface FlatOptions {
  readonly worker: () => FlatWorker;
  readonly timing?: FlatTiming;
}

type FlatActions = Pick<CommanderActions, 'flat' | 'stopReading'>;

export function flatActions(
  { set, get, post, onTab }: StoreParts,
  announced: (change: () => void) => void,
  flatOptions: FlatOptions,
): {
  readonly actions: FlatActions;
  readonly heard: (message: CommanderToWebviewOf<'flatFiles'>) => void;
  readonly heardSearch: (message: CommanderToWebviewOf<'searchFiles'>) => void;
  readonly reconcile: () => void;
} {
  const flats = new FlatLists(
    flatOptions.worker,
    () => reconcileFlats(),
    flatOptions.timing,
  );
  let reconciling = false;
  const reconcileFlats = () => {
    if (reconciling) {
      return;
    }
    reconciling = true;
    try {
      const state = get();
      const { view } = state;
      const live = flatPanesOf(view);
      for (const pane of flats.panes()) {
        if (!live.has(pane)) {
          flats.drop(pane);
        }
      }
      const { tab, panes } = view;
      if (tab === undefined) {
        return;
      }
      const updates: ViewAction[] = [];
      for (const side of sides) {
        const pane = panes[side];
        if (pane === undefined) {
          continue;
        }
        const flat = pane.flat;
        if (flat !== undefined) {
          const key = filterKey(tab, side);
          flats.ensure(key, flat.walk, pane.parent, {
            sort: pane.sort,
            showHidden: view.showHidden,
            fileColors: view.fileColors,
            query: filterOf(state, side)?.query ?? '',
            options: filterOf(state, side)?.options ?? plainSearch,
          });
          const built = flats.built(key, flat.walk);
          if (
            built !== undefined &&
            (built.rows !== pane.rows || built.shown !== flat.shown)
          ) {
            updates.push({
              type: 'flatRows',
              tab,
              side,
              walk: flat.walk,
              rows: built.rows,
              shown: built.shown,
              complete: built.complete,
            });
          }
          continue;
        }
        const search = pane.search;
        if (search !== undefined) {
          const key = searchListKey(tab, side);
          flats.ensure(key, search.walk, pane.parent, {
            sort: pane.sort,
            showHidden: true,
            fileColors: view.fileColors,
            query: filterOf(state, side)?.query ?? '',
            options: filterOf(state, side)?.options ?? plainSearch,
          });
          const built = flats.built(key, search.walk);
          if (
            built !== undefined &&
            (built.rows !== pane.rows || built.shown !== search.shown)
          ) {
            updates.push({
              type: 'searchRows',
              tab,
              side,
              walk: search.walk,
              rows: built.rows,
              shown: built.shown,
              complete: built.complete,
            });
          }
        }
      }
      if (updates.length > 0) {
        announced(() => {
          for (const update of updates) {
            set((now) => ({
              view: reduceView(now.view, update),
            }));
          }
        });
      }
    } finally {
      reconciling = false;
    }
  };
  return {
    heard: (message) => {
      const { tab, panes } = get().view;
      const pane = panes[message.side];
      if (
        tab === message.tab &&
        pane?.flat?.walk === message.walk &&
        pane.folder === message.folder
      ) {
        flats.files(
          filterKey(message.tab, message.side),
          message.walk,
          message.folders,
        );
      }
    },
    heardSearch: (message) => {
      const { tab, panes } = get().view;
      const pane = panes[message.side];
      if (
        tab === message.tab &&
        pane?.search?.walk === message.walk &&
        pane.folder === message.folder
      ) {
        flats.files(
          searchListKey(message.tab, message.side),
          message.walk,
          message.folders,
        );
      }
    },
    reconcile: reconcileFlats,
    actions: {
      flat: (side) =>
        onTab((tab) =>
          post({
            type: 'flat',
            tab,
            side,
            flat: get().view.panes[side]?.flat === undefined,
          }),
        ),
      stopReading: (side) =>
        onTab((tab) => post({ type: 'stopReading', tab, side })),
    },
  };
}
