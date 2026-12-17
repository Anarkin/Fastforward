import {
  diffPlaceKey,
  diffPlaceScopeOf,
} from '../../../components/diff/page/place';
import type { GitSource, WorktreeState } from './state';
import { hasCommitDraft } from './commitDraft';
import { tabScopeOf } from './selectors';
import { withoutWhere, withRecent } from '../../../lib/page/recentPlaces';
import { withEntry } from '../../../lib/page/tabKeyed';
import { maxViewChars } from '../../../shell/shared/protocol';
import {
  gitViewSchema,
  mostNamed,
  mostPlaces,
  worktreeViewSchema,
  type WorktreeView,
} from './tabView';

const lastNamed = (names: Iterable<string>): string[] =>
  [...names].slice(-mostNamed);

interface KeptTarget {
  readonly kind: 'worktree';
  readonly root: string;
}

function partsOf(value: string): unknown[] | undefined {
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed) ? parsed : undefined;
  } catch {
    return undefined;
  }
}

function worktreeScope(root: string): string {
  return tabScopeOf(root);
}

export function targetOf(scope: string): KeptTarget | undefined {
  const [kind, id] = partsOf(scope) ?? [];
  if (typeof id !== 'string') {
    return undefined;
  }
  return kind === 'worktree' ? { kind, root: id } : undefined;
}

function rootOfView(view: string): string | undefined {
  const [root] = partsOf(view) ?? [];
  return typeof root === 'string' ? root : undefined;
}

function selectionIn(scope: string, key: string): string | undefined {
  const [placed, selection] = partsOf(key) ?? [];
  return placed === scope && typeof selection === 'string'
    ? selection
    : undefined;
}

function languageScopeOfKey(key: string): string {
  const [scope] = partsOf(key) ?? [];
  return typeof scope !== 'string' ? key : scope;
}

function lastOf<T>(
  entries: readonly (readonly [string, T])[],
): ReadonlyMap<string, T> | undefined {
  return entries.length > 0 ? new Map(entries.slice(-mostPlaces)) : undefined;
}

function worktreeViewOf(source: GitSource, root: string): WorktreeView {
  const scope = worktreeScope(root);
  const kept = source.worktreeStates.get(root);
  const folders = kept?.folders;
  const folds = kept?.fileFolds;
  const column = kept?.activeColumn;
  const filter = kept?.fileFilter;
  const commitFilter = kept?.commitFilter;
  const cursor = kept?.fileCursor;
  const pin = kept?.pinnedMessage;
  const commitDraft = hasCommitDraft(kept?.commitDraft)
    ? kept?.commitDraft
    : undefined;
  const filesScrolls = lastOf(
    [...source.filesScrolls].filter(([view]) => rootOfView(view) === root),
  );
  const find = source.diffFinds.get(scope);
  const focus = source.focuses.get(scope);
  const places = lastOf(
    [...source.diffPlaces].flatMap(([key, place]) => {
      const selection = selectionIn(scope, key);
      return selection === undefined ? [] : [[selection, place] as const];
    }),
  );
  const language = source.pickedLanguages.get(root);
  return {
    ...(kept?.commitsHidden === true && { commitsHidden: true as const }),
    ...(column !== undefined && { column }),
    ...(filter !== undefined && { filter }),
    ...(commitFilter !== undefined && { commitFilter }),
    ...(folders !== undefined &&
      (folders.open.size > 0 || folders.closed.size > 0) && {
        folders: {
          ...(folders.view !== undefined && { view: folders.view }),
          open: lastNamed(folders.open),
          closed: lastNamed(folders.closed),
        },
      }),
    ...(folds !== undefined && {
      folds: {
        view: folds.view,
        searched: folds.searched,
        closed: lastNamed(folds.closed),
      },
    }),
    ...(cursor !== undefined && {
      cursor: {
        key: cursor.key,
        ...(cursor.from !== undefined && { from: cursor.from }),
        view: cursor.view,
      },
    }),
    ...(pin !== undefined && { pin }),
    ...(filesScrolls !== undefined && { filesScrolls }),
    ...(find !== undefined && { find }),
    ...(focus !== undefined && { focus }),
    ...(places !== undefined && { places }),
    ...(language !== undefined && { language }),
    ...(commitDraft !== undefined && {
      commitDraft: {
        text: commitDraft.text,
        ...(commitDraft.savedDraft !== undefined && {
          savedDraft: commitDraft.savedDraft,
        }),
        amend: commitDraft.amend,
        ...(commitDraft.amends !== undefined && {
          amends: commitDraft.amends,
        }),
        noVerify: commitDraft.noVerify,
        userEdited: commitDraft.userEdited,
      },
    }),
  };
}

export function tabViewOf(
  source: GitSource,
  worktrees: readonly string[],
): string {
  const entries = worktrees.map(
    (root) =>
      [
        root,
        worktreeViewSchema.encode(worktreeViewOf(source, root)) ?? {},
      ] as const,
  );
  const sizes = entries.map((entry) => JSON.stringify(entry).length);
  const fits = (from: number) =>
    16 +
      sizes
        .slice(from)
        .reduce(
          (chars, each, index) => chars + each + (index > 0 ? 1 : 0),
          0,
        ) <=
    maxViewChars;
  let from = 0;
  while (from < entries.length && !fits(from)) {
    from += 1;
  }
  return JSON.stringify({ worktrees: entries.slice(from) });
}

export function handedWorktrees(
  view: string,
): readonly (readonly [string, WorktreeView])[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(view);
  } catch {
    return [];
  }
  return [...(gitViewSchema.decode(parsed)?.worktrees ?? [])];
}

function restoreScope(
  source: GitSource,
  root: string,
  view: WorktreeView,
): Pick<GitSource, 'diffFinds' | 'pickedLanguages' | 'diffPlaces' | 'focuses'> {
  const scope = worktreeScope(root);
  let diffPlaces = withoutWhere(
    source.diffPlaces,
    (key) => selectionIn(scope, key) !== undefined,
  );
  for (const [selection, place] of view.places ?? []) {
    diffPlaces = withRecent(diffPlaces, diffPlaceKey(scope, selection), place);
  }
  const language =
    view.language !== undefined &&
    languageScopeOfKey(view.language.key) === root
      ? view.language
      : undefined;
  return {
    diffPlaces,
    focuses: withRecent(source.focuses, scope, view.focus),
    diffFinds: withEntry(source.diffFinds, scope, view.find),
    pickedLanguages: withEntry(source.pickedLanguages, root, language),
  };
}

export function restoredWorktree(
  source: GitSource,
  root: string,
  view: WorktreeView,
): Partial<GitSource> {
  let filesScrolls = withoutWhere(
    source.filesScrolls,
    (shown) => rootOfView(shown) === root,
  );
  for (const [shown, offset] of view.filesScrolls ?? []) {
    if (rootOfView(shown) === root) {
      filesScrolls = withRecent(filesScrolls, shown, offset);
    }
  }
  const { folders, folds } = view;
  const nextState: WorktreeState = {
    ...(view.commitsHidden === true && { commitsHidden: true as const }),
    ...(view.column !== undefined && { activeColumn: view.column }),
    ...(view.filter !== undefined && { fileFilter: view.filter }),
    ...(view.commitFilter !== undefined && { commitFilter: view.commitFilter }),
    ...(folders !== undefined && {
      folders: {
        view: folders.view,
        open: new Set(folders.open),
        closed: new Set(folders.closed),
      },
    }),
    ...(folds !== undefined && {
      fileFolds: { ...folds, closed: new Set(folds.closed) },
    }),
    ...(view.cursor !== undefined && {
      fileCursor: { ...view.cursor, from: view.cursor.from },
    }),
    ...(view.pin !== undefined && { pinnedMessage: view.pin }),
    ...(view.commitDraft !== undefined && {
      commitDraft: {
        text: view.commitDraft.text,
        ...(view.commitDraft.savedDraft !== undefined && {
          savedDraft: view.commitDraft.savedDraft,
        }),
        amend: view.commitDraft.amend,
        ...(view.commitDraft.amends !== undefined && {
          amends: view.commitDraft.amends,
        }),
        noVerify: view.commitDraft.noVerify,
        userEdited: view.commitDraft.userEdited,
      },
    }),
  };
  return {
    worktreeStates: withEntry(
      source.worktreeStates,
      root,
      Object.keys(nextState).length === 0 ? undefined : nextState,
    ),
    filesScrolls,
    ...restoreScope(source, root, view),
  };
}

function changedKeys(
  next: ReadonlyMap<string, unknown>,
  prev: ReadonlyMap<string, unknown>,
): string[] {
  return next === prev
    ? []
    : [...new Set([...next.keys(), ...prev.keys()])].filter(
        (key) => next.get(key) !== prev.get(key),
      );
}

const keptWorktreeFields = [
  'commitsHidden',
  'activeColumn',
  'fileFilter',
  'commitFilter',
  'folders',
  'fileFolds',
  'fileCursor',
  'pinnedMessage',
  'commitDraft',
] as const satisfies readonly (keyof WorktreeState)[];

function changedWorktreeRoots(
  next: ReadonlyMap<string, WorktreeState>,
  prev: ReadonlyMap<string, WorktreeState>,
): string[] {
  if (next === prev) {
    return [];
  }
  return [...new Set([...next.keys(), ...prev.keys()])].filter((root) => {
    const after = next.get(root);
    const before = prev.get(root);
    return (
      after !== before &&
      keptWorktreeFields.some((field) => after?.[field] !== before?.[field])
    );
  });
}

export function changedScopes(next: GitSource, prev: GitSource): string[] {
  return [
    ...new Set([
      ...changedWorktreeRoots(next.worktreeStates, prev.worktreeStates).map(
        worktreeScope,
      ),
      ...changedKeys(next.diffFinds, prev.diffFinds),
      ...changedKeys(next.focuses, prev.focuses),
      ...changedKeys(next.diffPlaces, prev.diffPlaces).flatMap(
        (key) => diffPlaceScopeOf(key) ?? [],
      ),
      ...changedKeys(next.filesScrolls, prev.filesScrolls).flatMap(
        (view) => viewScope(view) ?? [],
      ),
      ...changedKeys(next.pickedLanguages, prev.pickedLanguages).map((key) =>
        worktreeScope(key),
      ),
    ]),
  ];
}

function viewScope(view: string): string | undefined {
  const root = rootOfView(view);
  return root === undefined ? undefined : worktreeScope(root);
}
