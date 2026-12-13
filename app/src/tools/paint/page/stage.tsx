import {
  type CSSProperties,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { snapOffset } from '../../../lib/page/devicePixels';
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
import { CanvasFrame } from './canvasFrame';
import { canvasFrameRoom, fittedSize, framedArea, viewSize } from './fitting';
import {
  drawBase,
  drawnPixels,
  renderObjects,
  renderSceneToBytes,
} from './render';
import type { BaseImage } from './stageAssets';
import { PaintStageOverlay } from './stageOverlay';
import {
  handleObjectResizeDown,
  handleStageDoubleClick,
  handleStagePointerDown,
  handleStagePointerMove,
  type StageCursor,
  type StagePointerContext,
} from './stagePointers';
import { currentTabObjects, usePaint, usePaintActions } from './store';

export function PaintStage({
  tab,
  base,
  assets,
  sizing,
  resizing,
  onResizing,
  onFocusSurface,
}: {
  readonly tab: string;
  readonly base: BaseImage | undefined;
  readonly assets: ReadonlyMap<string, HTMLImageElement>;
  readonly sizing: ImageSizing;
  readonly resizing: Box | undefined;
  readonly onResizing: (area: Box | undefined) => void;
  readonly onFocusSurface: () => void;
}) {
  const pixelRatio = usePixelRatio();
  const tool = usePaint((state) => state.tool);
  const text = usePaint((state) => state.text);
  const pencil = usePaint((state) => state.pencil);
  const rectangle = usePaint((state) => state.rectangle);
  const fill = usePaint((state) => state.fill);
  const objects = usePaint(currentTabObjects);
  const area = usePaint(
    (state) => state.tabs.get(tab)?.history?.present.canvas,
  );
  const selectedId = usePaint((state) => state.tabs.get(tab)?.selectedId);
  const editingTextId = usePaint((state) => state.tabs.get(tab)?.editingTextId);
  const {
    selectObject,
    beginEditText,
    endEditText,
    addObject,
    dragObject,
    commitFromBase,
    updateEditingText,
    registerRenderer,
  } = usePaintActions();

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

  const frameRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const objectsRef = useRef(objects);
  const assetsRef = useRef(assets);

  useLayoutEffect(() => {
    objectsRef.current = objects;
  }, [objects]);

  useLayoutEffect(() => {
    assetsRef.current = assets;
  }, [assets]);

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

  const image = base?.kind === 'loaded' ? base.img : undefined;
  const imageSize = base?.kind === 'loaded' ? base.size : undefined;
  const size: Size | undefined =
    imageSize === undefined ? undefined : (area ?? imageSize);

  useEffect(() => {
    if (image === undefined) {
      return undefined;
    }
    return registerRenderer(tab, (mimeType, scene) =>
      renderSceneToBytes(image, scene, mimeType, {
        tab,
        imageAsset: (assetId) => assetsRef.current.get(assetId),
      }),
    );
  }, [tab, image, registerRenderer]);

  const note =
    base?.kind === 'tooLarge'
      ? strings.diff.imageTooLarge(maxImageSize / 1024 / 1024)
      : base?.kind === 'failed'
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
      const { width, height } = viewSize(
        host.getBoundingClientRect(),
        pixelRatio,
      );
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
      return scaledSize(fittedSize(real, frameSize), 1, pixelRatio);
    }
    return real;
  })();

  const onShown = sizing.onShown;
  const shownWidth = displaySize?.width;
  const shownHeight = displaySize?.height;
  const realWidth = real?.width;
  const frameWidth = frameSize?.width;
  const frameHeight = frameSize?.height;
  useLayoutEffect(() => {
    if (
      onShown !== undefined &&
      shownWidth !== undefined &&
      shownHeight !== undefined &&
      realWidth !== undefined &&
      realWidth > 0 &&
      (frameWidth === undefined || frameWidth > 0) &&
      (frameHeight === undefined || frameHeight > 0)
    ) {
      onShown(shownWidth / realWidth);
    }
  }, [onShown, shownWidth, shownHeight, realWidth, frameWidth, frameHeight]);

  const onRealSize = sizing.onRealSize;
  const scaledWidth = scale === undefined ? undefined : imageSize?.width;
  const scaledHeight = scale === undefined ? undefined : imageSize?.height;
  useLayoutEffect(() => {
    if (scaledWidth !== undefined && scaledHeight !== undefined) {
      onRealSize();
    }
  }, [scaledWidth, scaledHeight, onRealSize]);

  useLayoutEffect(() => {
    const canvas = canvasRef.current;
    if (canvas === null || image === undefined) {
      return;
    }
    const ctx = canvas.getContext('2d');
    if (ctx === null) {
      return;
    }
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    drawBase<HTMLImageElement>(ctx, image, area);
    const drawnObjects = draft === undefined ? objects : [...objects, draft];
    renderObjects<HTMLImageElement>(ctx, drawnObjects, {
      ...(editingTextId !== undefined && { hiddenTextId: editingTextId }),
      imageAsset: (assetId) => assets.get(assetId),
    });
  }, [image, area, objects, draft, editingTextId, assets]);

  const cssScale =
    size !== undefined &&
    size.width > 0 &&
    displaySize !== undefined &&
    displaySize.width > 0
      ? displaySize.width / size.width
      : 1;

  const framed = (of: Box): Box =>
    size === undefined || displaySize === undefined
      ? of
      : framedArea(of, size, displaySize, pixelRatio);

  useLayoutEffect(() => {
    const stage = stageRef.current;
    if (
      stage === null ||
      shownWidth === undefined ||
      shownHeight === undefined ||
      frameWidth === undefined ||
      frameHeight === undefined
    ) {
      return;
    }
    stage.style.left = '0px';
    stage.style.top = '0px';
    const { left, top } = stage.getBoundingClientRect();
    stage.style.left = `${snapOffset(left, pixelRatio)}px`;
    stage.style.top = `${snapOffset(top, pixelRatio)}px`;
  }, [shownWidth, shownHeight, frameWidth, frameHeight, pixelRatio]);

  const originX = (area?.x ?? 0) * cssScale;
  const originY = (area?.y ?? 0) * cssScale;
  const originScale = size === undefined ? undefined : scale;
  const shownOriginRef = useRef({ originX, originY, originScale });
  useLayoutEffect(() => {
    const before = shownOriginRef.current;
    shownOriginRef.current = { originX, originY, originScale };
    const scroller = stageRef.current?.closest('.viewer-preview');
    if (
      scroller &&
      originScale !== undefined &&
      before.originScale === originScale
    ) {
      scroller.scrollLeft += originX - before.originX;
      scroller.scrollTop += originY - before.originY;
    }
  }, [originX, originY, originScale]);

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

  const pointerContext = (): StagePointerContext => ({
    tab,
    size,
    tool,
    text,
    pencil,
    rectangle,
    fill,
    objects,
    currentObjects: () => objectsRef.current,
    selectedObject,
    editingTextId,
    stageElement: () => stageRef.current,
    canvasElement: () => canvasRef.current,
    drawnScene: () =>
      image === undefined || size === undefined
        ? undefined
        : drawnPixels({ left: 0, top: 0, ...size }, (ctx) => {
            drawBase<HTMLImageElement>(ctx, image, area);
            renderObjects<HTMLImageElement>(ctx, objectsRef.current, {
              imageAsset: (assetId) => assets.get(assetId),
            });
          }),
    drawnApart: (of, box) =>
      drawnPixels(box, (ctx) =>
        renderObjects<HTMLImageElement>(ctx, of, {
          imageAsset: (assetId) => assets.get(assetId),
        }),
      ),
    setHoverCursor,
    setDraft,
    setTextDraftRect,
    selectObject,
    beginEditText,
    endEditText,
    addObject,
    dragObject,
    commitFromBase,
    onFocusSurface,
  });

  const stageStyle: CSSProperties | undefined =
    displaySize === undefined
      ? undefined
      : {
          width: `${displaySize.width}px`,
          height: `${displaySize.height}px`,
          margin: `${canvasFrameRoom}px`,
        };

  return (
    <div className="image-pane">
      {note !== undefined ? (
        <div className="image-note">{note}</div>
      ) : (
        <div className="image-frame" ref={frameRef}>
          {image !== undefined && size !== undefined && (
            <div
              className={`paint-stage${scale !== undefined ? ' real-size' : ''}`}
              ref={stageRef}
              style={stageStyle}
              data-cursor={hoverCursor || undefined}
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
              <CanvasFrame
                tab={tab}
                size={size}
                imageSize={imageSize}
                canvasElement={() => canvasRef.current}
                framed={framed}
                active={
                  selectedObject === undefined && editingBox === undefined
                }
                resizing={resizing}
                onResizing={onResizing}
                onFocusSurface={onFocusSurface}
              />
              <PaintStageOverlay
                cssScale={cssScale}
                framed={framed}
                textDraftRect={textDraftRect}
                selectedObject={selectedObject}
                editingBox={editingBox}
                onHandleDown={(event, handle) =>
                  handleObjectResizeDown(event, handle, pointerContext())
                }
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
