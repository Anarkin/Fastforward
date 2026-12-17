import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useShell, useShellActions } from '../../../shell/page/store';
import { useBinding } from '../../../lib/page/shortcuts';
import { columnFocusAttribute } from '../../../lib/page/columnFocus';
import { gitKeymap } from './keymap';
import { diffSelection } from './diffSelection';
import { diffStagingItems } from './diffStaging';
import type { DiffContextHit } from '../../../components/diff/page/contextHit';
import { SlicedDiff } from '../../../components/diff/page/slicedDiff';
import { useTextViewSettings } from '../../../shell/page/textViewSettings';
import { Commits } from './commitList';
import { Files } from './filesColumn';
import {
  activeColumnOf,
  commitsShownOf,
  tabScopeOf,
  diffShownOf,
  fileFilterOf,
  languageKeyOf,
  layoutSelectionOf,
  openingOf,
} from './selectors';
import { useGit, useGitActions, useGitStore } from './store';
import { usePrefetchedColors } from '../../../components/diff/page/syntax';
import { changesShown } from './shownTab';
import { templateOf } from './columns';
import { columnsClass } from './columnsShown';
import {
  columnOf,
  columnOrder,
  columnStep,
  forwardedColumn,
  keyboardAmongColumns,
  keyboardDropped,
  shownColumns,
  type ColumnName,
} from './activeColumn';
import { noZoom } from '../../../lib/page/zoom';
import { useTabZoom } from '../../../shell/page/tabZoom';
import { NavButtons } from './navBar';
import { gitImageRoute } from '../shared/images';
import { focusBack, type KeptFocus } from '../../../lib/page/viewFocus';
import { useTabFocus } from './tabFocus';
import { VersionedPaths } from './versionedPaths';

const CommitColumn = memo(Commits);

const FileColumn = memo(Files);

const RepositoryDiff = memo(function RepositoryDiff() {
  const root = useGit((state) => state.tab.root);
  const hash = useGit((state) => state.tab.hash);
  const path = useGit((state) => state.tab.path);
  const paths = useGit((state) => state.tab.paths);
  const area = useGit((state) => state.tab.area);
  const loading = useGit((state) => state.tab.patchLoading || openingOf(state));
  const largeFiles = useGit((state) => state.tab.largeFiles);
  const largeFileDiffs = useGit((state) => state.tab.largeFileDiffs);
  const texts = useGit((state) => state.tab.texts);
  const allFiles = useGit((state) => changesShown(state.tab));
  const files = useMemo(() => {
    if (paths === undefined) {
      return allFiles;
    }
    const picked = new Set(paths);
    return allFiles.filter((file) => picked.has(file.path));
  }, [allFiles, paths]);
  const patch = useGit((state) => state.tab.patch);
  const leftOut = useGit((state) => state.tab.leftOut);
  const whitespaceOnly = useGit((state) => state.tab.whitespaceOnly);
  const sizes = useGit((state) =>
    state.tab.path === undefined ? undefined : state.tab.sizes,
  );
  const diffs = useGit((state) => state.tab.diffs);
  const refreshes = useGit((state) => state.tab.refreshes);
  const fileContent = useGit((state) => state.tab.fileContent);
  const tabSizes = useGit((state) => state.tab.tabSizes);
  const tabSizeOfPath = useMemo(
    () => (file: string) => tabSizes[file],
    [tabSizes],
  );
  const error = useGit((state) => state.tab.error);
  const filter = useGit(fileFilterOf);
  const languageKey = useGit((state) => languageKeyOf(state.tab));
  const textView = useTextViewSettings();
  const shown = useGit((state) =>
    shownColumns(
      commitsShownOf(state),
      layoutSelectionOf(state),
      diffShownOf(state),
    ).includes('diff'),
  );
  const tabZoom = useTabZoom(useShell((state) => state.active));
  const zoom = shown ? tabZoom : noZoom;
  const store = useGitStore();
  const entire = useGit((state) => state.showEntireFile);
  const findsHere = useGit((state) => activeColumnOf(state) === 'diff');
  const prefetchedPatch = useGit((state) => state.tab.prefetched?.patch);
  const prefetchedTexts = useGit((state) => state.tab.prefetched?.texts);
  const highlightSyntax = useShell((state) => state.textView.highlightSyntax);
  const { showMenu } = useShellActions();
  usePrefetchedColors(prefetchedPatch, prefetchedTexts, highlightSyntax);
  const { loadFileDiff, loadTexts, viewFile, stageLines, askDiscard } =
    useGitActions();
  const handleContextMenu = useCallback(
    (hit: DiffContextHit) => {
      const items = diffStagingItems(hit, {
        hash,
        area,
        entire,
        files,
        stageLines,
        askDiscard,
      });
      if (items === undefined) {
        return false;
      }
      showMenu({ x: hit.x, y: hit.y, items });
      return true;
    },
    [hash, area, entire, files, stageLines, askDiscard, showMenu],
  );
  const [findAsked, setFindAsked] = useState(0);
  const [viewAsked, setViewAsked] = useState(0);
  useBinding(
    gitKeymap.find,
    () => setFindAsked((count) => count + 1),
    findsHere,
  );
  useBinding(gitKeymap.viewFile, () => setViewAsked((count) => count + 1));
  const origin = useMemo(
    () =>
      root === undefined || hash === undefined
        ? undefined
        : {
            route: gitImageRoute,
            root,
            hash,
            ...(area === undefined ? {} : { area }),
            version: `${diffs}.${refreshes}`,
          },
    [root, hash, area, diffs, refreshes],
  );
  return (
    <SlicedDiff
      store={store}
      textView={textView}
      zoom={zoom}
      root={root}
      scope={tabScopeOf(root)}
      selection={diffSelection(root, hash, path, area, paths)}
      path={path}
      loading={loading}
      largeFiles={largeFiles}
      largeFileDiffs={largeFileDiffs}
      onLoadFile={loadFileDiff}
      texts={texts}
      onLoadTexts={loadTexts}
      onViewFile={viewFile}
      viewAsked={viewAsked}
      files={files}
      patch={patch}
      leftOut={leftOut}
      whitespaceOnly={whitespaceOnly}
      sizes={sizes}
      diffs={diffs}
      fileContent={fileContent}
      error={error}
      origin={origin}
      findAsked={findAsked}
      filter={filter}
      languageKey={languageKey}
      entire={entire}
      tabSizeOfPath={tabSizeOfPath}
      onContextMenu={handleContextMenu}
    />
  );
});

const commitNavigation = <NavButtons />;

export function RepositoryColumns() {
  const columnWidths = useGit((state) => state.columnWidths);
  const commitsShown = useGit(commitsShownOf);
  const activeColumn = useGit(activeColumnOf);
  const layoutSelection = useGit(layoutSelectionOf);
  const diffShown = useGit(diffShownOf);
  const root = useGit((state) => state.tab.root);
  const { activateColumn } = useGitActions();
  const commitColumnShown = commitsShown;
  const columnsContainer = useRef<HTMLDivElement>(null);
  const columnsTemplate = templateOf(columnWidths, [!commitColumnShown, false]);
  const focusColumn = useCallback(
    (column: ColumnName) => {
      const target = columnsContainer.current?.children[
        columnOrder.indexOf(column)
      ]?.querySelector<HTMLElement>(`[${columnFocusAttribute}]`);
      target?.focus();
      return target;
    },
    [columnsContainer],
  );
  useEffect(() => {
    const onFocusOut = ({ target }: FocusEvent) => {
      if (
        target instanceof Element &&
        columnsContainer.current?.contains(target)
      ) {
        queueMicrotask(() => {
          if (keyboardDropped(target, document.activeElement, document.body)) {
            focusColumn(activeColumn);
          }
        });
      }
    };
    document.addEventListener('focusout', onFocusOut);
    return () => document.removeEventListener('focusout', onFocusOut);
  }, [columnsContainer, focusColumn, activeColumn]);
  const shown = shownColumns(commitColumnShown, layoutSelection, diffShown);
  const activeShown = shown.includes(activeColumn);
  const focusPart = (kept: KeptFocus) => {
    const container = columnsContainer.current;
    const column = columnOrder.find((name) => name === kept.name);
    if (column === undefined) {
      return container !== null && focusBack(container, kept);
    }
    const target = shown.includes(column) ? focusColumn(column) : undefined;
    return target !== undefined && target === document.activeElement;
  };
  const pendingFocus = useTabFocus({
    container: columnsContainer,
    scope: root === undefined ? undefined : tabScopeOf(root),
    focusPart,
    fallback: () => {
      const [first] = shown;
      if (
        keyboardAmongColumns(
          document.activeElement,
          columnsContainer.current,
          document.body,
        )
      ) {
        focusColumn(activeShown ? activeColumn : first);
      }
    },
  });
  useEffect(() => {
    if (!activeShown && pendingFocus.current === undefined) {
      const [first] = shownColumns(
        commitColumnShown,
        layoutSelection,
        diffShown,
      );
      if (
        first &&
        keyboardAmongColumns(
          document.activeElement,
          columnsContainer.current,
          document.body,
        )
      ) {
        focusColumn(first);
      }
    }
  }, [
    activeShown,
    commitColumnShown,
    layoutSelection,
    diffShown,
    focusColumn,
    pendingFocus,
  ]);
  return (
    <div
      className={columnsClass(commitColumnShown, layoutSelection, diffShown)}
      ref={columnsContainer}
      style={{ gridTemplateColumns: columnsTemplate }}
      data-active-column={activeColumn}
      onFocus={(event) => {
        const column = columnOf(
          event.target instanceof Element ? event.target : null,
        );
        if (column) {
          activateColumn(column);
        }
      }}
      onKeyDown={(event) => {
        const target =
          event.target instanceof HTMLElement ? event.target : null;
        const forwarded = forwardedColumn(columnOf(target), event);
        if (forwarded) {
          event.preventDefault();
          focusColumn(forwarded)?.dispatchEvent(
            new KeyboardEvent('keydown', event.nativeEvent),
          );
          return;
        }
        const step = columnStep(
          event,
          shownColumns(commitColumnShown, layoutSelection, diffShown),
          columnOf(target) ?? activeColumn,
          target?.hasAttribute(columnFocusAttribute) ?? true,
        );
        if (step?.preventDefault) {
          event.preventDefault();
        }
        if (step?.next) {
          focusColumn(step.next);
        }
      }}
    >
      <CommitColumn navigation={commitNavigation} />
      <VersionedPaths>
        <FileColumn />
        <RepositoryDiff />
      </VersionedPaths>
    </div>
  );
}
