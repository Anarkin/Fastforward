import { tip } from '../../../lib/page/tips';
import {
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { type Side } from '../shared/sides';
import { menuTargetOf } from './fileMenu';
import { copiedText } from './copiedText';
import { fileMenuItems, type Copied } from '../../../lib/page/fileMenu';
import { type Row } from './listing';
import { goesInto } from './rowKeys';
import { filterStep, keptFiles, steppedFile } from './filterSteps';
import { PaneFilter } from './paneFilter';
import { searchFilter } from '../../../lib/shared/filter';
import { plainSearch } from '../../../lib/shared/searchOptions';
import { columnFocusOf } from '../../../lib/page/columnFocus';
import { useFocusKeeper } from '../../../lib/page/viewFocus';
import { clickPairs } from './clickPairs';
import { ColumnHeader } from './columnHeader';
import { readingKey } from './received';
import { shownColumns, shownRowsOf } from './shownRows';
import { filterOf } from './sideFilters';
import { useCommander, useCommanderActions } from './store';
import { useShell, useShellActions } from '../../../shell/page/store';
import { useFileDrop } from './dropping';
import { ShieldIcon } from '../../../lib/page/icons';
import { VirtualRows, type RowsDrawn } from '../../../lib/page/virtualRows';
import { strings } from '../../../lib/shared/strings';
import { PathTitle } from '../../../lib/page/pathTitle';
import { menuOfClick, paneKey, type PaneAct } from './paneKeys';
import { actOnPane } from './paneActs';
import { useTiles } from './paneTiles';
import { iconSourceOf, type PaneItemProps, type PaneLook } from './paneItem';
import { PaneCanvas } from './paneCanvas';
import { PanePointer } from './panePointer';
import { LineSight } from './lineSight';
import { PaneIcons, pageIconLoads } from './paneIcons';
import { lineLookOf, type LineLook, type LineState } from './lineLooks';
import { RowLooks } from './rowLooks';
import { lineBoxOf, locatedLine, locatedTile, tileBoxOf } from './linePlaces';
import { tileLookOf, type TileLook } from './tileLooks';
import { tileThumbnailUrl } from './paneTiles';
import { TileThumbnails } from './tileThumbnails';
import { thumbnails as thumbnailCache } from './thumbnailCache';
import { tileWidthOf } from './tiles';
import { tileCheckSize, tileCheckStart } from './lineCheck';
import { PathLooksContext } from '../../../lib/page/pathLooks';
import { PaneStatus } from './paneStatus';
import { BookmarkButton } from './bookmarkButton';
import { DriveButton } from './driveButton';
import { PathMenuButton } from '../../../shell/page/pathMenuButton';
import { Toolbar } from '../../../lib/page/toolbar';
import { goesOn } from './sideStatus';
import { folderLooks } from './headerLooks';
import { inFirstPart } from '../../../lib/page/pathLooks';
import { FloatingSearch } from '../../../lib/page/floatingSearch';
declare module 'react' {
  interface CSSProperties {
    readonly '--commander-extension'?: string;
    readonly '--commander-size'?: string;
    readonly '--commander-date'?: string;
  }
}

const noRow = () => null;

export function Pane({
  side,
  driveTrigger,
  bookmarkTrigger,
  resizer,
}: {
  side: Side;
  driveTrigger: React.Ref<HTMLButtonElement>;
  bookmarkTrigger: React.Ref<HTMLButtonElement>;
  resizer: React.ReactNode;
}) {
  const openDrives = () => {
    if (typeof driveTrigger === 'object' && driveTrigger !== null) {
      driveTrigger.current?.click();
    }
  };
  const tab = useCommander((state) => state.view.tab);
  const active = useCommander((state) => state.view.active === side);
  const paneShown = useCommander(
    (state) => state.view.panes[side] !== undefined,
  );
  const paneFolder = useCommander((state) => state.view.panes[side]?.folder);
  const archive = useCommander((state) => state.view.panes[side]?.archive);
  const hidden = useCommander((state) => state.view.panes[side]?.hidden);
  const marked = useCommander((state) => state.view.panes[side]?.marked);
  const selectedName = useCommander(
    (state) => state.view.panes[side]?.selected,
  );
  const inRepository = useCommander(
    (state) => state.view.panes[side]?.inRepository === true,
  );
  const elevated = useCommander(
    (state) => state.view.panes[side]?.elevated === true,
  );
  const parentShown = useCommander(
    (state) => state.view.panes[side]?.parent === true,
  );
  const restored = useCommander(
    (state) => state.view.panes[side]?.restored === true,
  );
  const flatShown = useCommander(
    (state) => state.view.panes[side]?.flat !== undefined,
  );
  const duplicatesShown = useCommander(
    (state) => state.view.panes[side]?.duplicates !== undefined,
  );
  const reading = useCommander((state) => goesOn(state.view.panes[side]));
  const told = useCommander((state) =>
    state.readingSides.has(readingKey(state.view.tab, side)),
  );
  const layout = useCommander((state) => state.view.layouts[side]);
  const columns = useCommander(shownColumns);
  const actions = useCommanderActions();
  const onSelect = (key: string) => actions.select(side, key);
  const onOpen = (name: string) => actions.open(side, name);
  const onActivate = () => actions.activate(side);
  const onShellMenu = (
    names: readonly string[],
    at: { readonly x: number; readonly y: number },
    extended: boolean,
  ) => actions.shellMenu(side, names, at, extended);
  const filter = useCommander((state) => filterOf(state, side));
  const { rows, starts } = useCommander((state) => shownRowsOf(state, side));
  const fileColors = useCommander((state) => state.view.fileColors);
  const dateFormat = useShell((state) => state.dateFormat);
  const setFilter = (query: string | undefined) =>
    actions.filterSide(side, query);
  const filtering = filter !== undefined;
  const query = filter?.query ?? '';
  const options = filter?.options ?? plainSearch;
  const matching = useMemo(
    () => searchFilter(query, options),
    [query, options],
  );
  const filterInput = useRef<HTMLInputElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const section = useRef<HTMLElement>(null);
  useFocusKeeper(section, (focus) =>
    actions.dispatch({ type: 'focus', focus }),
  );
  const [focusAsks, setFocusAsks] = useState({ count: 0, select: true });
  const [pairsClick] = useState(clickPairs);
  const list = useRef<HTMLDivElement | null>(null);
  const [line, setLine] = useState<number>();
  const [sight] = useState(() => new LineSight());
  const [icons] = useState(
    () => new PaneIcons(actions, () => sight.redraw(), pageIconLoads),
  );
  useEffect(() => {
    icons.revive();
    return () => icons.dispose();
  }, [icons]);
  const [tileThumbnails] = useState(
    () => new TileThumbnails(thumbnailCache, () => sight.redraw()),
  );
  useEffect(() => () => tileThumbnails.dispose(), [tileThumbnails]);
  const thumbnailSize = useCommander((state) => state.view.thumbnailSize);
  const pathLooks = useContext(PathLooksContext);
  const [lineLooks] = useState(() => new RowLooks<LineLook>());
  const [tileLooks] = useState(() => new RowLooks<TileLook>());

  const { showMenu, copyText } = useShellActions();
  const platform = useCommander((state) => state.view.platform);
  const gitMissing = useCommander((state) => state.view.gitMissing);
  const copyItems = (copied: Copied, names: readonly string[]) => {
    if (paneShown) {
      copyText(copiedText(copied, paneFolder ?? '', names, platform));
    }
  };
  useEffect(() => {
    if (focusAsks.count > 0) {
      filterInput.current?.focus();
      if (focusAsks.select) {
        filterInput.current?.select();
      }
    }
  }, [focusAsks]);
  const openFilter = () => {
    if (!filtering) {
      setFilter('');
    }
    setFocusAsks(({ count }) => ({ count: count + 1, select: true }));
  };
  const focusList = () => columnFocusOf(body.current)?.focus();
  const closeFilter = () => {
    focusList();
    setFilter(undefined);
  };
  const filterTo = (next: string) => setFilter(next);
  const scrolling = useShell((state) => state.scrolling);
  const listed = useMemo(
    () => ({
      count: rows.length,
      keyOf: (index: number) => rows[index].key,
      indexOf: (key: string) => rows.findIndex((row) => row.key === key),
    }),
    [rows],
  );
  const selectedIndex = listed.indexOf(selectedName ?? '');
  const openMenu = (
    key: string | undefined,
    at: { readonly x: number; readonly y: number },
  ) => {
    const target = menuTargetOf(rows, key, marked, inRepository);
    if (target === undefined) {
      return;
    }
    const inArchive = archive !== undefined;
    const items = fileMenuItems(
      target,
      {
        onFolder: (command, name) => actions.folderCommand(side, name, command),
        onEnterArchive: (name) => actions.enterArchive(side, name),
        onView: (name) => actions.viewFile(side, name),
        onCompare: actions.compare,
        onEdit: (name) => actions.editFile(side, name),
        onCanvas: (name) => actions.drawCanvas(side, name),
        onCopy: copyItems,
        onOpenWithSystem: (name) =>
          target.kind === 'file' && name !== undefined
            ? actions.open(side, name)
            : actions.folderCommand(side, name, 'openWithSystem'),
        onSystemMenu:
          platform === 'win32' && !inArchive
            ? (names) => onShellMenu(names, at, false)
            : undefined,
      },
      { inArchive, gitMissing },
    );
    if (items.length > 0) {
      showMenu({ x: at.x, y: at.y, items });
    }
  };
  const openFolderMenu = (event: React.MouseEvent) => {
    event.preventDefault();
    const at = { x: event.clientX, y: event.clientY };
    if (menuOfClick(event) === 'system') {
      onShellMenu([], at, true);
    } else {
      openMenu(undefined, at);
    }
  };

  const scrollKey = `${tab ?? ''} ${side} ${paneFolder ?? ''} ${layout}`;
  const keptScroll = actions.scrollOf(scrollKey);
  const { tiled, across, shownList, tileTextRow, fillScrolledTo, tileRows } =
    useTiles(body, side, rows, scrollKey);
  useEffect(() => {
    if (!tiled) {
      tileThumbnails.keep(new Set());
    }
  }, [tiled, tileThumbnails]);
  const tileWidth = tileWidthOf(thumbnailSize);
  const locate = (
    element: HTMLElement,
    at: { readonly x: number; readonly y: number },
  ) =>
    line === undefined
      ? undefined
      : tiled
        ? locatedTile(element, at, {
            height: line,
            width: tileWidth,
            across,
            count: rows.length,
            check: {
              left: tileCheckStart,
              top: tileCheckStart,
              size: tileCheckSize,
            },
          })
        : locatedLine(element, at, line, rows.length);
  const keyAt = (event: React.DragEvent): string | null => {
    const element = list.current;
    const at =
      element === null
        ? undefined
        : locate(element, { x: event.clientX, y: event.clientY });
    const row = at === undefined ? undefined : rows[at.index];
    return row !== undefined && (row.entry === undefined || row.entry.folder)
      ? row.key
      : null;
  };
  const { dropInto, onDragOver, onDragLeave, onDrop } = useFileDrop(
    side,
    keyAt,
  );
  const scrolledTo = (offset: number) => {
    actions.keepScroll(scrollKey, offset);
    fillScrolledTo(offset);
  };
  useLayoutEffect(() => {
    const focused = document.activeElement;
    if (
      tab !== undefined &&
      shownList !== undefined &&
      active &&
      (focused === null || focused === document.body)
    ) {
      columnFocusOf(body.current)?.focus();
    }
  }, [shownList, active, tab]);

  const menuOpener = useRef(openMenu);
  useLayoutEffect(() => {
    menuOpener.current = openMenu;
  });
  const onMenu = useCallback<typeof openMenu>(
    (key, at) => menuOpener.current(key, at),
    [],
  );
  const listKey =
    shownList === undefined ? undefined : `${shownList} ${tab ?? ''}`;
  const look = useMemo<PaneLook>(
    () => ({
      tab,
      folder: paneFolder,
      fileColors,
      gitMissing,
      dateFormat,
      filter: matching,
    }),
    [tab, paneFolder, fileColors, gitMissing, dateFormat, matching],
  );
  const itemOf = useCallback(
    (row: Row, index: number): PaneItemProps => ({
      side,
      row,
      index,
      look,
      pairsClick,
      onMenu,
    }),
    [side, look, pairsClick, onMenu],
  );

  useLayoutEffect(() => {
    const ruler = section.current?.querySelector(
      tiled
        ? '.commander-tile.commander-ruler'
        : '.commander-line.commander-ruler',
    );
    if (ruler === null || ruler === undefined) {
      return undefined;
    }
    const measure = () => {
      const height = ruler.getBoundingClientRect().height;
      if (height > 0) {
        setLine(height);
      }
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(ruler);
    return () => observer.disconnect();
  }, [tiled]);

  const stateOf = (row: Row): LineState => ({
    selected: row.key === selectedName,
    marked: marked?.has(row.key) === true,
    startsGroup: starts?.has(row.key) === true,
    dropTarget: row.key === dropInto,
  });
  const lineOf = (index: number) => {
    const row = rows[index];
    if (row === undefined) {
      return undefined;
    }
    const state = stateOf(row);
    return lineLooks.of(row, state, look, '', () =>
      lineLookOf(row, state, look),
    );
  };
  const sourceOf = (index: number) => {
    const row = rows[index];
    return row === undefined ? undefined : iconSourceOf(side, row, look);
  };
  const tileOf = (index: number) => {
    const row = rows[index];
    if (row === undefined) {
      return undefined;
    }
    const state = stateOf(row);
    const dotHides = pathLooks.dotHides();
    return tileLooks.of(row, state, look, String(dotHides), () =>
      tileLookOf(row, state, look, dotHides),
    );
  };
  const thumbnailOf = (index: number) => {
    const row = rows[index];
    const source = row === undefined ? undefined : sourceOf(index);
    return source === undefined || row?.entry === undefined
      ? undefined
      : tileThumbnailUrl(source, row.entry);
  };
  const renderList = (drawn: RowsDrawn) =>
    line !== undefined && (
      <>
        <PanePointer
          list={list}
          locate={locate}
          sight={sight}
          marksRepositories={!tiled}
          itemOf={(index) => {
            const row = rows[index];
            return row === undefined ? undefined : itemOf(row, index);
          }}
        />
        <PaneCanvas
          list={list}
          drawn={drawn}
          lineOf={lineOf}
          sourceOf={sourceOf}
          line={line}
          lookKey={[active, columns.extension, columns.size, columns.date].join(
            ' ',
          )}
          icons={icons}
          sight={sight}
          tiles={
            tiled
              ? {
                  across,
                  tileWidth,
                  thumbnailSize,
                  count: rows.length,
                  tileOf,
                  thumbnailOf,
                  thumbnails: tileThumbnails,
                  made: (index, made, pixelRatio) => {
                    const row = rows[index];
                    const source = sourceOf(index);
                    if (source !== undefined && row?.entry !== undefined) {
                      void actions.saveThumbnail(
                        source,
                        row.entry.size ?? 0,
                        row.entry.modified ?? 0,
                        thumbnailSize,
                        pixelRatio,
                        made,
                      );
                    }
                  },
                }
              : undefined
          }
        />
      </>
    );

  const act = (action: PaneAct) =>
    actOnPane(action, side, actions, {
      query,
      copyItems,
      openMenu: (key) => {
        const element = list.current;
        if (
          key !== undefined &&
          element !== null &&
          line !== undefined &&
          selectedIndex !== -1
        ) {
          const box = tiled
            ? tileBoxOf(element, selectedIndex, line, tileWidth, across)
            : lineBoxOf(element, selectedIndex, line);
          openMenu(key, { x: box.left, y: box.bottom });
          return;
        }
        const box = body.current?.getBoundingClientRect();
        if (box !== undefined) {
          openMenu(key, { x: box.left, y: box.top });
        }
      },
      openFilter,
      focusFilter: () =>
        setFocusAsks(({ count }) => ({ count: count + 1, select: false })),
    });

  return (
    <section
      ref={section}
      className={`column commander-pane search-scope${active ? '' : ' inactive'}`}
      aria-label={strings.commander.sides[side]}
      onPointerDown={onActivate}
      onFocus={onActivate}
      style={{
        '--commander-extension': String(columns.extension),
        '--commander-size': String(columns.size),
        '--commander-date': String(columns.date),
      }}
    >
      <div
        className="path-row commander-path"
        onContextMenu={openFolderMenu}
        onClick={(event) => {
          if (inFirstPart(event.currentTarget, event.target)) {
            openDrives();
          }
        }}
      >
        <PathTitle
          path={paneFolder ?? ''}
          looks={folderLooks(hidden ?? [], archive)}
          flat={flatShown}
          duplicates={duplicatesShown}
        />
        {elevated && (
          <span
            className="elevated-mark"
            {...tip(strings.commander.readAsAdministrator)}
          >
            <ShieldIcon />
          </span>
        )}
      </div>
      {!tiled && <ColumnHeader side={side} />}
      {tiled ? (
        <div
          className="row commander-row commander-tile commander-ruler"
          aria-hidden="true"
          style={{ width: tileWidth }}
        >
          <div
            className="commander-thumbnail"
            style={{ height: thumbnailSize }}
          />
          <div className="commander-tile-name" />
          <div className="commander-tile-size" />
          <div className="commander-tile-date" />
        </div>
      ) : (
        <div className="row commander-line commander-ruler" aria-hidden="true">
          <span className="commander-name" />
        </div>
      )}
      <div
        className={`column-body search-area${dropInto === null ? ' drop-target' : ''}`}
        ref={body}
        onContextMenu={openFolderMenu}
        onDragOver={onDragOver}
        onDragLeave={onDragLeave}
        onDrop={onDrop}
      >
        {shownList !== undefined && (
          <VirtualRows
            key={listKey}
            placeKey={scrollKey}
            initialOffset={keptScroll}
            revealAtStart={!restored || keptScroll === 0}
            onScrolled={scrolledTo}
            rows={tiled ? tileRows : listed}
            renderRow={noRow}
            renderCanvas={renderList}
            fixedRowHeight={line}
            listRef={list}
            selectedKey={selectedName}
            label={strings.commander.sides[side]}
            wholeRows
            wheelStep={tiled ? tileTextRow : undefined}
            notchRows={tiled ? 1 : undefined}
            overscan={tiled ? 2 : undefined}
            scrolling={scrolling}
            onKeyDown={(event, visible) => {
              const pressed = paneKey(event, {
                rows,
                selected: selectedName,
                selectedIndex,
                marked,
                filtering,
                reading: told || reading,
                parent: parentShown,
                tiled,
                across,
                visible,
                platform,
              });
              if (pressed === undefined) {
                return;
              }
              event.preventDefault();
              if (pressed.act !== undefined) {
                act(pressed.act);
              }
            }}
          />
        )}
      </div>
      {filtering && (
        <FloatingSearch>
          <PaneFilter
            side={side}
            query={query}
            options={options}
            found={keptFiles(rows, selectedName)}
            input={filterInput}
            onQuery={filterTo}
            onOptions={(chosen) => actions.filterSide(side, query, chosen)}
            onStep={(step) => {
              const next = steppedFile(rows, selectedName, step);
              if (next !== undefined) {
                onSelect(next);
              }
            }}
            onMove={(move) => {
              if (rows.length === 0) {
                return;
              }
              const rowHeight = line ?? 1;
              const page = Math.max(
                1,
                Math.floor((body.current?.clientHeight ?? 0) / rowHeight) - 1,
              );
              const next = filterStep(
                move,
                Math.max(0, selectedIndex),
                rows.length,
                page,
              );
              onSelect(rows[next].key);
            }}
            onLeave={() => {
              const row =
                selectedIndex === -1 ? undefined : rows[selectedIndex];
              focusList();
              if (row !== undefined && goesInto(row)) {
                onOpen(row.key);
              }
            }}
            onClose={closeFilter}
          />
        </FloatingSearch>
      )}
      <header className="column-title">
        <Toolbar className="column-start">
          <DriveButton
            side={side}
            trigger={driveTrigger}
            onChosen={focusList}
          />
          <BookmarkButton
            side={side}
            trigger={bookmarkTrigger}
            onChosen={focusList}
          />
        </Toolbar>
        <PaneStatus
          side={side}
          selected={selectedIndex === -1 ? undefined : rows[selectedIndex]}
        />
        {paneFolder !== undefined && (
          <Toolbar className="column-actions">
            <PathMenuButton path={archive ?? paneFolder} />
          </Toolbar>
        )}
      </header>
      {resizer}
    </section>
  );
}
