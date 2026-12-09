import type { KeptTyped } from '../../../lib/page/viewFocus';
import type { Sentence } from '../../../lib/shared/sentences';
import type {
  GitToWebview,
  GitToWebviewOf,
  StashMode,
  TabMessage,
  WorktreeAddMode,
} from '../shared/protocol';
import type { ChosenFolder, CloneTarget } from './cloneForm';
import {
  refAskMessage,
  refConfirmContent,
  type AddWorktreeSource,
  type RefAsk,
  type RefModal,
} from './refAsk';
import { startAfter } from './startAfter';

const worktreeCheckDelay = 120;

export interface RefSource {
  readonly refAsk: RefAsk | undefined;
  readonly refModal: RefModal | undefined;
  readonly refBusy: boolean;
  readonly refRequest: number;
  readonly refError: Sentence | undefined;
  readonly worktreeFolder: ChosenFolder | undefined;
  readonly worktreeTarget: CloneTarget | undefined;
}

export const refDefaults: RefSource = {
  refAsk: undefined,
  refModal: undefined,
  refBusy: false,
  refRequest: 0,
  refError: undefined,
  worktreeFolder: undefined,
  worktreeTarget: undefined,
};

interface CreateStashInput {
  readonly mode: StashMode;
  readonly message?: string | undefined;
  readonly includeUntracked: boolean;
  readonly keepIndex: boolean;
}

interface AddWorktreeInput {
  readonly folder: string;
  readonly name: string;
  readonly mode: WorktreeAddMode;
  readonly commit?: string | undefined;
  readonly branch?: string | undefined;
  readonly trackRemote?: string | undefined;
  readonly switchTo: boolean;
}

export interface RefActions {
  readonly openCreateBranch: (commit: string, fromRef?: string) => void;
  readonly openCreateTag: (commit: string, fromRef?: string) => void;
  readonly openAddWorktree: (source: AddWorktreeSource) => void;
  readonly openRenameBranch: (name: string) => void;
  readonly openCreateStash: () => void;
  readonly openStashBranch: (stashName: string, stashCommit: string) => void;
  readonly setRenameTyped: (typed: KeptTyped) => void;
  readonly closeRefModal: () => void;
  readonly clearRefError: () => void;
  readonly chooseWorktreeFolder: (folder: string) => void;
  readonly checkWorktreeTarget: (folder: string, name: string) => () => void;
  readonly addWorktree: (ask: AddWorktreeInput) => void;
  readonly createBranch: (
    name: string,
    commit: string,
    checkout: boolean,
  ) => void;
  readonly createTag: (name: string, commit: string, message?: string) => void;
  readonly renameBranch: (name: string, to: string) => void;
  readonly createStash: (ask: CreateStashInput) => void;
  readonly applyStash: (name: string, commit: string) => void;
  readonly popStash: (name: string, commit: string) => void;
  readonly stashBranch: (
    name: string,
    stashName: string,
    stashCommit: string,
  ) => void;
  readonly askRef: (ask: RefAsk) => void;
  readonly answerRef: (confirmed: boolean) => void;
  readonly answerRefExtra: () => void;
}

export interface RefMenuContext {
  readonly deletingRemote: readonly string[];
  readonly headCommit: string | undefined;
  readonly operating: boolean;
  readonly openCreateBranch: (commit: string, fromRef?: string) => void;
  readonly openCreateTag: (commit: string, fromRef?: string) => void;
  readonly openAddWorktree: (source: AddWorktreeSource) => void;
  readonly openRenameBranch: (name: string) => void;
  readonly askRef: (ask: RefAsk) => void;
}

export interface StashMenuContext {
  readonly applyStash: (name: string, commit: string) => void;
  readonly popStash: (name: string, commit: string) => void;
  readonly openStashBranch: (stashName: string, stashCommit: string) => void;
  readonly askRef: (ask: RefAsk) => void;
}

interface RefSliceState extends RefSource, RefActions {
  readonly tab: {
    readonly root: string | undefined;
    readonly deletingRemote: readonly string[];
    readonly operating: boolean;
    readonly repository:
      { readonly headCommit?: string | undefined } | undefined;
  };
}

export function matchesRefResult(
  state: Pick<RefSliceState, 'tab' | 'refBusy' | 'refRequest'>,
  message: GitToWebviewOf<'refResult'>,
): boolean {
  return (
    message.root === state.tab.root &&
    state.refBusy &&
    (message.request === undefined || message.request === state.refRequest)
  );
}

export function orphanedRefFailure(
  state: Pick<RefSliceState, 'tab' | 'refBusy' | 'refRequest'>,
  message: GitToWebview,
): Sentence | undefined {
  return message.type === 'refResult' &&
    !message.ok &&
    message.error !== undefined &&
    !matchesRefResult(state, message)
    ? message.error
    : undefined;
}

export function refMenuContextOf(state: RefSliceState): RefMenuContext {
  return {
    deletingRemote: state.tab.deletingRemote,
    headCommit: state.tab.repository?.headCommit,
    operating: state.tab.operating,
    openCreateBranch: state.openCreateBranch,
    openCreateTag: state.openCreateTag,
    openAddWorktree: state.openAddWorktree,
    openRenameBranch: state.openRenameBranch,
    askRef: state.askRef,
  };
}

export function stashMenuContextOf(state: RefSliceState): StashMenuContext {
  return {
    applyStash: state.applyStash,
    popStash: state.popStash,
    openStashBranch: state.openStashBranch,
    askRef: state.askRef,
  };
}

export function refSlice<S extends RefSliceState>(
  set: (change: (state: S) => Partial<RefSource> | S) => void,
  get: () => S,
  postTab: (message: TabMessage) => void,
): RefActions {
  return {
    openCreateBranch: (commit, fromRef) => {
      if (get().tab.root === undefined) {
        return;
      }
      set(() => ({
        refModal: { kind: 'createBranch', commit, fromRef },
        refBusy: false,
        refError: undefined,
      }));
    },
    openCreateTag: (commit, fromRef) => {
      if (get().tab.root === undefined) {
        return;
      }
      set(() => ({
        refModal: { kind: 'createTag', commit, fromRef },
        refBusy: false,
        refError: undefined,
      }));
    },
    openAddWorktree: (source) => {
      if (get().tab.root === undefined) {
        return;
      }
      set(() => ({
        refModal: { kind: 'addWorktree', ...source },
        refBusy: false,
        refError: undefined,
        worktreeFolder: undefined,
        worktreeTarget: undefined,
      }));
    },
    openRenameBranch: (name) => {
      if (get().tab.root === undefined) {
        return;
      }
      set(() => ({
        refModal: { kind: 'renameBranch', name },
        refBusy: false,
        refError: undefined,
      }));
    },
    openCreateStash: () => {
      if (get().tab.root === undefined) {
        return;
      }
      set(() => ({
        refModal: { kind: 'createStash' },
        refBusy: false,
        refError: undefined,
      }));
    },
    openStashBranch: (stashName, stashCommit) => {
      if (get().tab.root === undefined) {
        return;
      }
      set(() => ({
        refModal: { kind: 'stashBranch', stashName, stashCommit },
        refBusy: false,
        refError: undefined,
      }));
    },
    setRenameTyped: (typed) =>
      set((state) =>
        state.refModal?.kind === 'renameBranch'
          ? { refModal: { ...state.refModal, typed } }
          : state,
      ),
    closeRefModal: () =>
      set(() => ({
        refModal: undefined,
        refBusy: false,
        refError: undefined,
        worktreeFolder: undefined,
        worktreeTarget: undefined,
      })),
    clearRefError: () =>
      set((state) =>
        state.refError === undefined ? state : { refError: undefined },
      ),
    chooseWorktreeFolder: (folder) =>
      postTab({ type: 'chooseWorktreeFolder', folder }),
    checkWorktreeTarget: (folder, name) => {
      set((state) =>
        state.worktreeTarget?.folder === folder &&
        state.worktreeTarget.name === name
          ? state
          : { worktreeTarget: { folder, name } },
      );
      return startAfter(worktreeCheckDelay, () => {
        postTab({ type: 'checkWorktreeTarget', folder, name });
        return () => undefined;
      });
    },
    addWorktree: ({
      folder,
      name,
      mode,
      commit,
      branch,
      trackRemote,
      switchTo,
    }) => {
      const state = get();
      if (state.tab.root === undefined || state.refBusy) {
        return;
      }
      const request = state.refRequest + 1;
      set(() => ({ refBusy: true, refRequest: request, refError: undefined }));
      postTab({
        type: 'addWorktree',
        folder,
        name,
        mode,
        ...(commit !== undefined && commit !== '' && { commit }),
        ...(branch !== undefined && branch !== '' && { branch }),
        ...(trackRemote !== undefined && trackRemote !== '' && { trackRemote }),
        switchTo,
        request,
      });
    },
    createBranch: (name, commit, checkout) => {
      const state = get();
      if (state.tab.root === undefined || state.refBusy) {
        return;
      }
      const request = state.refRequest + 1;
      set(() => ({ refBusy: true, refRequest: request, refError: undefined }));
      postTab({ type: 'createBranch', name, commit, checkout, request });
    },
    createTag: (name, commit, message) => {
      const state = get();
      if (state.tab.root === undefined || state.refBusy) {
        return;
      }
      const request = state.refRequest + 1;
      set(() => ({ refBusy: true, refRequest: request, refError: undefined }));
      postTab({
        type: 'createTag',
        name,
        commit,
        ...(message !== undefined && message !== '' && { message }),
        request,
      });
    },
    renameBranch: (name, to) => {
      set(() => ({
        refModal: undefined,
        refBusy: false,
        refError: undefined,
      }));
      if (to !== name) {
        postTab({ type: 'renameBranch', name, to });
      }
    },
    createStash: ({ mode, message, includeUntracked, keepIndex }) => {
      const state = get();
      if (state.tab.root === undefined || state.refBusy) {
        return;
      }
      const request = state.refRequest + 1;
      set(() => ({ refBusy: true, refRequest: request, refError: undefined }));
      postTab({
        type: 'createStash',
        mode,
        ...(message !== undefined && message !== '' && { message }),
        includeUntracked,
        keepIndex,
        request,
      });
    },
    applyStash: (name, commit) => postTab({ type: 'applyStash', name, commit }),
    popStash: (name, commit) => postTab({ type: 'popStash', name, commit }),
    stashBranch: (name, stashName, stashCommit) => {
      const state = get();
      if (state.tab.root === undefined || state.refBusy) {
        return;
      }
      const request = state.refRequest + 1;
      set(() => ({ refBusy: true, refRequest: request, refError: undefined }));
      postTab({
        type: 'stashBranch',
        name,
        stashName,
        stashCommit,
        request,
      });
    },
    askRef: (ask) => set(() => ({ refAsk: ask })),
    answerRef: (confirmed) => {
      const { refAsk } = get();
      set(() => ({ refAsk: undefined }));
      if (confirmed && refAsk !== undefined) {
        postTab(refAskMessage(refAsk));
      }
    },
    answerRefExtra: () => {
      const { refAsk } = get();
      set(() => ({ refAsk: undefined }));
      const extra =
        refAsk === undefined ? undefined : refConfirmContent(refAsk).extra;
      if (extra !== undefined) {
        postTab(extra.message);
      }
    },
  };
}
