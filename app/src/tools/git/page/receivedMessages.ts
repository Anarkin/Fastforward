import type { CloneView } from '../shared/clone';
import type { GitToWebview } from '../shared/protocol';
import type { CloneTarget } from './cloneForm';
import { widthsToLoad } from './columns';
import { emptyCommitDraft, withCommitInfo } from './commitDraft';
import { matchesRefResult } from './refSlice';
import { reduceTabView, type TabAction, type TabView } from './shownTab';
import { updateWorktreeState, type Cloning, type GitState } from './state';

export function withTab(state: GitState, action: TabAction): GitState {
  const tab = reduceTabView(state.tab, action);
  return tab === state.tab ? state : { ...state, tab };
}

function isTarget(
  target: CloneTarget | undefined,
  { folder, name }: CloneTarget,
): boolean {
  return target?.folder === folder && target.name === name;
}

function withFoundCommits(state: GitState, left: TabView): GitState {
  const { root, commitSearch, hashLookup } = left;
  if (state.tab === left) {
    return state;
  }
  const found =
    commitSearch === undefined && hashLookup === undefined
      ? undefined
      : {
          commitSearch,
          hashLookup,
          searchGeneration: left.searchGeneration ?? left.history?.generation,
          searchSolo: left.searchSolo ?? state.solo,
        };
  const worktreeStates = updateWorktreeState(
    state.worktreeStates,
    root,
    (existing) => {
      if (found === undefined) {
        if (existing.foundCommits === undefined) {
          return existing;
        }
        const { foundCommits: _was, ...rest } = existing;
        return rest;
      }
      return { ...existing, foundCommits: found };
    },
  );
  const back =
    state.tab.root === undefined
      ? undefined
      : worktreeStates.get(state.tab.root)?.foundCommits;
  return {
    ...state,
    worktreeStates,
    ...(back !== undefined && { tab: { ...state.tab, ...back } }),
  };
}

export function checking(clone: Cloning, target: CloneTarget): Cloning {
  return isTarget(clone.target, target) ? clone : { ...clone, target };
}

function cloned(clone: Cloning, view: CloneView | undefined): Cloning {
  return view?.kind === 'form'
    ? { ...clone, view, form: clone.form + 1, folder: undefined }
    : { ...clone, view };
}

export function withSolo(state: GitState, solo: boolean): GitState {
  const clearSearch =
    (state.tab.commitSearch !== undefined ||
      state.tab.hashLookup !== undefined) &&
    solo !== (state.tab.searchSolo ?? state.solo);
  if (solo === state.solo && !clearSearch) {
    return state;
  }
  return {
    ...state,
    solo,
    tab: clearSearch
      ? {
          ...state.tab,
          commitSearch: undefined,
          hashLookup: undefined,
          searchGeneration: undefined,
          searchSolo: undefined,
        }
      : state.tab,
  };
}

export function received(state: GitState, message: GitToWebview): GitState {
  switch (message.type) {
    case 'worktrees': {
      const next = withFoundCommits(withTab(state, message), state.tab);
      return {
        ...next,
        worktrees: message.worktrees,
        ...(next.tab.root !== state.tab.root && {
          commitOpen: false,
          discardAsked: undefined,
          remoteAsked: undefined,
          refAsk: undefined,
          refModal: undefined,
          refBusy: false,
          refError: undefined,
          worktreeFolder: undefined,
          worktreeTarget: undefined,
        }),
      };
    }
    case 'bookmarks':
      return { ...state, bookmarks: message.bookmarks };
    case 'layout':
      return {
        ...state,
        columnWidths: widthsToLoad(
          message.columnWidths,
          message.defaultColumnWidths,
        ),
        defaultColumnWidths: message.defaultColumnWidths,
        collapseMerges: message.collapseMerges,
        showEntireFile: message.showEntireFile,
        ignoreWhitespace: message.ignoreWhitespace,
        diffLayout: message.diffLayout,
        showAllFiles: message.showAllFiles,
        autoFetch: message.autoFetch,
        autoFetchMinutes: message.autoFetchMinutes,
      };
    case 'solo':
      return withSolo(state, message.solo);
    case 'recent':
      return { ...state, recent: message.recent };
    case 'confirmInit':
      return { ...state, initAsked: message };
    case 'clone':
      return { ...state, clone: cloned(state.clone, message.view) };
    case 'cloneFolder':
      return {
        ...state,
        clone: { ...state.clone, folder: { folder: message.folder } },
      };
    case 'cloneTarget':
      return isTarget(state.clone.target, message)
        ? { ...state, clone: { ...state.clone, target: message } }
        : state;
    case 'lastFetch':
      return { ...state, lastFetch: message };
    case 'commitInfo': {
      const next = withTab(state, message);
      const root = next.tab.root;
      if (root === undefined) {
        return next;
      }
      const existing = next.worktreeStates.get(root)?.commitDraft;
      const updated = withCommitInfo(
        existing ?? emptyCommitDraft,
        message.info,
      );
      if (
        existing === updated ||
        (existing === undefined && updated === emptyCommitDraft)
      ) {
        return next;
      }
      return {
        ...next,
        worktreeStates: updateWorktreeState(
          next.worktreeStates,
          root,
          (entry) => ({ ...entry, commitDraft: updated }),
        ),
      };
    }
    case 'commitResult': {
      const sameRoot = message.root === state.tab.root;
      const next = sameRoot ? withTab(state, message) : state;
      if (!message.ok) {
        return sameRoot ? { ...next, commitOpen: true } : next;
      }
      return {
        ...next,
        ...(sameRoot ? { commitOpen: false } : {}),
        worktreeStates: updateWorktreeState(
          next.worktreeStates,
          message.root,
          (entry) => {
            if (entry.commitDraft === undefined) {
              return entry;
            }
            const { commitDraft: _was, ...rest } = entry;
            return rest;
          },
        ),
      };
    }
    case 'refResult':
      if (!matchesRefResult(state, message)) {
        return state;
      }
      return message.ok
        ? {
            ...state,
            refModal: undefined,
            refBusy: false,
            refError: undefined,
            worktreeFolder: undefined,
            worktreeTarget: undefined,
          }
        : { ...state, refBusy: false, refError: message.error };
    case 'worktreeFolder':
      return { ...state, worktreeFolder: { folder: message.folder } };
    case 'worktreeTarget':
      return isTarget(state.worktreeTarget, message)
        ? { ...state, worktreeTarget: message }
        : state;
    case 'confirmForceRemoveWorktree':
      return message.root === state.tab.root
        ? {
            ...state,
            refAsk: {
              kind: 'forceRemoveWorktree',
              targetRoot: message.targetRoot,
              name: message.name,
            },
          }
        : state;
    case 'confirmForceDeleteBranch':
      return message.root === state.tab.root
        ? {
            ...state,
            refAsk: { kind: 'forceDeleteBranch', name: message.name },
          }
        : state;
    case 'confirmDirtyCheckout':
      return message.root === state.tab.root
        ? {
            ...state,
            refAsk: { kind: 'dirtyCheckout', target: message.target },
          }
        : state;
    case 'hashLookup':
    case 'commitSearch': {
      const next = withTab(state, message);
      return {
        ...next,
        tab: {
          ...next.tab,
          searchGeneration:
            next.tab.history?.generation ?? next.tab.searchGeneration,
          searchSolo: state.solo,
        },
      };
    }
    case 'error': {
      const next = withTab(state, message);
      return next.refBusy ? { ...next, refBusy: false } : next;
    }
    default:
      return withTab(state, message);
  }
}
