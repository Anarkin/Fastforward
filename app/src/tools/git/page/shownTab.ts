import { plainOf, type Sentence } from '../../../lib/shared/sentences';
import { shownSide, workingTreeSide } from '../../../lib/shared/comparisons';
import type {
  ChangeArea,
  CommitDetails,
  FileChange,
  LeftOut,
  NavigationEntry,
  RepositoryState,
  ScrollTarget,
  GitToWebview,
  GitToWebviewOf,
} from '../shared/protocol';
import { CommitHistory } from './commitHistory';
import {
  parseFilePatch,
  type DiffFile,
} from '../../../components/diff/page/diff';
import {
  textKey,
  type LoadedText,
} from '../../../components/diff/page/sideTexts';
import type { WholeFile } from '../../../components/diff/page/rows';
import { inTreeOrder } from './treeOrder';
import { normalizeSelection, sameSelectedPaths } from '../shared/selectedPaths';

export interface TabView {
  readonly root: string | undefined;
  readonly repository: RepositoryState | undefined;
  readonly history: CommitHistory | undefined;
  readonly scrollTarget: ScrollTarget | undefined;
  readonly workingTree: number | undefined;
  readonly hash: string | undefined;
  readonly selectionKnown: boolean;
  readonly selection: number | undefined;
  readonly files: readonly FileChange[];
  readonly staged: readonly FileChange[] | undefined;
  readonly all: readonly FileChange[] | undefined;
  readonly filesLoading: boolean;
  readonly patchLoading: boolean;
  readonly path: string | undefined;
  readonly paths: readonly string[] | undefined;
  readonly area: ChangeArea | undefined;
  readonly patch: string;
  readonly leftOut: readonly LeftOut[];
  readonly whitespaceOnly: readonly string[];
  readonly sizes: { readonly old: number; readonly new: number } | undefined;
  readonly diffs: number;
  readonly refreshes: number;
  readonly fileContent: WholeFile | undefined;
  readonly tabSizes: Readonly<Record<string, number>>;
  readonly largeFiles: ReadonlyMap<string, DiffFile>;
  readonly largeFileDiffs: ReadonlyMap<string, number>;
  readonly texts: ReadonlyMap<string, LoadedText>;
  readonly tree: GitToWebviewOf<'tree'> | undefined;
  readonly treeRequested: string | undefined;
  readonly fetching: boolean;
  readonly pulling: boolean;
  readonly pushing: boolean;
  readonly pushingTag: readonly string[];
  readonly pullingBranch: readonly string[];
  readonly pushingBranch: readonly string[];
  readonly deletingRemote: readonly string[];
  readonly applyingSolo: boolean;
  readonly committing: boolean;
  readonly operating: boolean;
  readonly commitInfo: CommitDetails | undefined;
  readonly commitError: Sentence | undefined;
  readonly back: readonly NavigationEntry[];
  readonly forward: readonly NavigationEntry[];
  readonly hashLookup: GitToWebviewOf<'hashLookup'> | undefined;
  readonly commitSearch: GitToWebviewOf<'commitSearch'> | undefined;
  readonly searchGeneration: number | undefined;
  readonly searchSolo: boolean | undefined;
  readonly error: Sentence | undefined;
  readonly prefetched: Prefetched | undefined;
}

interface Prefetched {
  readonly hash: string;
  readonly patch: string;
  readonly texts: ReadonlyMap<string, LoadedText>;
}

const loadedTexts = (
  texts: GitToWebviewOf<'texts' | 'prefetchedTexts'>['texts'],
) =>
  texts.map(
    ({ path, side, blob, text }) =>
      [textKey(path, side), { blob, text }] as const,
  );

export const emptyTabView: TabView = {
  root: undefined,
  repository: undefined,
  history: undefined,
  scrollTarget: undefined,
  workingTree: undefined,
  hash: undefined,
  selectionKnown: false,
  selection: undefined,
  files: [],
  staged: undefined,
  all: undefined,
  filesLoading: false,
  patchLoading: false,
  path: undefined,
  paths: undefined,
  area: undefined,
  patch: '',
  leftOut: [],
  whitespaceOnly: [],
  sizes: undefined,
  diffs: 0,
  refreshes: 0,
  fileContent: undefined,
  tabSizes: {},
  largeFiles: new Map(),
  largeFileDiffs: new Map(),
  texts: new Map(),
  tree: undefined,
  treeRequested: undefined,
  fetching: false,
  pulling: false,
  pushing: false,
  pushingTag: [],
  pullingBranch: [],
  pushingBranch: [],
  deletingRemote: [],
  applyingSolo: false,
  committing: false,
  operating: false,
  commitInfo: undefined,
  commitError: undefined,
  back: [],
  forward: [],
  hashLookup: undefined,
  commitSearch: undefined,
  searchGeneration: undefined,
  searchSolo: undefined,
  error: undefined,
  prefetched: undefined,
};

export type TabAction =
  | GitToWebview
  | {
      readonly type: 'showCommit';
      readonly hash: string | undefined;
      readonly selection?: number;
    }
  | {
      readonly type: 'showFile';
      readonly path: string | undefined;
      readonly paths?: readonly string[] | undefined;
      readonly area?: ChangeArea;
    }
  | { readonly type: 'requestTree'; readonly hash: string };

function selected(state: TabView, hash: string | undefined): TabView {
  return {
    ...state,
    hash,
    selectionKnown: true,
    files: [],
    staged: undefined,
    all: undefined,
    filesLoading: hash !== undefined,
    patchLoading: hash !== undefined,
    path: undefined,
    paths: undefined,
    area: undefined,
    patch: '',
    leftOut: [],
    whitespaceOnly: [],
    sizes: undefined,
    fileContent: undefined,
    largeFiles: new Map(),
    largeFileDiffs: new Map(),
    texts: new Map(),
    treeRequested: hash === state.hash ? state.treeRequested : undefined,
    error: undefined,
  };
}

function isLate(
  state: TabView,
  hash: string,
  path: string | undefined,
  paths: readonly string[] | undefined,
  area: ChangeArea | undefined,
): boolean {
  return (
    state.selectionKnown &&
    (hash !== state.hash ||
      path !== state.path ||
      !sameSelectedPaths(paths, state.paths) ||
      area !== state.area)
  );
}

const noFiles: readonly FileChange[] = [];

export function changesShown({
  area,
  files,
  staged,
  all,
}: TabView): readonly FileChange[] {
  if (area === 'staged') {
    return staged ?? noFiles;
  }
  return (area === undefined ? all : undefined) ?? files;
}

function pickedSince(state: TabView, selection: number | undefined): boolean {
  return state.selection !== undefined && selection !== state.selection;
}

export function reduceTabView(state: TabView, action: TabAction): TabView {
  switch (action.type) {
    case 'worktrees':
      return action.worktree === state.root
        ? state
        : {
            ...emptyTabView,
            root: action.worktree,
            refreshes: state.refreshes,
          };
    case 'showCommit':
      return { ...selected(state, action.hash), selection: action.selection };
    case 'showFile': {
      const { path, paths } = normalizeSelection(action.path, action.paths);
      return {
        ...state,
        path,
        paths,
        area: action.area,
        selectionKnown: true,
        patchLoading: state.hash !== undefined,
        patch: '',
        leftOut: [],
        whitespaceOnly: [],
        sizes: undefined,
        fileContent: undefined,
        largeFiles: new Map(),
        largeFileDiffs: new Map(),
        texts: new Map(),
        error: undefined,
      };
    }
    case 'repository':
      return { ...state, repository: action };
    case 'commits': {
      const history = new CommitHistory(
        action.total,
        action.decorations,
        action.workingTreeGraph,
        action.generation,
        action.selectedIndex,
        action.keysFrom,
        action.crowded,
      );
      history.add(action.start, action.commits, action.graph);
      const generationChanged =
        action.generation !==
        (state.history?.generation ?? state.searchGeneration);
      return {
        ...state,
        history,
        scrollTarget: action.scrollTarget,
        ...(generationChanged && {
          commitSearch: undefined,
          hashLookup: undefined,
          searchGeneration: undefined,
          searchSolo: undefined,
        }),
      };
    }
    case 'crowdedLanes':
      if (action.generation === state.history?.generation) {
        state.history.takeCrowded(action.crowded);
      }
      return state;
    case 'commitPage':
      if (action.generation !== state.history?.generation) {
        return state;
      }
      if (action.commits.length === 0) {
        state.history.release(action.start, action.count);
        return state;
      }
      state.history.add(action.start, action.commits, action.graph);
      return action.commits.some((commit) => commit.hash === state.hash)
        ? { ...state }
        : state;
    case 'unselect':
      return pickedSince(state, action.selection)
        ? state
        : selected(state, undefined);
    case 'revealed':
      if (action.hash !== state.hash) {
        return state;
      }
      state.history?.locate(shownSide(action.hash), action.index);
      return { ...state, scrollTarget: { index: action.index } };
    case 'reveal':
      if (pickedSince(state, action.selection)) {
        return state;
      }
      state.history?.locate(shownSide(action.hash), action.index);
      return {
        ...selected(state, action.hash),
        scrollTarget: { index: action.index },
      };
    case 'workingTree':
      if (state.hash !== undefined && workingTreeSide(state.hash)) {
        return {
          ...state,
          workingTree: action.files,
          refreshes: state.refreshes + 1,
        };
      }
      return action.files === state.workingTree
        ? state
        : { ...state, workingTree: action.files };
    case 'fileSelected': {
      if (action.hash !== state.hash) {
        return state;
      }
      const { path, paths } = normalizeSelection(action.path, action.paths);
      return {
        ...state,
        path,
        paths,
        area: action.area,
        selectionKnown: true,
        fileContent: undefined,
        largeFiles: new Map(),
        largeFileDiffs: new Map(),
        texts: new Map(),
        error: undefined,
      };
    }
    case 'files': {
      if (isLate(state, action.hash, state.path, state.paths, state.area)) {
        return state;
      }
      const files = inTreeOrder(action.files);
      const staged = action.staged && inTreeOrder(action.staged);
      const all = action.all && inTreeOrder(action.all);
      let { path, paths } = state;
      if (paths !== undefined) {
        const live =
          state.area === 'staged'
            ? (staged ?? [])
            : state.area === undefined && all !== undefined
              ? all
              : files;
        const liveSet = new Set(live.map((file) => file.path));
        const remaining = paths.filter((each) => liveSet.has(each));
        if (!sameSelectedPaths(remaining, paths)) {
          ({ path, paths } = normalizeSelection(undefined, remaining));
        }
      }
      return {
        ...state,
        hash: action.hash,
        path,
        paths,
        files,
        staged,
        all,
        filesLoading: false,
      };
    }
    case 'diff': {
      const { path, paths } = normalizeSelection(action.path, action.paths);
      if (isLate(state, action.hash, path, paths, action.area)) {
        return state;
      }
      return {
        ...state,
        hash: action.hash,
        path,
        paths,
        area: action.area,
        patch: action.patch,
        leftOut: action.leftOut ?? [],
        whitespaceOnly: action.whitespaceOnly ?? [],
        sizes: action.sizes,
        diffs: state.diffs + 1,
        patchLoading: false,
        fileContent: undefined,
        ...(action.hash === state.hash &&
        path === state.path &&
        sameSelectedPaths(paths, state.paths) &&
        action.area === state.area
          ? {
              largeFiles: state.largeFiles,
              largeFileDiffs: state.largeFileDiffs,
              texts: state.texts,
            }
          : {
              largeFiles: new Map(),
              largeFileDiffs: new Map(),
              texts: new Map(),
            }),
      };
    }
    case 'fileDiff':
      return action.hash === state.hash &&
        (action.diff === state.diffs || action.diff === 0)
        ? {
            ...state,
            largeFiles: new Map(state.largeFiles).set(
              action.path,
              parseFilePatch(action.path, action.patch, action.whitespaceOnly),
            ),
            largeFileDiffs: new Map(state.largeFileDiffs).set(
              action.path,
              state.diffs,
            ),
          }
        : state;
    case 'texts':
      return action.hash === state.hash && action.diff === state.diffs
        ? {
            ...state,
            texts: new Map([...state.texts, ...loadedTexts(action.texts)]),
          }
        : state;
    case 'prefetchedDiff':
      return {
        ...state,
        prefetched: {
          hash: action.hash,
          patch: action.patch,
          texts: new Map(),
        },
      };
    case 'prefetchedTexts':
      return state.prefetched?.hash === action.hash
        ? {
            ...state,
            prefetched: {
              ...state.prefetched,
              texts: new Map([
                ...state.prefetched.texts,
                ...loadedTexts(action.texts),
              ]),
            },
          }
        : state;
    case 'tabSizes':
      return Object.entries(action.sizes).every(
        ([path, size]) => state.tabSizes[path] === size,
      )
        ? state
        : { ...state, tabSizes: { ...state.tabSizes, ...action.sizes } };
    case 'fileContent':
      if (isLate(state, action.hash, action.path, undefined, action.area)) {
        return state;
      }
      return {
        ...state,
        hash: action.hash,
        path: action.path,
        paths: undefined,
        area: action.area,
        patch: '',
        leftOut: [],
        whitespaceOnly: [],
        sizes: undefined,
        patchLoading: false,
        fileContent: action,
      };
    case 'tree':
      return isLate(state, action.hash, state.path, state.paths, state.area)
        ? state
        : { ...state, tree: action };
    case 'requestTree':
      return { ...state, treeRequested: action.hash };
    case 'fetching':
      return { ...state, fetching: action.running };
    case 'pulling':
      return { ...state, pulling: action.running };
    case 'pushing':
      return { ...state, pushing: action.running };
    case 'pushingTag':
      return { ...state, pushingTag: action.names };
    case 'pullingBranch':
      return { ...state, pullingBranch: action.names };
    case 'pushingBranch':
      return { ...state, pushingBranch: action.names };
    case 'deletingRemote':
      return { ...state, deletingRemote: action.names };
    case 'applyingSolo':
      return { ...state, applyingSolo: action.running };
    case 'committing':
      return { ...state, committing: action.running };
    case 'operating':
      return { ...state, operating: action.running };
    case 'commitInfo':
      return { ...state, commitInfo: action.info };
    case 'commitResult':
      return action.ok
        ? {
            ...state,
            committing: false,
            commitInfo: undefined,
            commitError: undefined,
          }
        : {
            ...state,
            committing: false,
            commitError: action.error,
          };
    case 'navigation':
      return { ...state, back: action.back, forward: action.forward };
    case 'hashLookup':
      return { ...state, hashLookup: action };
    case 'commitSearch':
      return { ...state, commitSearch: action };
    case 'error':
      return {
        ...state,
        error: action.message,
        committing: false,
        filesLoading: false,
        patchLoading: false,
      };
    case 'clearError':
      return state.error !== undefined &&
        plainOf(action.message) === plainOf(state.error)
        ? { ...state, error: undefined }
        : state;
    default:
      return state;
  }
}

export function treeToLoad(state: TabView): string | undefined {
  const { hash, tree, treeRequested } = state;
  return hash && tree?.hash !== hash && treeRequested !== hash
    ? hash
    : undefined;
}

export function treeOf(state: TabView): readonly string[] | undefined {
  const { hash, tree } = state;
  return hash !== undefined && tree?.hash === hash ? tree.paths : undefined;
}
