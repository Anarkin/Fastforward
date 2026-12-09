import type { KeptTyped } from '../../../lib/page/viewFocus';
import type { Sentence } from '../../../lib/shared/sentences';
import type {
  GitToWebview,
  GitToWebviewOf,
  TabMessage,
} from '../shared/protocol';
import { refAskMessage, type RefAsk, type RefModal } from './refAsk';

export interface RefSource {
  readonly refAsk: RefAsk | undefined;
  readonly refModal: RefModal | undefined;
  readonly refBusy: boolean;
  readonly refRequest: number;
  readonly refError: Sentence | undefined;
}

export const refDefaults: RefSource = {
  refAsk: undefined,
  refModal: undefined,
  refBusy: false,
  refRequest: 0,
  refError: undefined,
};

export interface RefActions {
  readonly openCreateBranch: (commit: string, fromRef?: string) => void;
  readonly openCreateTag: (commit: string, fromRef?: string) => void;
  readonly openRenameBranch: (name: string) => void;
  readonly setRenameTyped: (typed: KeptTyped) => void;
  readonly closeRefModal: () => void;
  readonly clearRefError: () => void;
  readonly createBranch: (
    name: string,
    commit: string,
    checkout: boolean,
  ) => void;
  readonly createTag: (name: string, commit: string, message?: string) => void;
  readonly renameBranch: (name: string, to: string) => void;
  readonly askRef: (ask: RefAsk) => void;
  readonly answerRef: (confirmed: boolean) => void;
}

export interface RefMenuContext {
  readonly deletingRemote: readonly string[];
  readonly openCreateBranch: (commit: string, fromRef?: string) => void;
  readonly openCreateTag: (commit: string, fromRef?: string) => void;
  readonly openRenameBranch: (name: string) => void;
  readonly askRef: (ask: RefAsk) => void;
}

interface RefSliceState extends RefSource, RefActions {
  readonly tab: {
    readonly root: string | undefined;
    readonly deletingRemote: readonly string[];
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
    openCreateBranch: state.openCreateBranch,
    openCreateTag: state.openCreateTag,
    openRenameBranch: state.openRenameBranch,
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
      })),
    clearRefError: () =>
      set((state) =>
        state.refError === undefined ? state : { refError: undefined },
      ),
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
    askRef: (ask) => set(() => ({ refAsk: ask })),
    answerRef: (confirmed) => {
      const { refAsk } = get();
      set(() => ({ refAsk: undefined }));
      if (confirmed && refAsk !== undefined) {
        postTab(refAskMessage(refAsk));
      }
    },
  };
}
