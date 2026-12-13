import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { imageScrolled } from '../../../components/viewer/page/imageScroll';
import { hinted } from '../../../lib/page/chipTexts';
import { ColumnStatus } from '../../../lib/page/columnStatusLine';
import { followDrag } from '../../../lib/page/followDrag';
import { Words } from '../../../lib/page/name';
import { PathTitle } from '../../../lib/page/pathTitle';
import { useRestore } from '../../../lib/page/restore';
import { keyPressed } from '../../../lib/page/shortcuts';
import { labelTip, tip } from '../../../lib/page/tips';
import { Toolbar } from '../../../lib/page/toolbar';
import { focusBack, useFocusKeeper } from '../../../lib/page/viewFocus';
import { ZoomControl } from '../../../lib/page/zoomControl';
import { useZoomKeys, useZoomWheel } from '../../../lib/page/zoomKeys';
import type { Box } from '../../../lib/shared/geometry';
import { clicked } from '../../../lib/shared/keymap';
import { strings } from '../../../lib/shared/strings';
import { PathMenuButton } from '../../../shell/page/pathMenuButton';
import { paintedImageUrl } from '../shared/images';
import { BlankView } from './blankView';
import { fileLooks } from './fileLooks';
import { paintKeymap } from './keymap';
import { PaintLayers } from './layers';
import { PaintSidebar } from './sidebar';
import { PaintStage } from './stage';
import { useBaseImage, useLoadedAssets } from './stageAssets';
import {
  currentTabAssetKey,
  currentTabCanvasSize,
  isCurrentTabDirty,
  usePaint,
  usePaintActions,
} from './store';
import { useSurfaceZoom } from './zooming';

const overflows = (scroller: Element) =>
  scroller.scrollWidth > scroller.clientWidth ||
  scroller.scrollHeight > scroller.clientHeight;

export function Surface() {
  const tab = usePaint((state) => state.tab);
  const file = usePaint((state) => state.file) ?? '';
  const dirty = usePaint(isCurrentTabDirty);
  const realSize = usePaint((state) => state.realSize);
  const painting = usePaint((state) =>
    state.painting?.tab === state.tab ? state.painting : undefined,
  );
  const canvasSize = usePaint(currentTabCanvasSize);
  const [resizing, setResizing] = useState<Box>();
  const dimensions = resizing ?? canvasSize;
  const imageScale = usePaint((state) =>
    state.tab === undefined
      ? undefined
      : state.tabs.get(state.tab)?.imageZoom?.scale,
  );
  const selectedId = usePaint((state) =>
    state.tab === undefined ? undefined : state.tabs.get(state.tab)?.selectedId,
  );
  const {
    setRealSize,
    endEditText,
    selectObject,
    keepDimensions,
    keepImageZoom,
    keptView,
    keepView,
  } = usePaintActions();
  const section = useRef<HTMLElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const keeping = useRef(0);
  const focused = useRef(false);
  const back = useRef(tab === undefined ? undefined : keptView(tab).scroll);
  const image = useSurfaceZoom(section, tab);

  useEffect(() => {
    if (painting !== undefined && !focused.current) {
      focused.current = true;
      if (tab === undefined || keptView(tab).focus === undefined) {
        body.current?.focus();
      }
    }
  }, [painting, tab, keptView]);

  useEffect(() => {
    return () => {
      if (keeping.current !== 0) {
        cancelAnimationFrame(keeping.current);
        keeping.current = 0;
      }
    };
  }, []);

  useLayoutEffect(() => {
    if (!realSize && imageScale === undefined) {
      back.current = undefined;
    }
  }, [realSize, imageScale]);

  const centerImage = useCallback(() => {
    const scroller = body.current;
    const left = back.current;
    back.current = undefined;
    if (scroller && left !== undefined) {
      scroller.scrollTo({ top: left.top, left: left.left });
    } else if (scroller) {
      scroller.scrollLeft = (scroller.scrollWidth - scroller.clientWidth) / 2;
      scroller.scrollTop = (scroller.scrollHeight - scroller.clientHeight) / 2;
    }
  }, []);

  const focusSurface = useCallback(() => {
    body.current?.focus({ preventScroll: true });
  }, []);

  const hasImage =
    painting !== undefined &&
    painting.error === undefined &&
    painting.version !== undefined;

  const imageUrl =
    tab !== undefined && painting?.version !== undefined
      ? paintedImageUrl(tab, painting.version)
      : undefined;

  const base = useBaseImage(hasImage ? imageUrl : undefined);
  const assets = useLoadedAssets(tab ?? '', usePaint(currentTabAssetKey));
  useEffect(() => {
    if (tab !== undefined && base?.kind === 'loaded') {
      keepDimensions(tab, base.size);
    }
  }, [tab, base, keepDimensions]);

  const toggleRealSize = () => {
    if (!hasImage) {
      return;
    }
    image.resetZoom();
    setRealSize(!realSize);
  };

  useZoomKeys(image);
  useZoomWheel(section, (steps, event) => image.zoomBy(steps, event));
  useFocusKeeper(section, (focus) => {
    if (tab !== undefined) {
      keepView(tab, { focus });
    }
  });
  useRestore(
    tab === undefined ? undefined : keptView(tab).focus,
    () => painting !== undefined && section.current !== null,
    (focus) => section.current !== null && focusBack(section.current, focus),
    { key: tab },
  );

  const sizing = useMemo(
    () => ({
      vector: false,
      realSize,
      onRealSize: centerImage,
      scale: imageScale,
      onShown: (shown: number) => {
        if (tab !== undefined) {
          const scroller = body.current;
          keepImageZoom(tab, { shown });
          scroller?.toggleAttribute('data-pans', overflows(scroller));
        }
      },
    }),
    [realSize, centerImage, imageScale, tab, keepImageZoom],
  );

  const pan = (event: React.PointerEvent<HTMLDivElement>) => {
    const scroller = event.currentTarget;
    if (
      !hasImage ||
      clicked(paintKeymap.panImage, event) === undefined ||
      !(event.target instanceof Element) ||
      event.target.closest('.viewer-image') === null ||
      event.target.closest('.paint-text-input') !== null ||
      !overflows(scroller)
    ) {
      return;
    }
    event.preventDefault();
    scroller.focus({ preventScroll: true });
    scroller.setPointerCapture(event.pointerId);
    scroller.toggleAttribute('data-panning', true);
    const { clientX, clientY } = event;
    const { scrollLeft, scrollTop } = scroller;
    followDrag<PointerEvent>(
      scroller,
      (move) => {
        scroller.scrollLeft = scrollLeft + clientX - move.clientX;
        scroller.scrollTop = scrollTop + clientY - move.clientY;
      },
      () => scroller.toggleAttribute('data-panning', false),
    );
  };

  const handlePreviewPointerDown = (
    event: React.PointerEvent<HTMLDivElement>,
  ) => {
    const scroller = event.currentTarget;
    if (
      hasImage &&
      clicked(paintKeymap.act, event) !== undefined &&
      event.target instanceof Element &&
      event.target.closest('.paint-stage') === null
    ) {
      const rect = scroller.getBoundingClientRect();
      const onScrollbar =
        event.clientX - rect.left >= scroller.clientWidth ||
        event.clientY - rect.top >= scroller.clientHeight;
      if (!onScrollbar) {
        event.preventDefault();
        endEditText();
        selectObject(undefined);
        scroller.focus({ preventScroll: true });
      }
    }
    pan(event);
  };

  const chips =
    painting === undefined || painting.error !== undefined
      ? undefined
      : [
          ...(painting.size === undefined
            ? []
            : [
                hinted(
                  strings.common.fileSize(painting.size),
                  strings.common.sizeHint,
                ),
              ]),
          ...(dimensions === undefined
            ? []
            : [
                hinted(
                  strings.common.dimensions(
                    dimensions.width,
                    dimensions.height,
                  ),
                  strings.common.dimensionsHint,
                ),
              ]),
        ];

  return (
    <section
      className="column"
      ref={section}
      onKeyDown={(event) => {
        if (
          event.target instanceof HTMLTextAreaElement ||
          event.target instanceof HTMLInputElement
        ) {
          return;
        }
        if (hasImage && keyPressed(paintKeymap.realSize, event) !== undefined) {
          event.preventDefault();
          toggleRealSize();
        }
      }}
    >
      <header className="column-title">
        <Toolbar className="column-start">
          <button
            className={`nav-button toggle worded ${realSize ? 'active' : ''}`}
            {...labelTip(strings.viewer.realSize)}
            aria-pressed={realSize}
            disabled={!hasImage}
            onMouseDown={(event) => event.preventDefault()}
            onClick={toggleRealSize}
          >
            {strings.viewer.realSizeFace}
          </button>
        </Toolbar>
        <ColumnStatus loading={painting === undefined}>{chips}</ColumnStatus>
        <Toolbar className="column-actions">
          <ZoomControl zoom={image} />
          <PathMenuButton />
        </Toolbar>
      </header>
      <div className="path-row editor-path">
        <PathTitle path={file} file looks={fileLooks(painting?.hidden ?? [])} />
        {dirty && (
          <span
            className="editor-mark unsaved"
            {...tip(strings.editor.unsaved)}
          >
            {strings.symbols.unsaved}
          </span>
        )}
      </div>
      <div className="paint-workspace">
        <PaintSidebar hasImage={hasImage} onFocusSurface={focusSurface} />
        {painting === undefined ? (
          <BlankView />
        ) : (
          <div
            className="column-body viewer-preview"
            ref={body}
            tabIndex={0}
            data-column-focus=""
            onPointerDown={handlePreviewPointerDown}
            onScroll={(event) => {
              const scroller = event.currentTarget;
              if (tab === undefined || keeping.current !== 0) {
                return;
              }
              const frame = requestAnimationFrame(() => {
                if (keeping.current !== frame) {
                  return;
                }
                keeping.current = 0;
                if (!scroller.isConnected || body.current !== scroller) {
                  return;
                }
                if (back.current === undefined) {
                  keepView(tab, {
                    scroll: {
                      top: scroller.scrollTop,
                      left: scroller.scrollLeft,
                    },
                  });
                }
              });
              keeping.current = frame;
            }}
            onKeyDown={(event) => {
              const scroller = body.current;
              if (
                !hasImage ||
                scroller === null ||
                event.target instanceof HTMLTextAreaElement ||
                event.target instanceof HTMLInputElement
              ) {
                return;
              }
              if (
                selectedId !== undefined &&
                keyPressed(paintKeymap.nudgeObject, event) !== undefined
              ) {
                return;
              }
              const step =
                keyPressed(paintKeymap.scroll, event) ??
                keyPressed(paintKeymap.scrollSideways, event);
              if (step === undefined) {
                return;
              }
              event.preventDefault();
              const { top, left } = imageScrolled(scroller, step);
              scroller.scrollTo({ top, left });
            }}
          >
            {painting.error !== undefined ? (
              <div className="viewer-error">
                <Words>{painting.error}</Words>
              </div>
            ) : (
              tab !== undefined &&
              imageUrl !== undefined && (
                <div
                  className={`viewer-image${realSize || imageScale !== undefined ? ' real-size' : ''}`}
                >
                  <PaintStage
                    key={imageUrl}
                    tab={tab}
                    base={base}
                    assets={assets}
                    sizing={sizing}
                    resizing={resizing}
                    onResizing={setResizing}
                    onFocusSurface={focusSurface}
                  />
                </div>
              )
            )}
          </div>
        )}
        <PaintLayers
          hasImage={hasImage}
          base={base}
          assets={assets}
          onFocusSurface={focusSurface}
        />
      </div>
    </section>
  );
}
