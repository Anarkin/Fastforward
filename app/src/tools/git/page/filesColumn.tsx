import { labelTip } from '../../../lib/page/tips';
import { useContext, useMemo, useRef, useState } from 'react';
import { PathMenuContext } from '../../../lib/page/pathMenu';
import { workingTreeHash, type ChangeArea } from '../shared/protocol';
import {
  areaKey,
  changesTree,
  changesTreeRows,
  folderRowKey,
  treeFolders,
} from './changesRows';
import {
  changesKey,
  filesAncestors,
  filesKey,
  filesRows,
  filesTreeItem,
  keptFileRows,
  listedFilesRows,
  shownFileKey,
  steppedFileRow,
  treeRowOf,
} from './filesRows';
import { FilesCanvas } from './filesCanvas';
import { fileRowLook } from './fileRowLooks';
import type { FileHit } from './fileHits';
import { FilesPointer } from './filesPointer';
import { openFilesRowMenu, type FilesMenuPart } from './filesMenu';
import { RowRuler } from './rowRuler';
import { Column } from '../../../lib/page/column';
import { ColumnResizer } from './columnResizer';
import { narrows, searchFilter } from '../../../lib/shared/filter';
import { noSearch } from '../../../lib/shared/searchOptions';
import { useSettled } from './settled';
import { useSkeleton } from '../../../lib/page/skeletonDelay';
import { SkeletonRows } from '../../../lib/page/skeleton';
import { gitKeymap } from './keymap';
import { strings } from '../../../lib/shared/strings';
import { listMoveOf, type VisibleRows } from '../../../lib/page/listMoves';
import { keyPressed, useBinding } from '../../../lib/page/shortcuts';
import { fileRowKey } from './treeLayout';
import { VirtualRows } from '../../../lib/page/virtualRows';
import { useShell, useShellActions } from '../../../shell/page/store';
import {
  activeColumnOf,
  fileCursorOf,
  fileFilterOf,
  folderViewOf,
  openingOf,
  shownFoldersOf,
} from './selectors';
import { useGit, useGitActions } from './store';
import { treeOf } from './shownTab';
import {
  listsNothing,
  sidesOf,
  filteredSide,
  toggled,
  foldersOn,
} from './filesSides';
import { filesStatus, filesTitle, noChangesText } from './filesTitles';
import { filesCursor, filesReveal } from './filesCursor';
import { FileFilterField } from './filesFilterField';
import { noneClosed, useFilesFilter } from './filesFilter';
import { ColumnStatus } from '../../../lib/page/columnStatusLine';
import { filesCounted } from './columnStatus';
import { Toolbar } from '../../../lib/page/toolbar';

const settlingPaths = 20_000;

const defaultLine = 18;

export function Files() {
  const hash = useGit((state) => state.tab.hash);
  const title = filesTitle(hash);
  const noChanges = useGit((state) =>
    noChangesText(state.tab.hash, state.tab.error),
  );
  const showAll = useGit((state) => state.showAllFiles);
  const files = useGit((state) => state.tab.files);
  const staged = useGit((state) => state.tab.staged);
  const changes = useGit((state) => state.tab.all ?? state.tab.files);
  const loading = useGit((state) => state.tab.filesLoading || openingOf(state));
  const tree = useGit((state) => treeOf(state.tab));
  const { closed: closedFolders, open: openedFolders } = useGit(shownFoldersOf);
  const selected = useGit((state) => state.tab.path);
  const area = useGit((state) => state.tab.area);
  const view = useGit((state) => folderViewOf(state.tab));
  const root = useGit((state) => state.tab.root);
  const filter = useGit(fileFilterOf);
  const filtersHere = useGit((state) => activeColumnOf(state) === 'files');
  const committing = useGit((state) => state.tab.committing);
  const operating = useGit((state) => state.tab.operating);
  const inProgress = useGit((state) => state.tab.repository?.inProgress);
  const headCommit = useGit((state) => state.tab.repository?.headCommit);
  const {
    changeShowAllFiles: onShowAll,
    toggleFolder,
    replaceFolders: onReplaceFolders,
    selectFile: onSelect,
    filterFiles: onFilter,
    moveFilesCursor,
    filesScrollOf,
    keepFilesScroll,
    stage,
    unstage,
    resolveConflict,
    askDiscard,
    askRemote,
    finishOperation,
    openCommit,
    openCreateStash,
  } = useGitActions();
  const { showMenu } = useShellActions();
  const openPathMenu = useContext(PathMenuContext);
  const [filterAsked, setFilterAsked] = useState(0);
  useBinding(
    gitKeymap.find,
    () => {
      setFilterAsked((count) => count + 1);
      if (filter === undefined) {
        onFilter('');
      }
    },
    filtersHere,
  );
  const scrolling = useShell((state) => state.scrolling);
  const list = useRef<HTMLDivElement>(null);
  const hits = useRef<readonly FileHit[]>([]);
  const [line, setLine] = useState(defaultLine);
  const skeleton = useSkeleton(loading);
  const allPaths = showAll ? tree : undefined;
  const shownFilter = useSettled(
    filter ?? noSearch,
    (allPaths?.length ?? 0) > settlingPaths,
  );
  const words = useMemo(
    () => searchFilter(shownFilter.query, shownFilter.options),
    [shownFilter],
  );
  const filtering = narrows(words);
  const counted = useMemo(() => filesCounted(changes, words), [changes, words]);
  const sides = useMemo(
    () =>
      sidesOf(files, staged, allPaths).map((side) => filteredSide(side, words)),
    [files, staged, allPaths, words],
  );
  const trees = useMemo(
    () => sides.map((side) => changesTree(side.files, side.allPaths)),
    [sides],
  );
  const folders = useMemo(
    () =>
      treeFolders(
        sides.map((side, index) => ({ area: side.area, tree: trees[index] })),
      ),
    [sides, trees],
  );
  const {
    closedWhileFiltering,
    foldWhileFiltering,
    input,
    toList,
    closeFilter,
  } = useFilesFilter({ view, words, filter, onFilter, filterAsked });
  const shownClosed = filtering ? closedWhileFiltering : closedFolders;
  const shownOpened = useMemo(
    () =>
      filtering
        ? new Set(
            folders.unchanged.filter(
              (folder) => !closedWhileFiltering.has(folder),
            ),
          )
        : openedFolders,
    [filtering, folders, closedWhileFiltering, openedFolders],
  );
  const rows = useMemo(
    () =>
      filesRows(
        sides.map((side, index) => ({
          area: side.area,
          header: staged !== undefined || side.files.length > 0,
          rows: changesTreeRows(
            trees[index],
            foldersOn(shownClosed, side.area),
            foldersOn(shownOpened, side.area),
          ),
        })),
      ),
    [sides, trees, staged, shownClosed, shownOpened],
  );
  const noFolders =
    folders.changed.length === 0 && folders.unchanged.length === 0;
  const listed = listedFilesRows(rows);
  const selection = {
    area: staged === undefined ? undefined : area,
    path: selected,
  };
  const headerKey = areaKey(selection.area, changesKey);
  const selectedKey =
    selected !== undefined
      ? areaKey(selection.area, fileRowKey(selected))
      : listed.indexOf(headerKey) !== -1
        ? headerKey
        : undefined;
  const moved = useGit(fileCursorOf);
  const setMoved = moveFilesCursor;
  const cursor = filesCursor(
    moved,
    selectedKey,
    view,
    listed,
    selected !== undefined
      ? shownFileKey(selection.area, selected, listed)
      : selectedKey,
  );
  const select = (path: string | undefined, side?: ChangeArea) => {
    setMoved(undefined);
    if (path !== selection.path || side !== selection.area) {
      onSelect(path, side);
    }
  };
  const toggle = (
    side: ChangeArea | undefined,
    folder: string,
    changed: boolean,
  ) => {
    const key = areaKey(side, folder);
    if (filtering) {
      foldWhileFiltering(toggled(closedWhileFiltering, key));
    } else if (changed) {
      toggleFolder('closed', key);
    } else {
      toggleFolder('open', key);
    }
  };
  const onKeyDown = (event: React.KeyboardEvent, visible: VisibleRows) => {
    const key = keyPressed(gitKeymap.folder, event)
      ? 'folder'
      : listMoveOf(event);
    if (key === undefined) {
      return;
    }
    const action = filesKey(key, rows, cursor, selection, visible);
    if (action === undefined) {
      return;
    }
    event.preventDefault();
    if (action.kind === 'toggle') {
      toggle(action.area, action.folder, action.changed);
    } else if (action.kind === 'select') {
      select(action.file, action.area);
    } else if (action.kind === 'cursor') {
      setMoved({ key: action.key, from: selectedKey, view });
    }
  };
  const actions = (
    <Toolbar className="all-files">
      <button
        className={`nav-button toggle worded ${showAll ? 'active' : ''}`}
        {...labelTip(strings.files.showAll)}
        aria-pressed={showAll}
        onClick={() => onShowAll(!showAll)}
      >
        {strings.files.showAllFace}
      </button>
      <button
        className="nav-button worded"
        {...labelTip(strings.files.collapseAll)}
        disabled={noFolders}
        onClick={() =>
          filtering
            ? foldWhileFiltering(
                new Set([...folders.changed, ...folders.unchanged]),
              )
            : onReplaceFolders({
                open: new Set(),
                closed: new Set(folders.changed),
              })
        }
      >
        {strings.files.collapseAllFace}
      </button>
      <button
        className="nav-button worded"
        {...labelTip(strings.files.expandAll)}
        disabled={noFolders}
        onClick={() =>
          filtering
            ? foldWhileFiltering(noneClosed)
            : onReplaceFolders({
                open: new Set(folders.unchanged),
                closed: new Set(),
              })
        }
      >
        {strings.files.expandAllFace}
      </button>
    </Toolbar>
  );
  const lookOf = (index: number) => {
    const row = rows[index];
    return row && fileRowLook(row, { cursor, showsAll: showAll, root });
  };
  const onMenu = (
    index: number | undefined,
    at: { readonly x: number; readonly y: number },
    part?: FilesMenuPart,
  ) => {
    const chosen =
      index ?? (cursor === undefined ? -1 : listed.indexOf(cursor));
    return openFilesRowMenu(
      chosen === -1 ? undefined : lookOf(chosen),
      at,
      {
        hash,
        root,
        files,
        staged,
        inProgress,
        stage,
        unstage,
        resolveConflict,
        askDiscard,
        showMenu,
        openPathMenu,
      },
      part,
    );
  };
  const onRow = (index: number) => {
    const row = rows[index];
    const treeRow = treeRowOf(row);
    if (row === undefined) {
      return;
    }
    if (treeRow === undefined) {
      select(undefined, row.area);
    } else if (treeRow.kind === 'folder') {
      setMoved({
        key: areaKey(row.area, folderRowKey(treeRow.path)),
        from: selectedKey,
        view,
      });
      toggle(row.area, treeRow.path, treeRow.changed);
    } else {
      const shown = row.area === selection.area ? selected : undefined;
      select(treeRow.path === shown ? undefined : treeRow.path, row.area);
    }
  };
  const treeAwaited = showAll && tree === undefined;
  const keptScroll = treeAwaited ? undefined : filesScrollOf(view);
  const nothingFound =
    filtering && !loading && !rows.some((row) => row.kind === 'tree');
  const hasConflicts = files.some((file) => file.conflict === true);
  const hasChanges = files.length > 0 || (staged?.length ?? 0) > 0;
  const stashDisabled =
    committing ||
    operating ||
    headCommit === undefined ||
    hasConflicts ||
    !hasChanges;
  const stashTip =
    headCommit === undefined
      ? strings.stash.unbornHead
      : hasConflicts
        ? strings.stash.conflictsPreventStash
        : !hasChanges
          ? strings.stash.noChanges
          : strings.stash.open;
  const start =
    hash !== workingTreeHash ? undefined : inProgress === 'rebase' ||
      inProgress === 'cherry-pick' ||
      inProgress === 'revert' ? (
      <>
        <button
          className="nav-button worded"
          {...labelTip(
            hasConflicts
              ? strings.operation.continueBlocked(inProgress)
              : strings.operation.continueOperation(inProgress),
          )}
          disabled={hasConflicts || operating}
          onClick={() => finishOperation(inProgress, 'continue')}
        >
          {strings.operation.continueFace}
        </button>
        <button
          className="nav-button worded"
          {...labelTip(strings.operation.skipOperation(inProgress))}
          disabled={operating}
          onClick={() =>
            askRemote({
              kind:
                inProgress === 'rebase'
                  ? 'skipRebase'
                  : inProgress === 'cherry-pick'
                    ? 'skipCherryPick'
                    : 'skipRevert',
            })
          }
        >
          {strings.operation.skipFace}
        </button>
        <button
          className="nav-button worded"
          {...labelTip(strings.operation.abortOperation(inProgress))}
          disabled={operating}
          onClick={() =>
            askRemote({
              kind:
                inProgress === 'rebase'
                  ? 'abortRebase'
                  : inProgress === 'cherry-pick'
                    ? 'abortCherryPick'
                    : 'abortRevert',
            })
          }
        >
          {strings.operation.abortFace}
        </button>
      </>
    ) : inProgress === 'merge' ? (
      <>
        <button
          className="nav-button worded"
          {...labelTip(strings.commit.open)}
          disabled={committing || operating}
          onClick={openCommit}
        >
          {strings.commit.commit}
        </button>
        <button
          className="nav-button worded"
          {...labelTip(strings.operation.abortOperation('merge'))}
          disabled={committing || operating}
          onClick={() => askRemote({ kind: 'abortMerge' })}
        >
          {strings.operation.abortFace}
        </button>
      </>
    ) : (
      <>
        <button
          className="nav-button worded"
          {...labelTip(strings.commit.open)}
          disabled={committing}
          onClick={openCommit}
        >
          {strings.commit.commit}
        </button>
        <button
          className="nav-button worded"
          {...labelTip(stashTip)}
          disabled={stashDisabled}
          onClick={openCreateStash}
        >
          {strings.stash.button}
        </button>
      </>
    );
  return (
    <Column
      focusName="files"
      resizer={<ColumnResizer index={1} />}
      start={start}
      actions={actions}
      status={
        <ColumnStatus loading={loading}>
          {filesStatus(hash, counted)}
        </ColumnStatus>
      }
      searching={
        filter !== undefined && (
          <FileFilterField
            query={filter.query}
            options={filter.options}
            found={keptFileRows(rows, selection)}
            input={input}
            onQuery={onFilter}
            onOptions={(options) => onFilter(filter.query, options)}
            onStep={(step) => {
              const next = steppedFileRow(rows, selection, step);
              if (next !== undefined) {
                select(next.path, next.area);
              }
            }}
            onLeave={toList}
            onClose={closeFilter}
          />
        )
      }
    >
      <RowRuler onLine={setLine} />
      {skeleton && rows.length === 0 && <SkeletonRows count={6} />}
      <VirtualRows
        key={root}
        placeKey={
          treeAwaited
            ? `${view}
tree`
            : view
        }
        initialOffset={keptScroll ?? 0}
        onScrolled={
          treeAwaited ? undefined : (offset) => keepFilesScroll(view, offset)
        }
        revealAtStart={keptScroll === undefined}
        scrolling={scrolling}
        wholeRows
        rows={listed}
        listRef={list}
        fixedRowHeight={line}
        renderRow={() => null}
        renderCanvas={(drawn) => (
          <>
            <FilesPointer
              list={list}
              hits={hits}
              lookOf={lookOf}
              onRow={onRow}
              onMenu={onMenu}
            />
            <FilesCanvas
              list={list}
              drawn={drawn}
              lookOf={lookOf}
              filter={words}
              hits={hits}
              line={line}
              active={filtersHere}
            />
          </>
        )}
        ancestorsOf={(index) => filesAncestors(rows, index)}
        treeItemOf={(index) => filesTreeItem(rows, index)}
        label={title}
        selectedKey={cursor}
        revealWith={filesReveal(
          rows,
          cursor,
          allPaths === undefined ? undefined : view,
        )}
        onKeyDown={onKeyDown}
      />
      {nothingFound ? (
        <div className="row empty">{strings.files.noMatches}</div>
      ) : (
        listsNothing({ files, staged, allPaths, loading }) &&
        noChanges && <div className="row empty">{noChanges}</div>
      )}
    </Column>
  );
}
