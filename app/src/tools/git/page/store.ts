import { createContext, useContext } from 'react';
import { plainSearch } from '../../../lib/shared/searchOptions';
import { createStore, useStore, type StoreApi } from 'zustand';
import { strings } from '../../../lib/shared/strings';
import { compareWith } from '../../../lib/shared/comparisons';
import {
  maxCommitSearchQuery,
  maxStagedPaths,
  type GitToHost,
  type GitToWebview,
  type TabMessage,
} from '../shared/protocol';
import { normalizeSelection } from '../shared/selectedPaths';
import { toggleBookmark } from './bookmarks';
import { areaKey } from './changesRows';
import { resetWidth } from './columns';
import { parsePatch } from '../../../components/diff/page/diff';
import { foldersOf } from './fileTree';
import { settling } from './outbox';
import { startAfter } from './startAfter';
import { textsToLoad } from '../../../components/diff/page/textsToLoad';
import {
  noFolders,
  openFolders,
  replaceFolders,
  seeView,
  toggleFolder,
  type ViewFolders,
} from './viewFolders';
import {
  gitDefaults,
  updateWorktreeState,
  type GitActions,
  type GitSource,
  type GitState,
} from './state';
import {
  canSubmitCommit,
  commitTargetSummary,
  emptyCommitDraft,
  withCommitAmend,
  withCommitMessage,
  withCommitNoVerify,
} from './commitDraft';
import { commitDraftOf, commitsShownOf, folderViewOf } from './selectors';
import { diffSlice } from '../../../components/diff/page/slice';
import { withRecent } from '../../../lib/page/recentPlaces';
import { collected } from './collections';
import { contextMenuItemsOf } from './commitMenus';
import { discardAskMessage } from './discardAsk';
import { pushFields, remoteAskMessage } from './remoteAsk';
import { refSlice } from './refSlice';
import { checking, received, withSolo, withTab } from './receivedMessages';
import {
  changedScopes,
  handedWorktrees,
  restoredWorktree,
  tabViewOf,
  targetOf,
} from './worktreeViews';
import { TabWorktrees } from './tabWorktrees';
import { ViewKeeper } from '../../../lib/page/viewKeeper';
import { noViews, type ToolViews } from '../../../shell/page/toolViews';
import { changesShown } from './shownTab';
import { fileVersions } from './fileVersions';
import { wholePath } from '../../../lib/page/pathLooks';

function foldersIn(state: GitState, root: string): ViewFolders {
  return state.worktreeStates.get(root)?.folders ?? noFolders;
}

function withFolders(
  state: GitState,
  root: string,
  folders: ViewFolders,
): GitState {
  return folders === foldersIn(state, root)
    ? state
    : {
        ...state,
        worktreeStates: updateWorktreeState(
          state.worktreeStates,
          root,
          (existing) => ({ ...existing, folders }),
        ),
      };
}

function withSeenView(state: GitState): GitState {
  const { root, hash } = state.tab;
  return root === undefined || hash === undefined
    ? state
    : withFolders(
        state,
        root,
        seeView(foldersIn(state, root), folderViewOf(state.tab)),
      );
}

function withSelectedFolders(state: GitState, before: GitState): GitState {
  const { path, area, root } = state.tab;
  const view = folderViewOf(state.tab);
  if (
    root === undefined ||
    !state.showAllFiles ||
    path === undefined ||
    (before.showAllFiles &&
      before.tab.path === path &&
      before.tab.area === area &&
      folderViewOf(before.tab) === view)
  ) {
    return state;
  }
  return withFolders(
    state,
    root,
    openFolders(
      foldersIn(state, root),
      view,
      foldersOf(path).map((folder) => areaKey(area, folder)),
    ),
  );
}

const hashLookupDelay = 150;

const commitSearchDelay = 250;

const cloneCheckDelay = 150;

export function createGitStore(
  postToHost: (message: GitToHost) => void,
  initial: Partial<GitSource> = {},
  views: ToolViews = noViews,
): StoreApi<GitState> {
  const outbox = settling(postToHost);
  const post = outbox.send;
  let selections = 0;
  let made: StoreApi<GitState> | undefined;
  const worktreesOfTabs = new TabWorktrees();
  const tabOfScope = (scope: string | undefined) => {
    const target = scope === undefined ? undefined : targetOf(scope);
    return target === undefined
      ? undefined
      : worktreesOfTabs.tabOf(target.root);
  };
  const shownTab = () => {
    const state = made?.getState();
    const root = state?.tab.root;
    return root === undefined ? undefined : worktreesOfTabs.tabOf(root);
  };
  const keeper = new ViewKeeper(
    views,
    (tab) =>
      made === undefined || !worktreesOfTabs.knows(tab)
        ? undefined
        : tabViewOf(made.getState(), worktreesOfTabs.of(tab)),
    shownTab,
  );
  const owe = (scope: string | undefined) => keeper.changed(tabOfScope(scope));
  const store = createStore<GitState>()((set, get) => {
    const apply = (next: (state: GitState) => GitState) =>
      set((state) => {
        const changed = next(state);
        return changed === state
          ? state
          : collected(withSelectedFolders(withSeenView(changed), state), state);
      });
    const postTab = (message: TabMessage) => {
      const { root } = get().tab;
      if (root !== undefined) {
        post({ ...message, root });
      }
    };
    const passTab = (message: TabMessage) => {
      const { root } = get().tab;
      if (root !== undefined) {
        outbox.pass({ ...message, root });
      }
    };
    const withHash = (send: (hash: string, diff: number) => void) => {
      const { hash, diffs } = get().tab;
      if (hash !== undefined) {
        send(hash, diffs);
      }
    };
    let step = 1;
    const readAhead = (message: GitToWebview) => {
      const { hash, history, prefetched } = get().tab;
      if (
        message.type === 'diff' &&
        message.path === undefined &&
        message.paths === undefined &&
        message.hash === hash
      ) {
        const position = history?.positionOf(hash);
        const next =
          position === undefined ? undefined : history?.at(position + step);
        if (next !== undefined && prefetched?.hash !== next.hash) {
          passTab({ type: 'prefetchDiff', hash: next.hash });
        }
      } else if (
        message.type === 'prefetchedDiff' &&
        prefetched?.hash === message.hash
      ) {
        const texts = textsToLoad(parsePatch(message.patch), 0, new Set());
        if (texts.length > 0) {
          passTab({ type: 'prefetchTexts', hash: message.hash, texts });
        }
      }
    };
    const selectCommit = (
      next: string | undefined,
      replace = false,
      repeat = false,
    ) => {
      const { hash, root, history } = get().tab;
      const target = next === hash ? undefined : next;
      const from = hash === undefined ? undefined : history?.positionOf(hash);
      const to = next === undefined ? undefined : history?.positionOf(next);
      if (from !== undefined && to !== undefined && to !== from) {
        step = Math.sign(to - from);
      }
      const selection = ++selections;
      apply((state) =>
        withTab(state, { type: 'showCommit', hash: target, selection }),
      );
      if (root !== undefined) {
        outbox.settle(
          { type: 'selectCommit', hash: target, replace, selection, root },
          repeat,
        );
      }
    };
    const restore = (tab: string) => {
      const view = keeper.handed(tab);
      if (view === undefined) {
        return;
      }
      for (const [root, worktree] of handedWorktrees(view)) {
        set(restoredWorktree(get(), root, worktree));
        worktreesOfTabs.shown(tab, root);
      }
    };
    const shown = (message: GitToWebview) => {
      if (
        message.type === 'worktrees' &&
        message.tab !== undefined &&
        message.worktree !== undefined
      ) {
        restore(message.tab);
        worktreesOfTabs.shown(message.tab, message.worktree);
      }
    };
    return {
      ...collected({ ...gitDefaults, ...initial }),
      ...diffSlice(set, get, post),
      ...refSlice(set, get, postTab),
      receive: (message) => {
        shown(message);
        apply((state) => received(state, message));
        readAhead(message);
      },
      flushKept: () => keeper.flush(),
      releaseTab: (tab) => {
        if (!worktreesOfTabs.knows(tab)) {
          return undefined;
        }
        const view = keeper.release(tab);
        const roots = worktreesOfTabs.of(tab);
        worktreesOfTabs.forget(tab);
        for (const root of roots) {
          set(restoredWorktree(get(), root, {}));
        }
        return view;
      },
      dispatch: (action) => apply((state) => withTab(state, action)),
      changeBookmarks: (bookmarks) => {
        apply((state) => ({ ...state, bookmarks }));
        postTab({ type: 'setBookmarks', bookmarks });
      },
      selectCommit,
      compareCommit: (added) => {
        const { hash } = get().tab;
        const next = compareWith(hash, added);
        if (next !== hash) {
          selectCommit(next);
        }
      },
      selectFile: (path, area) =>
        withHash((hash) => {
          const picked = { path, ...(area !== undefined && { area }) };
          apply((state) => withTab(state, { type: 'showFile', ...picked }));
          postTab({ type: 'selectFile', hash, ...picked });
        }),
      selectFiles: (list, area) =>
        withHash((hash) => {
          const bounded =
            list.length > maxStagedPaths ? list.slice(0, maxStagedPaths) : list;
          const { path, paths } = normalizeSelection(undefined, bounded);
          const picked = {
            path,
            ...(paths !== undefined && { paths }),
            ...(area !== undefined && { area }),
          };
          apply((state) => withTab(state, { type: 'showFile', ...picked }));
          postTab({ type: 'selectFile', hash, ...picked });
        }),
      navigate: (direction, steps) =>
        postTab({ type: 'navigate', direction, steps }),
      jump: (hash) => {
        if (hash) {
          postTab({ type: 'jump', hash });
        }
      },
      revealSelection: () => postTab({ type: 'revealSelection' }),
      showUpstream: () => postTab({ type: 'showUpstream' }),
      showParent: () => postTab({ type: 'showParent' }),
      lookupHash: (query) =>
        startAfter(hashLookupDelay, () => {
          postTab({ type: 'lookupHash', query });
          return () => undefined;
        }),
      searchCommits: (query, options, limit) =>
        query.length > maxCommitSearchQuery
          ? () => undefined
          : startAfter(commitSearchDelay, () => {
              const { root } = get().tab;
              if (root === undefined) {
                return () => undefined;
              }
              post({
                type: 'searchCommits',
                query,
                options,
                root,
                ...(limit !== undefined && { limit }),
              });
              return () => post({ type: 'stopCommitSearch', root });
            }),
      fetch: () => postTab({ type: 'fetch' }),
      refresh: () => postTab({ type: 'refresh' }),
      toggleMerge: (hash) => postTab({ type: 'toggleMerge', hash }),
      scrolled: (root, hash, offset, report) => {
        if (root !== undefined) {
          outbox.pass({ type: 'scrolled', hash, offset, report, root });
        }
      },
      loadCommits: (start, count, generation) =>
        passTab({ type: 'loadCommits', generation, start, count }),
      loadFileDiff: (path) =>
        withHash((hash, diff) =>
          postTab({ type: 'loadFileDiff', hash, path, diff }),
        ),
      loadTexts: (requests) =>
        withHash((hash, diff) =>
          postTab({ type: 'loadTexts', hash, diff, texts: requests }),
        ),
      viewFile: (source) => {
        if (source.rev !== undefined) {
          postTab({ type: 'viewFile', ...source });
          return;
        }
        const { tab } = get();
        const at =
          tab.root === undefined || tab.hash === undefined
            ? undefined
            : fileVersions(
                tab.root,
                tab.hash,
                tab.area,
                changesShown(tab),
              )(wholePath(tab.root, source.path));
        postTab({ type: 'viewFile', ...(at ?? source) });
      },
      requestTree: (hash) => {
        apply((state) => withTab(state, { type: 'requestTree', hash }));
        const { root } = get().tab;
        if (root !== undefined) {
          outbox.follow({ type: 'loadTree', hash, root });
        }
      },
      openRepository: (root) => post({ type: 'openRepository', root }),
      browseRepositories: () => post({ type: 'browseRepositories' }),
      openClone: () => post({ type: 'openClone' }),
      initRepository: () => post({ type: 'initRepository' }),
      checkCloneTarget: (folder, name) => {
        set((state) => ({ clone: checking(state.clone, { folder, name }) }));
        return startAfter(cloneCheckDelay, () => {
          post({ type: 'checkCloneTarget', folder, name });
          return () => undefined;
        });
      },
      chooseCloneFolder: (folder) =>
        post({ type: 'chooseCloneFolder', folder }),
      startClone: (ask) => post({ type: 'clone', ...ask }),
      stopClone: () => post({ type: 'stopClone' }),
      selectWorktree: (root) => post({ type: 'selectWorktree', root }),
      preloadWorktree: (root) => post({ type: 'preloadWorktree', root }),
      activateColumn: (column) =>
        set((state) => ({
          worktreeStates: updateWorktreeState(
            state.worktreeStates,
            state.tab.root,
            (existing) =>
              existing.activeColumn === column
                ? existing
                : { ...existing, activeColumn: column },
          ),
        })),
      filterFiles: (filter, options) =>
        set((state) => ({
          worktreeStates: updateWorktreeState(
            state.worktreeStates,
            state.tab.root,
            (existing) => {
              if (filter === undefined) {
                if (existing.fileFilter === undefined) {
                  return existing;
                }
                const { fileFilter: _was, ...rest } = existing;
                return rest;
              }
              return {
                ...existing,
                fileFilter: {
                  query: filter,
                  options:
                    options ?? existing.fileFilter?.options ?? plainSearch,
                },
              };
            },
          ),
        })),
      filterCommits: (filter, options) =>
        set((state) => ({
          worktreeStates: updateWorktreeState(
            state.worktreeStates,
            state.tab.root,
            (existing) => {
              if (filter === undefined) {
                if (existing.commitFilter === undefined) {
                  return existing;
                }
                const { commitFilter: _was, ...rest } = existing;
                return rest;
              }
              return {
                ...existing,
                commitFilter: {
                  query: filter,
                  options:
                    options ?? existing.commitFilter?.options ?? plainSearch,
                },
              };
            },
          ),
        })),
      toggleFolder: (kind, folder) =>
        set((state) => {
          const { root } = state.tab;
          return root === undefined
            ? state
            : withFolders(
                state,
                root,
                toggleFolder(
                  foldersIn(state, root),
                  folderViewOf(state.tab),
                  kind,
                  folder,
                ),
              );
        }),
      replaceFolders: (folders) =>
        set((state) => {
          const { root } = state.tab;
          return root === undefined
            ? state
            : withFolders(
                state,
                root,
                replaceFolders(folderViewOf(state.tab), folders),
              );
        }),
      foldFilesWhileFiltering: (folds) =>
        set((state) => ({
          worktreeStates: updateWorktreeState(
            state.worktreeStates,
            state.tab.root,
            (existing) => ({ ...existing, fileFolds: folds }),
          ),
        })),
      moveFilesCursor: (cursor) =>
        set((state) => ({
          worktreeStates: updateWorktreeState(
            state.worktreeStates,
            state.tab.root,
            (existing) => {
              if (cursor === undefined) {
                if (existing.fileCursor === undefined) {
                  return existing;
                }
                const { fileCursor: _was, ...rest } = existing;
                return rest;
              }
              return { ...existing, fileCursor: cursor };
            },
          ),
        })),
      pinMessage: (pin) =>
        set((state) => ({
          worktreeStates: updateWorktreeState(
            state.worktreeStates,
            state.tab.root,
            (existing) => {
              if (pin === undefined) {
                if (existing.pinnedMessage === undefined) {
                  return existing;
                }
                const { pinnedMessage: _was, ...rest } = existing;
                return rest;
              }
              return { ...existing, pinnedMessage: pin };
            },
          ),
        })),
      filesScrollOf: (view) => get().filesScrolls.get(view),
      keepFilesScroll: (view, offset) =>
        set((state) => ({
          filesScrolls: withRecent(state.filesScrolls, view, offset),
        })),
      pull: (mode) =>
        postTab({ type: 'pull', ...(mode !== undefined && { mode }) }),
      push: (ask) => postTab({ type: 'push', ...pushFields(ask) }),
      pullBranch: (name, mode) =>
        postTab({
          type: 'pullBranch',
          name,
          ...(mode !== undefined && { mode }),
        }),
      pushBranch: (name, ask) =>
        postTab({ type: 'pushBranch', name, ...pushFields(ask) }),
      pushTag: (name) => postTab({ type: 'pushTag', name }),
      finishOperation: (kind, operationStep) =>
        postTab({ type: 'finishOperation', kind, step: operationStep }),
      changeShowAllFiles: (show) => {
        apply((state) => ({ ...state, showAllFiles: show }));
        post({ type: 'setShowAllFiles', show });
      },
      changeCollapseMerges: (collapse) => {
        set({ collapseMerges: collapse });
        post({ type: 'setCollapseMerges', collapse });
      },
      changeAutoFetch: (on) => {
        set({ autoFetch: on });
        post({ type: 'setAutoFetch', on });
      },
      changeSolo: (solo) => {
        set((state) => withSolo(state, solo));
        postTab({ type: 'setSolo', solo });
      },
      resizeColumns: (widths) => {
        set({ columnWidths: widths });
        post({ type: 'setColumnWidths', widths });
      },
      resetColumn: (index) => {
        const { columnWidths, defaultColumnWidths } = get();
        const widths = resetWidth(columnWidths, index, defaultColumnWidths);
        set({ columnWidths: widths });
        post({ type: 'setColumnWidths', widths });
      },
      forgetRecent: (root) => {
        set((state) => ({
          recent: state.recent.filter((other) => other.root !== root),
        }));
        post({ type: 'forgetRecent', root });
      },
      answerInit: (confirmed) => {
        const { initAsked } = get();
        set({ initAsked: undefined });
        if (confirmed && initAsked !== undefined) {
          post({ type: 'initInside', folder: initAsked.folder });
        }
      },
      askDiscard: (ask) => set({ discardAsked: ask }),
      answerDiscard: (confirmed) => {
        const { discardAsked } = get();
        set({ discardAsked: undefined });
        if (confirmed && discardAsked !== undefined) {
          postTab(discardAskMessage(discardAsked));
        }
      },
      askRemote: (ask) => set({ remoteAsked: ask }),
      answerRemote: (confirmed) => {
        const { remoteAsked } = get();
        set({ remoteAsked: undefined });
        if (confirmed && remoteAsked !== undefined) {
          postTab(remoteAskMessage(remoteAsked));
        }
      },
      closeClone: () => {
        set((state) => ({ clone: { ...state.clone, view: undefined } }));
        post({ type: 'closeClone' });
      },
      toggleCommits: () =>
        set((state) => ({
          worktreeStates: updateWorktreeState(
            state.worktreeStates,
            state.tab.root,
            (existing) => {
              if (commitsShownOf(state)) {
                return { ...existing, commitsHidden: true as const };
              }
              if (existing.commitsHidden === undefined) {
                return existing;
              }
              const { commitsHidden: _was, ...rest } = existing;
              return rest;
            },
          ),
        })),
      checkout: (target) => postTab({ type: 'checkout', target }),
      stage: (paths) =>
        postTab({
          type: 'stage',
          ...(paths === undefined ? {} : { paths }),
        }),
      unstage: (paths) =>
        postTab({
          type: 'unstage',
          ...(paths === undefined ? {} : { paths }),
        }),
      resolveConflict: (path, side) =>
        postTab({ type: 'resolveConflict', path, side }),
      stageLines: ({ path, area, removed, added, oldBlob, newBlob }) =>
        postTab({
          type: 'stageLines',
          path,
          area,
          removed,
          added,
          ...(oldBlob === undefined ? {} : { oldBlob }),
          ...(newBlob === undefined ? {} : { newBlob }),
        }),
      openCommit: () => {
        if (get().tab.root === undefined) {
          return;
        }
        set((state) => ({
          commitOpen: true,
          tab: {
            ...state.tab,
            commitInfo: undefined,
            commitError: undefined,
          },
        }));
        postTab({ type: 'loadCommitInfo' });
      },
      closeCommit: () =>
        set((state) => ({
          commitOpen: false,
          tab:
            state.tab.commitError === undefined
              ? state.tab
              : { ...state.tab, commitError: undefined },
        })),
      setCommitMessage: (message) =>
        set((state) => ({
          tab:
            state.tab.commitError === undefined
              ? state.tab
              : { ...state.tab, commitError: undefined },
          worktreeStates: updateWorktreeState(
            state.worktreeStates,
            state.tab.root,
            (existing) => ({
              ...existing,
              commitDraft: withCommitMessage(
                existing.commitDraft ?? emptyCommitDraft,
                message,
              ),
            }),
          ),
        })),
      setCommitAmend: (amend) =>
        set((state) => ({
          tab:
            state.tab.commitError === undefined
              ? state.tab
              : { ...state.tab, commitError: undefined },
          worktreeStates: updateWorktreeState(
            state.worktreeStates,
            state.tab.root,
            (existing) => ({
              ...existing,
              commitDraft: withCommitAmend(
                existing.commitDraft ?? emptyCommitDraft,
                amend,
                state.tab.commitInfo ?? {},
              ),
            }),
          ),
        })),
      setCommitNoVerify: (noVerify) =>
        set((state) => ({
          tab:
            state.tab.commitError === undefined
              ? state.tab
              : { ...state.tab, commitError: undefined },
          worktreeStates: updateWorktreeState(
            state.worktreeStates,
            state.tab.root,
            (existing) => ({
              ...existing,
              commitDraft: withCommitNoVerify(
                existing.commitDraft ?? emptyCommitDraft,
                noVerify,
              ),
            }),
          ),
        })),
      submitCommit: () => {
        const state = get();
        if (state.tab.root === undefined) {
          return;
        }
        const draft = commitDraftOf(state);
        const summary = commitTargetSummary(state.tab.commitInfo, {
          headCommit: state.tab.repository?.headCommit,
          stagedCount: state.tab.staged?.length ?? 0,
        });
        if (
          !canSubmitCommit(
            draft,
            state.tab.commitInfo,
            summary,
            state.tab.committing,
          )
        ) {
          return;
        }
        set((current) => ({
          tab: {
            ...current.tab,
            committing: true,
            commitError: undefined,
          },
        }));
        postTab({
          type: 'commit',
          message: draft.text,
          amend: draft.amend,
          ...(draft.amend &&
            draft.amends !== undefined && { amends: draft.amends }),
          noVerify: draft.noVerify,
        });
      },
      toggleBookmark: (bookmark) =>
        get().changeBookmarks(toggleBookmark(get().bookmarks, bookmark)),
      menuItems: (target) => contextMenuItemsOf(get(), target),
      keptFocusOf: (scope) => get().focuses.get(scope),
      keepFocus: (scope, focus) =>
        set((state) => ({ focuses: withRecent(state.focuses, scope, focus) })),
    };
  });
  made = store;
  store.subscribe((next, prev) => {
    for (const scope of changedScopes(next, prev)) {
      owe(scope);
    }
    if (prev.tab.root !== next.tab.root && prev.tab.root !== undefined) {
      keeper.left(worktreesOfTabs.tabOf(prev.tab.root));
    }
  });
  return store;
}

export const GitStore = createContext<StoreApi<GitState> | undefined>(
  undefined,
);

export function useGitStore(): StoreApi<GitState> {
  const store = useContext(GitStore);
  if (store === undefined) {
    throw new Error(strings.errors.storeOutsideProvider('git'));
  }
  return store;
}

export function useGit<T>(select: (state: GitState) => T): T {
  return useStore(useGitStore(), select);
}

export function useGitActions(): GitActions {
  return useGitStore().getState();
}
