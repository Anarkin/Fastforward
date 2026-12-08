import type { FlatProgress } from '../shared/protocol';
import type { SearchProgress } from '../shared/search';
import type { Sort } from '../shared/sorts';
import { parentRow, type Row } from './listing';
import { filteredSelection, selectionAfter } from './rowSelection';
import {
  inRepositoryKept,
  marksKept,
  noMarks,
  noRepositories,
  selectionIn,
  type FlatShown,
  type Listed,
  type PaneView,
} from './paneView';

const startedReading: FlatProgress = {
  reading: true,
  stopped: false,
  folders: 0,
  failed: 0,
};

const startedSearch: SearchProgress = {
  reading: true,
  stopped: false,
  folders: 0,
  failed: 0,
  matched: 0,
  skippedOnline: 0,
};

export function flatListed(
  pane: PaneView | undefined,
  sort: Sort,
  {
    folder,
    hidden,
    parent,
    back,
    forward,
    elevated,
    binOff,
    archive,
    selected,
    flat,
  }: Listed & { readonly selected: string | undefined; readonly flat: number },
): PaneView {
  const listed = {
    folder,
    hidden,
    entries: [],
    parent,
    back,
    forward,
    elevated,
    ...(binOff && { binOff }),
    ...(archive !== undefined && { archive }),
  };
  if (pane?.flat?.walk === flat && pane.folder === folder) {
    return {
      ...pane,
      ...listed,
      selected:
        selected !== undefined && pane.rows.some((row) => row.key === selected)
          ? selected
          : pane.selected,
    };
  }
  const rows = parent ? [parentRow] : [];
  const selectedFile =
    pane?.folder === folder
      ? pane.rows.find(
          (row) =>
            row.key === pane.selected &&
            row.entry !== undefined &&
            !row.entry.folder,
        )?.key
      : undefined;
  return {
    ...listed,
    sort,
    rows,
    selected:
      selectedFile ?? selectionAfter(selectionIn(pane), folder, rows, selected),
    marked: noMarks,
    repositories: noRepositories,
    inRepository: inRepositoryKept(pane, folder),
    flat: { walk: flat, progress: startedReading, shown: undefined },
    counting: 0,
  };
}

export function searchListed(
  pane: PaneView | undefined,
  sort: Sort,
  {
    folder,
    hidden,
    parent,
    back,
    forward,
    elevated,
    binOff,
    archive,
    selected,
    search,
  }: Listed & {
    readonly selected: string | undefined;
    readonly search: number;
  },
): PaneView {
  const listed = {
    folder,
    hidden,
    entries: [],
    parent,
    back,
    forward,
    elevated,
    ...(binOff && { binOff }),
    ...(archive !== undefined && { archive }),
  };
  if (pane?.search?.walk === search && pane.folder === folder) {
    return {
      ...pane,
      ...listed,
      selected:
        selected !== undefined && pane.rows.some((row) => row.key === selected)
          ? selected
          : pane.selected,
    };
  }
  const rows = parent ? [parentRow] : [];
  return {
    ...listed,
    sort,
    rows,
    selected: rows.at(0)?.key,
    marked: noMarks,
    repositories: noRepositories,
    inRepository: inRepositoryKept(pane, folder),
    search: { walk: search, progress: startedSearch, shown: undefined },
    counting: 0,
  };
}

function flatSelection(
  pane: PaneView,
  rows: readonly Row[],
  shown: FlatShown | undefined,
  complete: boolean,
): string | undefined {
  const { selected } = pane;
  if (shown !== undefined) {
    return filteredSelection(shown.rows, selected);
  }
  if (selected !== undefined && rows.some((row) => row.key === selected)) {
    return selected;
  }
  const before = selectionIn(pane);
  if (before === undefined || before.index !== -1) {
    return selectionAfter(before, pane.folder, rows, undefined);
  }
  const stillReading =
    pane.flat?.progress.reading === true ||
    pane.search?.progress.reading === true;
  return stillReading || !complete ? selected : rows.at(0)?.key;
}

export function folderOfSelected(pane: PaneView): string | undefined {
  const row = pane.rows.find((each) => each.key === pane.selected);
  const under = row?.under ?? '';
  return under === '' ? row?.key : under.slice(0, under.search(/[\\/]/));
}

export function withFlatRows(
  pane: PaneView,
  rows: readonly Row[],
  shown: FlatShown | undefined,
  complete: boolean,
): PaneView {
  const { flat: _was, ...rest } = pane;
  return {
    ...rest,
    rows,
    selected: flatSelection(pane, rows, shown, complete),
    marked: marksKept(pane, pane.folder, rows),
    ...(pane.flat !== undefined && { flat: { ...pane.flat, shown } }),
  };
}

export function withSearchRows(
  pane: PaneView,
  rows: readonly Row[],
  shown: FlatShown | undefined,
  complete: boolean,
): PaneView {
  const { search: _was, ...rest } = pane;
  return {
    ...rest,
    rows,
    selected: flatSelection(pane, rows, shown, complete),
    marked: marksKept(pane, pane.folder, rows),
    ...(pane.search !== undefined && { search: { ...pane.search, shown } }),
  };
}
