import { ColumnStatus } from '../../../lib/page/columnStatusLine';
import { boardStatus } from './boardStatus';
import { useEffectEvent, useLayoutEffect, useRef } from 'react';
import { watchGpu } from '../../../components/cells/page/gpuDevice';
import { useCellTable } from '../../../lib/page/cellTable';
import { watchDevicePixels } from '../../../lib/page/devicePixels';
import { Words } from '../../../lib/page/name';
import { PathTitle } from '../../../lib/page/pathTitle';
import { labelTip, tip } from '../../../lib/page/tips';
import { wheeled } from '../../../lib/shared/keymap';
import { modalOpen } from '../../../lib/page/shortcuts';
import { strings } from '../../../lib/shared/strings';
import { useShell } from '../../../shell/page/store';
import type { Board } from '../shared/board';
import type { Point } from '../../../lib/shared/geometry';
import { boundsOf } from './boardScreen';
import {
  originOf as homeOriginOf,
  wheelMove,
  zoomedOrigin,
  type Origin,
} from './pan';
import { NodeColors } from './nodeColors';
import { canvasKeymap } from './keymap';
import { Panner } from './panner';
import {
  askingChangedShown,
  boardShown,
  coloringShown,
  errorShown,
  filesShown,
  scrollsShown,
  originShown,
  selectedShown,
  typingShown,
  unsavedShown,
} from './state';
import { useCanvas, useCanvasActions } from './store';
import { BoardSurface, probeRowClass, type Drawn } from './surface';
import { hoverFrom, paint } from './boardPaint';
import { useTypingSession } from './typingSession';
import { typesOneLine } from './typedTexts';
import { soughtOf } from './typing';
import { useTypedScroll } from './typedScroll';
import { useThumbDrag } from './thumbDrag';
import { useBoardTypingKeys } from './boardTypingKeys';
import { useBoardClipboard } from './boardClipboard';
import { useBoardKeys } from './boardKeys';
import { fontZoomed } from '../../../lib/page/zoom';
import { ZoomControl } from '../../../lib/page/zoomControl';
import { PathMenuButton } from '../../../shell/page/pathMenuButton';
import { Toolbar } from '../../../lib/page/toolbar';
import { useZoomKeys, useZoomWheel } from '../../../lib/page/zoomKeys';
import { useTabZoom } from '../../../shell/page/tabZoom';
import { useSignTips } from './signTipping';
import { useBoardFind } from './boardFind';
import { CanvasFindBar } from './findBar';
import { useBoardPointers, type LivePointers } from './boardPointers';

export function BoardView() {
  const tab = useCanvas((state) => state.tab);
  const file = useCanvas((state) => state.file);
  const error = useCanvas(errorShown);
  const board = useCanvas(boardShown);
  const unsaved = useCanvas(unsavedShown);
  const origin = useCanvas(originShown);
  const selected = useCanvas(selectedShown);
  const placing = useCanvas((state) => state.placing);
  const typing = useCanvas(typingShown);
  const titles = useCanvas((state) => state.titles);
  const files = useCanvas(filesShown);
  const scrolls = useCanvas(scrollsShown);
  const showGrid = useCanvas((state) => state.showGrid);
  const coloring = useCanvas((state) => coloringShown(state) !== undefined);
  const askingChanged = useCanvas(askingChangedShown);
  const zoom = useTabZoom(tab);
  const { fontSize } = zoom;
  const scrolling = useShell((state) => state.scrolling);
  const whitespace = useShell((state) => state.textView.showWhitespace);
  const occurrences = useShell((state) => state.textView.highlightOccurrences);
  const highlightSyntax = useShell((state) => state.textView.highlightSyntax);
  const { pan, panHome, originOf, typed, toggleGrid } = useCanvasActions();
  const table = useCellTable();
  const body = useRef<HTMLDivElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const probe = useRef<HTMLDivElement>(null);
  const unitProbe = useRef<HTMLDivElement>(null);
  const zoomAt = useRef<Point>(undefined);
  const paintedSize = useRef(fontSize);
  const surface = useRef<BoardSurface>(undefined);
  const drawn = useRef<Drawn>(undefined);
  const panner = useRef<Panner>(undefined);
  const colors = useRef<NodeColors>(undefined);
  const typedScroll = useTypedScroll(
    tab,
    board,
    typing,
    drawn,
    scrolling.wheelRows,
  );
  const keepScroll = useEffectEvent((painted: Board) =>
    typedScroll.keepScroll(painted),
  );
  const { scrolledTyped } = typedScroll;
  const { held, keyDown, keyUp, blurred } = useBoardTypingKeys(
    tab,
    board,
    typing,
    drawn,
    body,
  );
  const thumb = useThumbDrag(board, drawn);
  const finder = useBoardFind(tab, board, typing, drawn, panner, body);
  const { findMarks } = finder;
  const placeContext = useTypingSession(
    body,
    typing,
    (caret) => {
      if (tab !== undefined) {
        typed(tab, caret);
      }
    },
    typesOneLine(board, typing?.id),
  );

  const panned = useEffectEvent((to: Origin) => {
    if (tab !== undefined) {
      pan(tab, to);
    }
  });

  const shown = useEffectEvent(
    (): Origin | undefined =>
      (tab === undefined ? undefined : originOf(tab)) ?? drawn.current?.origin,
  );

  const settings = useEffectEvent(() => scrolling);

  const modalShown = useEffectEvent(
    () => coloring || askingChanged || modalOpen(),
  );

  useLayoutEffect(() => {
    const element = body.current;
    if (
      element !== null &&
      !modalShown() &&
      element.ownerDocument.activeElement?.closest('.floating-search') == null
    ) {
      element.focus({ preventScroll: true });
    }
  }, []);

  useLayoutEffect(() => {
    const made = new Panner({
      origin: shown,
      pan: panned,
      scrolling: settings,
    });
    panner.current = made;
    return () => {
      made.dispose();
      panner.current = undefined;
    };
  }, []);

  const repaint = (live: LivePointers) => {
    const element = body.current;
    if (board !== undefined && table !== undefined && element !== null) {
      drawn.current = paint(surface.current, {
        board,
        table,
        origin,
        selected,
        placing,
        preview: live.preview,
        ghostAt: live.ghostAt,
        unit: drawn.current?.unit,
        typing,
        hover: hoverFrom(placing, typing, live.pressing, live.lastAt),
        whitespace,
        showGrid,
        colors: highlightSyntax ? colors.current : undefined,
        titles,
        files,
        scrolls,
        sought:
          live.choosing === undefined
            ? soughtOf(typing, occurrences)
            : undefined,
        findMarks,
      });
      placeContext(
        board,
        drawn.current,
        typing,
        element.getBoundingClientRect(),
      );
    }
  };

  const pointers = useBoardPointers({
    tab,
    board,
    selected,
    placing,
    typing,
    files,
    scrolls,
    drawn,
    panner,
    held,
    repaint,
    thumb,
  });

  const livePointers = useEffectEvent(() => pointers.live());

  const redraw = useEffectEvent(() => {
    repaint(livePointers());
    if (board !== undefined) {
      keepScroll(board);
    }
  });

  useLayoutEffect(() => {
    const element = body.current;
    const hosting = host.current;
    const measuring = probe.current;
    const unitMeasuring = unitProbe.current;
    if (
      element === null ||
      hosting === null ||
      measuring === null ||
      unitMeasuring === null
    ) {
      return undefined;
    }
    const made = new BoardSurface(hosting, element, measuring, unitMeasuring);
    surface.current = made;
    let frame = 0;
    let disposed = false;
    const draw = () => {
      if (disposed) {
        return;
      }
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        frame = 0;
        if (!disposed) {
          redraw();
        }
      });
    };
    const nodeColors = new NodeColors(draw);
    colors.current = nodeColors;
    const observer = new ResizeObserver(draw);
    observer.observe(element);
    const scheme = matchMedia('(prefers-color-scheme: dark)');
    scheme.addEventListener('change', draw);
    const unwatchGpu = watchGpu(draw);
    const unwatchPixels = watchDevicePixels(draw);
    return () => {
      disposed = true;
      cancelAnimationFrame(frame);
      frame = 0;
      nodeColors.dispose();
      colors.current = undefined;
      observer.disconnect();
      scheme.removeEventListener('change', draw);
      unwatchGpu();
      unwatchPixels();
      made.dispose();
      surface.current = undefined;
    };
  }, []);

  useLayoutEffect(() => {
    const element = body.current;
    const before = paintedSize.current === fontSize ? undefined : drawn.current;
    paintedSize.current = fontSize;
    if (board !== undefined && table !== undefined && element !== null) {
      const live = livePointers();
      drawn.current = paint(surface.current, {
        board,
        table,
        origin,
        selected,
        placing,
        preview: live.preview,
        ghostAt: live.ghostAt,
        unit: drawn.current?.unit,
        typing,
        hover: hoverFrom(placing, typing, live.pressing, live.lastAt),
        whitespace,
        showGrid,
        colors: highlightSyntax ? colors.current : undefined,
        titles,
        files,
        scrolls,
        sought:
          live.choosing === undefined
            ? soughtOf(typing, occurrences)
            : undefined,
        findMarks,
      });
      placeContext(
        board,
        drawn.current,
        typing,
        element.getBoundingClientRect(),
      );
      keepScroll(board);
      if (before !== undefined && drawn.current !== undefined) {
        const { view, cell } = drawn.current;
        const at = zoomAt.current ?? { x: view.width / 2, y: view.height / 2 };
        zoomAt.current = undefined;
        panner.current?.holdAt(
          zoomedOrigin(before.origin, at, before.cell, cell),
        );
      }
      if (origin === undefined && drawn.current !== undefined) {
        if (panner.current !== undefined) {
          panner.current.holdAt(drawn.current.origin);
        } else {
          panned(drawn.current.origin);
        }
      }
    }
  }, [
    board,
    table,
    origin,
    selected,
    placing,
    typing,
    whitespace,
    highlightSyntax,
    showGrid,
    titles,
    files,
    scrolls,
    occurrences,
    findMarks,
    fontSize,
    placeContext,
  ]);

  const onWheel = useEffectEvent((event: WheelEvent) => {
    const across = wheeled(canvasKeymap.panAcross, event) !== undefined;
    const known = drawn.current;
    if (
      tab === undefined ||
      known === undefined ||
      (!across && wheeled(canvasKeymap.pan, event) === undefined)
    ) {
      return;
    }
    if (!across && scrolledTyped(tab, known, event)) {
      event.preventDefault();
      return;
    }
    event.preventDefault();
    const move = wheelMove(
      event,
      known.cell,
      known.view,
      scrolling.wheelRows,
      across,
    );
    if (move.notched) {
      panner.current?.glideBy(move.by);
    } else {
      panner.current?.holdBy(move.by);
    }
  });

  useLayoutEffect(() => {
    const element = body.current;
    if (element === null) {
      return undefined;
    }
    element.addEventListener('wheel', onWheel, { passive: false });
    return () => element.removeEventListener('wheel', onWheel);
  }, []);

  useZoomWheel(body, (steps, event) => {
    if (steps > 0 ? zoom.canZoomIn : zoom.canZoomOut) {
      const rect = body.current?.getBoundingClientRect();
      zoomAt.current = {
        x: event.clientX - (rect?.left ?? 0),
        y: event.clientY - (rect?.top ?? 0),
      };
      zoom.zoomBy(steps);
    }
  });
  const goHome = () => {
    if (tab === undefined) {
      return;
    }
    const known = drawn.current;
    if (board !== undefined && known !== undefined) {
      const home = homeOriginOf(boundsOf(board, known.unit));
      if (panner.current !== undefined) {
        panner.current.holdAt(home);
      } else {
        pan(tab, home);
      }
    } else {
      panner.current?.stop();
      panHome(tab);
    }
  };
  useZoomKeys(zoom, tab !== undefined && board !== undefined);
  useBoardKeys(pointers.startPlacing, finder.close, goHome);
  useSignTips(body, board, drawn, typing?.id);
  useBoardClipboard(body, drawn, pointers.lastAt);

  return (
    <section className="column board search-scope">
      <div className={probeRowClass} ref={unitProbe} aria-hidden="true" />
      <div className="path-row editor-path search-area">
        {file !== undefined && <PathTitle path={file} file />}
        {unsaved && (
          <span
            className="editor-mark unsaved"
            {...tip(strings.editor.unsaved)}
          >
            {strings.symbols.unsaved}
          </span>
        )}
      </div>
      <CanvasFindBar finder={finder} />
      <div
        className={`column-body board-body ${placing === undefined ? '' : 'placing'}`}
        ref={body}
        {...fontZoomed(zoom)}
        tabIndex={0}
        onPointerDown={pointers.press}
        onPointerMove={pointers.move}
        onPointerUp={pointers.letGo}
        onPointerCancel={pointers.cancel}
        onLostPointerCapture={pointers.cancel}
        onPointerLeave={pointers.left}
        onMouseDown={(event) => {
          event.preventDefault();
          if (event.detail >= 3) {
            pointers.chosenWhole(event, 'line');
          } else if (event.detail === 2) {
            pointers.chosenWhole(event, 'word');
          }
        }}
        onContextMenu={pointers.openMenu}
        onDragOver={(event) => {
          if (event.dataTransfer.types.includes('Files')) {
            event.preventDefault();
            event.dataTransfer.dropEffect = 'copy';
          }
        }}
        onDrop={pointers.dropped}
        onKeyDown={keyDown}
        onKeyUp={keyUp}
        onBlur={blurred}
      >
        <div className="board-host" ref={host} />
        <div className={probeRowClass} ref={probe} aria-hidden="true" />
        {error !== undefined && (
          <div className="board-error">
            <Words>{error}</Words>
          </div>
        )}
      </div>
      <header className="column-title">
        <Toolbar className="column-start">
          <button
            className={`nav-button toggle worded ${showGrid ? 'active' : ''}`}
            {...labelTip(strings.canvas.showGrid)}
            aria-pressed={showGrid}
            onMouseDown={(event) => event.preventDefault()}
            onClick={toggleGrid}
          >
            {strings.canvas.gridFace}
          </button>
        </Toolbar>
        <ColumnStatus loading={board === undefined && error === undefined}>
          {boardStatus(board)}
        </ColumnStatus>
        <Toolbar className="column-actions">
          <ZoomControl zoom={zoom} />
          <PathMenuButton />
        </Toolbar>
      </header>
    </section>
  );
}
