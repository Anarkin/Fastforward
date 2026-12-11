import {
  type CSSProperties,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import {
  realSizeOf,
  scaledSize,
  usePixelRatio,
  type ImageSizing,
} from '../../../lib/page/imageSizes';
import type { Box, Size } from '../../../lib/shared/geometry';
import { maxImageSize } from '../../../lib/shared/images';
import { strings } from '../../../lib/shared/strings';
import type { BoxObject, PaintObject } from '../shared/objects';
import { renderObjects, renderSceneToBytes } from './render';
import { useCachedBlob, useLoadedAssets } from './stageAssets';
import { PaintStageOverlay } from './stageOverlay';
import {
  handleStageDoubleClick,
  handleStagePointerDown,
  handleStagePointerMove,
  type StageCursor,
  type StagePointerContext,
} from './stagePointers';
import { currentTabObjects, usePaint, usePaintActions } from './store';

export function PaintStage({
  tab,
  url,
  sizing,
  onFocusSurface,
}: {
  readonly tab: string;
  readonly url: string;
  readonly sizing: ImageSizing;
  readonly onFocusSurface: () => void;
}) {
  const cached = useCachedBlob(url);
  const pixelRatio = usePixelRatio();
  const tool = usePaint((state) => state.tool);
  const color = usePaint((state) => state.color);
  const strokeWidth = usePaint((state) => state.strokeWidth);
  const font = usePaint((state) => state.font);
  const fontSizeEm = usePaint((state) => state.fontSizeEm);
  const objects = usePaint(currentTabObjects);
  const selectedId = usePaint((state) => state.tabs.get(tab)?.selectedId);
  const editingTextId = usePaint((state) => state.tabs.get(tab)?.editingTextId);
  const {
    selectObject,
    beginEditText,
    endEditText,
    addObject,
    updateObjectLive,
    commitFromBase,
    updateEditingText,
    registerRenderer,
  } = usePaintActions();

  const [loaded, setLoaded] = useState<{
    readonly src: string;
    readonly img: HTMLImageElement;
    readonly size: Size;
  }>();
  const [broken, setBroken] = useState(false);
  const [frameSize, setFrameSize] = useState<Size>();
  const [draft, setDraft] = useState<PaintObject>();
  const [textDraftRect, setTextDraftRect] = useState<Box>();
  const hoverKey = `${tool}\n${editingTextId ?? ''}`;
  const [hover, setHover] = useState<{
    readonly cursor: StageCursor;
    readonly key: string;
  }>({ cursor: '', key: '' });
  const hoverCursor = hover.key === hoverKey ? hover.cursor : '';
  const setHoverCursor = (cursor: StageCursor) =>
    setHover({ cursor, key: hoverKey });

  const assetKey = [
    ...new Set(
      objects
        .filter((each) => each.type === 'image')
        .map((each) => each.assetId),
    ),
  ]
    .toSorted()
    .join('\n');
  const loadedAssets = useLoadedAssets(tab, assetKey);

  const frameRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const objectsRef = useRef(objects);
  const assetsRef = useRef(loadedAssets);

  useLayoutEffect(() => {
    objectsRef.current = objects;
  }, [objects]);

  useLayoutEffect(() => {
    assetsRef.current = loadedAssets;
  }, [loadedAssets]);

  const wasEditingRef = useRef(editingTextId !== undefined);
  useEffect(() => {
    const isEditing = editingTextId !== undefined;
    if (
      wasEditingRef.current &&
      !isEditing &&
      document.activeElement === document.body
    ) {
      onFocusSurface();
    }
    wasEditingRef.current = isEditing;
  }, [editingTextId, onFocusSurface]);

  const objectUrl = cached?.kind === 'loaded' ? cached.url : undefined;
  const activeLoaded =
    loaded !== undefined && loaded.src === objectUrl ? loaded : undefined;
  const size = activeLoaded?.size;

  const onLoadedSize = sizing.onLoadedSize;
  useEffect(() => {
    if (objectUrl === undefined) {
      return undefined;
    }
    let live = true;
    setBroken(false);
    const img = new Image();
    img.addEventListener(
      'load',
      () => {
        if (!live) {
          return;
        }
        const nextSize = { width: img.naturalWidth, height: img.naturalHeight };
        setLoaded({ src: objectUrl, img, size: nextSize });
        onLoadedSize?.(nextSize);
      },
      { once: true },
    );
    img.addEventListener(
      'error',
      () => {
        if (live) {
          setBroken(true);
        }
      },
      { once: true },
    );
    img.src = objectUrl;
    return () => {
      live = false;
    };
  }, [objectUrl, onLoadedSize]);

  useEffect(() => {
    if (activeLoaded === undefined) {
      return undefined;
    }
    return registerRenderer(tab, (mimeType, overrideObjects) =>
      renderSceneToBytes(
        activeLoaded.img,
        overrideObjects ?? objectsRef.current,
        mimeType,
        {
          tab,
          imageAsset: (assetId) => assetsRef.current.get(assetId),
        },
      ),
    );
  }, [tab, activeLoaded, registerRenderer]);

  const note =
    cached?.kind === 'tooLarge'
      ? strings.diff.imageTooLarge(maxImageSize / 1024 / 1024)
      : cached?.kind === 'failed' || broken
        ? strings.diff.imageFailed
        : undefined;
  const hasFrame = note === undefined;

  useLayoutEffect(() => {
    const frame = frameRef.current;
    if (!hasFrame || frame === null) {
      return undefined;
    }
    const host = frame.closest('.viewer-preview') ?? frame;
    const measure = () => {
      const rect = host.getBoundingClientRect();
      const width =
        rect.width > 0
          ? Math.floor(rect.width * pixelRatio) / pixelRatio
          : host.clientWidth;
      const height =
        rect.height > 0
          ? Math.floor(rect.height * pixelRatio) / pixelRatio
          : host.clientHeight;
      if (width > 0 && height > 0) {
        setFrameSize((prev) =>
          prev?.width === width && prev.height === height
            ? prev
            : { width, height },
        );
      }
    };
    measure();
    const Observer = frame.ownerDocument.defaultView?.ResizeObserver;
    if (Observer === undefined) {
      return undefined;
    }
    const observer = new Observer(measure);
    observer.observe(host);
    return () => observer.disconnect();
  }, [hasFrame, pixelRatio]);

  const real =
    size === undefined || size.width === 0
      ? undefined
      : realSizeOf(size, pixelRatio, sizing.vector);
  const scale = sizing.scale ?? (sizing.realSize ? 1 : undefined);
  const displaySize: Size | undefined = (() => {
    if (real === undefined) {
      return undefined;
    }
    if (scale !== undefined) {
      const scaled = scaledSize(real, scale, pixelRatio);
      return {
        width: Math.max(1, scaled.width),
        height: Math.max(1, scaled.height),
      };
    }
    if (
      frameSize !== undefined &&
      frameSize.width > 0 &&
      frameSize.height > 0
    ) {
      const fit = Math.min(
        1,
        frameSize.width / real.width,
        frameSize.height / real.height,
      );
      return {
        width: Math.max(1, real.width * fit),
        height: Math.max(1, real.height * fit),
      };
    }
    return real;
  })();

  const onShown = sizing.onShown;
  const shownWidth = displaySize?.width;
  const realWidth = real?.width;
  const frameWidth = frameSize?.width;
  const frameHeight = frameSize?.height;
  useLayoutEffect(() => {
    if (
      onShown !== undefined &&
      shownWidth !== undefined &&
      realWidth !== undefined &&
      realWidth > 0 &&
      (frameWidth === undefined || frameWidth > 0) &&
      (frameHeight === undefined || frameHeight > 0)
    ) {
      onShown(shownWidth / realWidth);
    }
  }, [onShown, shownWidth, realWidth, frameWidth, frameHeight]);

  const onRealSize = sizing.onRealSize;
  const scaledWidth = scale === undefined ? undefined : real?.width;
  const scaledHeight = scale === undefined ? undefined : real?.height;
  useLayoutEffect(() => {
    if (scaledWidth !== undefined && scaledHeight !== undefined) {
      onRealSize();
    }
  }, [scaledWidth, scaledHeight, onRealSize]);

  useLayoutEffect(() => {
    const canvas = canvasRef.current;
    if (canvas === null || activeLoaded === undefined) {
      return;
    }
    const ctx = canvas.getContext('2d');
    if (ctx === null) {
      return;
    }
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(activeLoaded.img, 0, 0);
    const drawnObjects = draft === undefined ? objects : [...objects, draft];
    renderObjects<HTMLImageElement>(ctx, drawnObjects, {
      ...(editingTextId !== undefined && { hiddenTextId: editingTextId }),
      imageAsset: (assetId) => loadedAssets.get(assetId),
    });
  }, [activeLoaded, objects, draft, editingTextId, loadedAssets]);

  const cssScale =
    size !== undefined &&
    size.width > 0 &&
    displaySize !== undefined &&
    displaySize.width > 0
      ? displaySize.width / size.width
      : 1;

  const selectedObject =
    selectedId === undefined
      ? undefined
      : objects.find((each) => each.id === selectedId);
  const editingBox =
    editingTextId === undefined
      ? undefined
      : objects.find(
          (each): each is BoxObject =>
            each.type === 'box' && each.id === editingTextId,
        );

  const activeCursor: StageCursor = (() => {
    if (hoverCursor !== '') {
      return hoverCursor;
    }
    if (tool === 'pencil' || tool === 'rectangle') {
      return 'crosshair';
    }
    if (tool === 'text') {
      return 'text';
    }
    return '';
  })();

  const pointerContext = (): StagePointerContext => ({
    tab,
    size,
    tool,
    color,
    strokeWidth,
    font,
    fontSizeEm,
    objects,
    currentObjects: () => objectsRef.current,
    selectedObject,
    editingTextId,
    stageElement: () => stageRef.current,
    canvasElement: () => canvasRef.current,
    setHoverCursor,
    setDraft,
    setTextDraftRect,
    selectObject,
    beginEditText,
    endEditText,
    addObject,
    updateObjectLive,
    commitFromBase,
    onFocusSurface,
  });

  const stageStyle: CSSProperties | undefined =
    displaySize === undefined
      ? undefined
      : {
          width: `${displaySize.width}px`,
          height: `${displaySize.height}px`,
        };

  return (
    <div className="image-pane">
      {note !== undefined ? (
        <div className="image-note">{note}</div>
      ) : (
        <div className="image-frame" ref={frameRef}>
          {activeLoaded !== undefined && size !== undefined && (
            <div
              className={`paint-stage${scale !== undefined ? ' real-size' : ''}`}
              ref={stageRef}
              style={stageStyle}
              data-cursor={activeCursor || undefined}
              onPointerMove={(event) =>
                handleStagePointerMove(event, pointerContext())
              }
              onPointerLeave={() => setHoverCursor('')}
              onPointerDown={(event) =>
                handleStagePointerDown(event, pointerContext())
              }
              onDoubleClick={(event) =>
                handleStageDoubleClick(event, pointerContext())
              }
            >
              <canvas
                ref={canvasRef}
                width={size.width}
                height={size.height}
                className={
                  scale === undefined
                    ? 'paint-canvas'
                    : !Number.isInteger(scale)
                      ? 'paint-canvas real-size'
                      : 'paint-canvas real-size device-pixels'
                }
              />
              <PaintStageOverlay
                cssScale={cssScale}
                textDraftRect={textDraftRect}
                selectedObject={selectedObject}
                editingBox={editingBox}
                onChangeText={updateEditingText}
                onEndEdit={() => {
                  endEditText();
                  onFocusSurface();
                }}
                onCommitBlur={endEditText}
              />
            </div>
          )}
        </div>
      )}
    </div>
  );
}
