import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { followDrag } from '../../../lib/page/followDrag';
import { CloseIcon } from '../../../lib/page/icons';
import { usePixelRatio } from '../../../lib/page/imageSizes';
import { labelTip } from '../../../lib/page/tips';
import type { Size } from '../../../lib/shared/geometry';
import { clicked } from '../../../lib/shared/keymap';
import { strings } from '../../../lib/shared/strings';
import type { PaintObject } from '../shared/objects';
import { paintKeymap } from './keymap';
import { droppedIndex, gapAt } from './layerOrder';
import { drawBaseThumbnail, drawObjectThumbnail } from './layerThumbnail';
import { PaintPanel } from './panel';
import type { BaseImage } from './stageAssets';
import {
  currentTabArea,
  currentTabObjects,
  usePaint,
  usePaintActions,
} from './store';

const dragThresholdCssPx = 4;

const keepFocus = (event: React.MouseEvent<HTMLButtonElement>) =>
  event.preventDefault();

function layerName(object: PaintObject): string {
  const { layerNames } = strings.paint;
  switch (object.type) {
    case 'box':
      return object.borderWidth === 0 ? layerNames.text : layerNames.rectangle;
    case 'pencil':
      return layerNames.pencil;
    case 'image':
      return layerNames.image;
    case 'fill':
      return layerNames.fill;
    default:
      return object satisfies never;
  }
}

function Thumbnail({
  draw,
}: {
  readonly draw: (
    ctx: CanvasRenderingContext2D,
    tile: Size,
    pixelRatio: number,
  ) => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const pixelRatio = usePixelRatio();
  useLayoutEffect(() => {
    const element = canvas.current;
    const ctx = element?.getContext('2d');
    if (element === null || ctx === null || ctx === undefined) {
      return;
    }
    const shown = element.getBoundingClientRect();
    const width = Math.max(1, Math.round(shown.width * pixelRatio));
    const height = Math.max(1, Math.round(shown.height * pixelRatio));
    if (element.width !== width || element.height !== height) {
      element.width = width;
      element.height = height;
    }
    draw(ctx, { width, height }, pixelRatio);
  }, [draw, pixelRatio]);
  return (
    <span className="paint-layer-ground">
      <canvas className="paint-layer-thumbnail" ref={canvas} />
    </span>
  );
}

function ObjectThumbnail({
  object,
  asset,
}: {
  readonly object: PaintObject;
  readonly asset: HTMLImageElement | undefined;
}) {
  const draw = useCallback(
    (ctx: CanvasRenderingContext2D, tile: Size, pixelRatio: number) =>
      drawObjectThumbnail(ctx, object, tile, pixelRatio, () => asset),
    [object, asset],
  );
  return <Thumbnail draw={draw} />;
}

function BaseThumbnail({ image }: { readonly image: HTMLImageElement }) {
  const area = usePaint(currentTabArea);
  const draw = useCallback(
    (ctx: CanvasRenderingContext2D, tile: Size, pixelRatio: number) =>
      drawBaseThumbnail(ctx, image, area, tile, pixelRatio),
    [image, area],
  );
  return <Thumbnail draw={draw} />;
}

function middlesOf(list: Element): number[] {
  return Array.from(
    list.querySelectorAll('.paint-layer:not(.base)'),
    (tile) => {
      const { top, height } = tile.getBoundingClientRect();
      return top + height / 2;
    },
  );
}

export function PaintLayers({
  hasImage,
  base,
  assets,
  onFocusSurface,
}: {
  readonly hasImage: boolean;
  readonly base: BaseImage | undefined;
  readonly assets: ReadonlyMap<string, HTMLImageElement>;
  readonly onFocusSurface: () => void;
}) {
  const tab = usePaint((state) => state.tab);
  const objects = usePaint(currentTabObjects);
  const selectedId = usePaint((state) =>
    state.tab === undefined ? undefined : state.tabs.get(state.tab)?.selectedId,
  );
  const { selectObject, placeObject, deleteObject } = usePaintActions();
  const list = useRef<HTMLDivElement>(null);
  const activeTabRef = useRef(tab);
  const stopDrag = useRef<(() => void) | undefined>(undefined);
  const [dragged, setDragged] = useState<{
    readonly id: string;
    readonly gap: number | undefined;
  }>();

  useEffect(() => {
    activeTabRef.current = tab;
    stopDrag.current?.();
    stopDrag.current = undefined;
    setDragged(undefined);
  }, [tab]);

  useEffect(() => () => stopDrag.current?.(), []);

  useEffect(() => {
    if (selectedId !== undefined) {
      list.current
        ?.querySelector('.paint-layer.selected')
        ?.scrollIntoView({ block: 'nearest' });
    }
  }, [selectedId]);

  const startDragging = (
    event: React.PointerEvent<HTMLButtonElement>,
    id: string,
  ) => {
    const tiles = list.current;
    if (tiles === null || clicked(paintKeymap.act, event) === undefined) {
      return;
    }
    stopDrag.current?.();
    const dragTab = activeTabRef.current;
    const tile = event.currentTarget;
    const { clientY } = event;
    const from = objects.findIndex((each) => each.id === id);
    let dragging = false;
    let to: number | undefined;
    tile.setPointerCapture(event.pointerId);
    const stop = followDrag<PointerEvent>(
      tile,
      (move) => {
        if (!tile.isConnected || activeTabRef.current !== dragTab) {
          stop();
          stopDrag.current = undefined;
          setDragged(undefined);
          return;
        }
        dragging ||= Math.abs(move.clientY - clientY) >= dragThresholdCssPx;
        if (dragging) {
          const gap = gapAt(middlesOf(tiles), move.clientY);
          to = droppedIndex(objects.length, from, gap);
          setDragged({ id, gap: to === undefined ? undefined : gap });
        }
      },
      () => {
        if (stopDrag.current === stop) {
          stopDrag.current = undefined;
        }
        setDragged(undefined);
        if (
          to !== undefined &&
          tile.isConnected &&
          activeTabRef.current === dragTab
        ) {
          placeObject(id, to);
        }
      },
    );
    stopDrag.current = stop;
  };

  const shown = objects.toReversed();
  const dropAbove = (at: number) =>
    dragged?.gap === at ? ('above' as const) : undefined;
  return (
    <PaintPanel
      className="paint-layers"
      label={strings.paint.layersLabel}
      hasImage={hasImage}
      onFocusSurface={onFocusSurface}
    >
      {hasImage && (
        <div className="paint-layer-list" ref={list}>
          {shown.map((object, at) => {
            const selected = object.id === selectedId;
            return (
              <div
                key={object.id}
                className={`paint-layer${selected ? ' selected' : ''}${dragged?.id === object.id ? ' dragged' : ''}`}
                data-drop={dropAbove(at)}
              >
                <button
                  type="button"
                  className={`nav-button toggle paint-layer-button${selected ? ' active' : ''}`}
                  {...labelTip(layerName(object))}
                  aria-pressed={selected}
                  onMouseDown={keepFocus}
                  onPointerDown={(event) => startDragging(event, object.id)}
                  onClick={() => selectObject(object.id)}
                >
                  <ObjectThumbnail
                    object={object}
                    asset={
                      object.type === 'image'
                        ? assets.get(object.assetId)
                        : undefined
                    }
                  />
                </button>
                <button
                  type="button"
                  className="nav-button paint-layer-delete"
                  {...labelTip(strings.paint.deleteLayer)}
                  onMouseDown={keepFocus}
                  onClick={() => deleteObject(object.id)}
                >
                  <CloseIcon />
                </button>
              </div>
            );
          })}
          <div
            className="paint-layer base"
            data-drop={dropAbove(objects.length)}
          >
            <button
              type="button"
              className={`nav-button toggle paint-layer-button${selectedId === undefined ? ' active' : ''}`}
              {...labelTip(strings.paint.layerNames.base)}
              aria-pressed={selectedId === undefined}
              onMouseDown={keepFocus}
              onClick={() => selectObject(undefined)}
            >
              {base?.kind === 'loaded' && <BaseThumbnail image={base.img} />}
            </button>
          </div>
        </div>
      )}
    </PaintPanel>
  );
}
