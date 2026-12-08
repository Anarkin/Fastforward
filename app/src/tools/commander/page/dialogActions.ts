import { noSearch, plainSearch } from '../../../lib/shared/searchOptions';
import { folderKey, pruneDescendants } from '../shared/paths';
import { type CommanderToHost } from '../shared/protocol';
import { otherSide, type Side } from '../shared/sides';
import type { StoreApi } from 'zustand';
import type { CommanderActions, CommanderState } from './state';
import type { PaneView } from './paneView';
import { keysMatching } from './markPattern';
import { baseNameOf } from './naming';
import { shownRowsOf } from './shownRows';
import { archiveFor, volumeSizes } from './packing';
import { noAccessShown, withoutNoAccess } from './received';

export type DialogActions = Pick<
  CommanderActions,
  | 'askDelete'
  | 'confirmDelete'
  | 'cancelDelete'
  | 'askTransfer'
  | 'confirmTransfer'
  | 'cancelTransfer'
  | 'askNewFolder'
  | 'makeFolder'
  | 'cancelNewFolder'
  | 'askNewFile'
  | 'makeFile'
  | 'cancelNewFile'
  | 'askRename'
  | 'rename'
  | 'cancelRename'
  | 'askCopyAs'
  | 'copyAs'
  | 'cancelCopyAs'
  | 'askGoTo'
  | 'goTo'
  | 'cancelGoTo'
  | 'askMarkPattern'
  | 'markPattern'
  | 'cancelMarkPattern'
  | 'keepMarkSearch'
  | 'askPack'
  | 'pack'
  | 'cancelPack'
  | 'askSearch'
  | 'searchFiles'
  | 'cancelSearch'
  | 'keepSearchForm'
  | 'answerClash'
  | 'stopTransfer'
  | 'hideTransfer'
  | 'elevate'
  | 'closeNoAccess'
  | 'keepTyped'
  | 'keepPasswordTyped'
  | 'keepPackForm'
  | 'keepClashAll'
>;

export interface StoreParts {
  readonly set: StoreApi<CommanderState>['setState'];
  readonly get: () => CommanderState;
  readonly post: (message: CommanderToHost) => void;
  readonly onTab: (send: (tab: string) => void) => void;
  readonly onPane: (
    side: Side,
    send: (tab: string, folder: string) => void,
  ) => void;
  readonly onDisk: (
    side: Side,
    send: (tab: string, folder: string) => void,
  ) => void;
}

function prunedFor(
  pane: PaneView | undefined,
  names: readonly string[],
  platform: string | undefined,
): readonly string[] {
  if (pane?.search === undefined || names.length <= 1) {
    return names;
  }
  const folders = new Set<string>();
  for (const row of pane.rows) {
    if (row.entry?.folder === true && !row.entry.link) {
      folders.add(row.key);
    }
  }
  return pruneDescendants(
    names,
    (name) => folders.has(name),
    platform,
    pane.archive !== undefined,
  );
}

export function dialogActions({
  set,
  get,
  post,
  onPane,
  onDisk,
}: StoreParts): DialogActions {
  return {
    askDelete: (side, names, permanently) =>
      onPane(side, (tab, folder) => {
        const { view } = get();
        const pane = view.panes[side];
        const selected = prunedFor(pane, names, view.platform);
        const archive = pane?.archive;
        const binOff = !permanently && pane?.binOff === true;
        set({
          deleting: {
            tab,
            side,
            folder,
            names: selected,
            permanently: permanently || binOff || archive !== undefined,
            ...(binOff && { binOff }),
            ...(archive !== undefined && { archive }),
          },
        });
      }),
    confirmDelete: () => {
      const { deleting } = get();
      if (deleting !== undefined) {
        const { tab, side, folder, names, permanently } = deleting;
        set({ deleting: undefined });
        post({ type: 'delete', tab, side, folder, names, permanently });
      }
    },
    cancelDelete: () => set({ deleting: undefined }),
    askTransfer: (side, names, move) =>
      onPane(side, (tab, folder) => {
        const { view } = get();
        const other = view.panes[otherSide(side)];
        if (other === undefined) {
          return;
        }
        const selected = prunedFor(view.panes[side], names, view.platform);
        const target = other.folder;
        if (other.archive === undefined) {
          set({
            transferring: {
              tab,
              side,
              folder,
              names: selected,
              target,
              move,
            },
          });
          return;
        }
        const key = (name: string) => folderKey(name, view.platform);
        const there = new Set(other.entries.map((entry) => key(entry.name)));
        const existing = selected.filter((name) =>
          there.has(key(baseNameOf(name, view.platform))),
        );
        set({
          transferring: {
            tab,
            side,
            folder,
            names: selected,
            target,
            move,
            ...(existing.length > 0 && { existing }),
          },
        });
      }),
    confirmTransfer: (answer = 'replace') => {
      const { transferring } = get();
      if (transferring !== undefined) {
        set({ transferring: undefined });
        const { existing, ...asked } = transferring;
        post({
          type: 'transfer',
          ...asked,
          ...(existing !== undefined && { existing: answer }),
        });
      }
    },
    cancelTransfer: () => set({ transferring: undefined }),
    askNewFolder: (side) =>
      onPane(side, (tab, folder) =>
        set({ makingFolder: { tab, side, folder } }),
      ),
    makeFolder: (name) => {
      const { makingFolder } = get();
      if (makingFolder !== undefined) {
        set({ makingFolder: undefined });
        const { tab, side, folder } = makingFolder;
        post({ type: 'newFolder', tab, side, folder, name });
      }
    },
    cancelNewFolder: () => set({ makingFolder: undefined }),
    askNewFile: (side) =>
      onPane(side, (tab, folder) => set({ makingFile: { tab, side, folder } })),
    makeFile: (name) => {
      const { makingFile } = get();
      if (makingFile !== undefined) {
        set({ makingFile: undefined });
        const { tab, side, folder } = makingFile;
        post({ type: 'newFile', tab, side, folder, name });
      }
    },
    cancelNewFile: () => set({ makingFile: undefined }),
    askRename: (side, name) =>
      onPane(side, (tab, folder) =>
        set({ renaming: { tab, side, folder, name } }),
      ),
    rename: (to) => {
      const { renaming, view } = get();
      if (renaming === undefined) {
        return;
      }
      set({ renaming: undefined });
      if (to !== baseNameOf(renaming.name, view.platform)) {
        const { tab, side, folder, name } = renaming;
        post({ type: 'rename', tab, side, folder, name, to });
      }
    },
    cancelRename: () => set({ renaming: undefined }),
    askCopyAs: (side, name) =>
      onPane(side, (tab, folder) => {
        const other = get().view.panes[otherSide(side)];
        if (other !== undefined) {
          set({ copyingAs: { tab, side, folder, name, target: other.folder } });
        }
      }),
    copyAs: (to) => {
      const { copyingAs } = get();
      if (copyingAs !== undefined) {
        set({ copyingAs: undefined });
        const { tab, side, folder, name, target } = copyingAs;
        post({ type: 'copyAs', tab, side, folder, name, target, to });
      }
    },
    cancelCopyAs: () => set({ copyingAs: undefined }),
    askGoTo: (side) =>
      onPane(side, (tab, folder) => set({ goingTo: { tab, side, folder } })),
    goTo: (to) => {
      const { goingTo } = get();
      if (goingTo !== undefined) {
        set({ goingTo: undefined });
        const { tab, side, folder } = goingTo;
        post({ type: 'goTo', tab, side, folder, to });
      }
    },
    cancelGoTo: () => set({ goingTo: undefined }),
    askMarkPattern: (side, mark, suggested) =>
      onPane(side, (tab, folder) =>
        set({
          markingPattern: {
            tab,
            side,
            folder,
            mark,
            search: get().lastPattern ?? {
              query: suggested,
              options: plainSearch,
            },
            fresh: true,
          },
        }),
      ),
    markPattern: (search) => {
      const { markingPattern } = get();
      if (markingPattern === undefined) {
        return;
      }
      set({ markingPattern: undefined, lastPattern: search });
      const { rows } = shownRowsOf(get(), markingPattern.side);
      get().mark(
        markingPattern.side,
        keysMatching(rows, search),
        markingPattern.mark,
      );
    },
    cancelMarkPattern: () => set({ markingPattern: undefined }),
    keepMarkSearch: (search) =>
      set((state) => {
        if (state.markingPattern === undefined) {
          return state;
        }
        const { fresh: _fresh, ...markingPattern } = state.markingPattern;
        return { markingPattern: { ...markingPattern, search } };
      }),
    askPack: (side, names) =>
      onDisk(side, (tab, folder) => {
        const other = get().view.panes[otherSide(side)];
        const target =
          other !== undefined && other.archive === undefined
            ? other.folder
            : folder;
        const { packChoices: choices, view } = get();
        const pane = view.panes[side];
        const selected = prunedFor(pane, names, view.platform);
        const onlyIsFolder =
          selected.length === 1 &&
          pane?.rows.some(
            (row) => row.key === selected[0] && row.entry?.folder === true,
          ) === true;
        set({
          packing: {
            tab,
            side,
            folder,
            names: selected,
            target,
            fresh: true,
            form: {
              format: choices.format,
              archive: archiveFor(
                selected,
                folder,
                target,
                choices.format,
                view.platform,
                onlyIsFolder,
              ),
              level: choices.level,
              password: '',
              shown: false,
              encryptNames: false,
              zipCipher: choices.zipCipher,
              splitting: choices.volume !== undefined,
              testing: choices.test,
              volume: choices.volume ?? volumeSizes[0]?.size ?? '',
            },
          },
        });
      }),
    pack: ({
      archive,
      format,
      level,
      password,
      encryptNames,
      zipCipher,
      volume,
      volumeBytes,
      test,
      replace,
    }) => {
      const { packing, packChoices } = get();
      if (packing === undefined) {
        return;
      }
      set({
        packing: undefined,
        packChoices: {
          format,
          level,
          zipCipher: zipCipher ?? packChoices.zipCipher,
          volume,
          test,
        },
      });
      const { tab, side, folder, names } = packing;
      post({
        type: 'pack',
        tab,
        side,
        folder,
        names,
        archive,
        format,
        level,
        ...(password !== undefined && { password }),
        ...(encryptNames !== undefined && { encryptNames }),
        ...(zipCipher !== undefined && { zipCipher }),
        ...(volumeBytes !== undefined && { volumeBytes }),
        test,
        ...(replace === true && { replace }),
      });
    },
    cancelPack: () => set({ packing: undefined }),
    askSearch: (side) =>
      onPane(side, (tab, folder) => {
        const { view, lastSearch } = get();
        const pane = view.panes[side];
        const archive = pane?.archive;
        set({
          searching: {
            tab,
            side,
            folder,
            ...(archive !== undefined && { archive }),
            fresh: true,
            form: {
              folder,
              names: lastSearch?.names ?? noSearch,
              findContents:
                archive === undefined && lastSearch?.findContents === true,
              contents: lastSearch?.contents ?? noSearch,
              kind: lastSearch?.kind ?? 'all',
              subfolders: lastSearch?.subfolders ?? true,
              includeHidden: lastSearch?.includeHidden ?? view.showHidden,
              includeOnline: lastSearch?.includeOnline ?? false,
            },
          },
        });
      }),
    searchFiles: (targetFolder, search) => {
      const { searching } = get();
      if (searching === undefined) {
        return;
      }
      const { tab, side, form } = searching;
      const { folder: _wasFolder, ...kept } = form;
      set({ searching: undefined, lastSearch: kept });
      post({ type: 'search', tab, side, folder: targetFolder, search });
    },
    cancelSearch: () => set({ searching: undefined }),
    keepSearchForm: (change) =>
      set((state) => {
        if (state.searching === undefined) {
          return state;
        }
        const { fresh: _fresh, ...searching } = state.searching;
        return {
          searching: { ...searching, form: { ...searching.form, ...change } },
        };
      }),
    answerClash: (answer, all) => {
      const { transfer } = get();
      if (transfer?.clash !== undefined) {
        post({
          type: 'answerClash',
          transfer: transfer.id,
          asked: transfer.clash.asked,
          answer,
          all,
        });
      }
    },
    stopTransfer: () => {
      const { transfer } = get();
      if (transfer !== undefined) {
        post({ type: 'stopTransfer', transfer: transfer.id });
      }
    },
    hideTransfer: () => {
      const { transfer } = get();
      if (transfer !== undefined) {
        post({ type: 'hideTransfer', transfer: transfer.id });
      }
    },
    elevate: () => {
      const noAccess = noAccessShown(get());
      set((state) => ({
        noAccess: withoutNoAccess(state.noAccess, state.view.tab),
      }));
      if (noAccess !== undefined) {
        post({ type: 'elevate', tab: noAccess.tab, side: noAccess.side });
      }
    },
    keepTyped: (dialog, typed) =>
      set((state) => {
        switch (dialog) {
          case 'makingFolder':
            return state.makingFolder === undefined
              ? state
              : { makingFolder: { ...state.makingFolder, typed } };
          case 'makingFile':
            return state.makingFile === undefined
              ? state
              : { makingFile: { ...state.makingFile, typed } };
          case 'renaming':
            return state.renaming === undefined
              ? state
              : { renaming: { ...state.renaming, typed } };
          case 'copyingAs':
            return state.copyingAs === undefined
              ? state
              : { copyingAs: { ...state.copyingAs, typed } };
          case 'goingTo':
            return state.goingTo === undefined
              ? state
              : { goingTo: { ...state.goingTo, typed } };
          default:
            return dialog satisfies never;
        }
      }),
    keepPasswordTyped: (typed) =>
      set((state) =>
        state.askingPassword === undefined
          ? state
          : { askingPassword: { ...state.askingPassword, typed } },
      ),
    keepPackForm: (change) =>
      set((state) => {
        const form = state.packing?.form;
        if (state.packing === undefined || form === undefined) {
          return state;
        }
        const { fresh: _fresh, ...packing } = state.packing;
        return { packing: { ...packing, form: { ...form, ...change } } };
      }),
    keepClashAll: (all) =>
      set((state) => {
        const clash = state.transfer?.clash;
        return state.transfer === undefined || clash === undefined
          ? state
          : {
              clashAll: {
                transfer: state.transfer.id,
                asked: clash.asked,
                all,
              },
            };
      }),
    closeNoAccess: () =>
      set((state) => ({
        noAccess: withoutNoAccess(state.noAccess, state.view.tab),
      })),
  };
}
