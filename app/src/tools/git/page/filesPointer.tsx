import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { followDrag } from '../../../lib/page/followDrag';
import { TipAnchor } from '../../../lib/page/tipAnchor';
import { registerTipUnder } from '../../../lib/page/tips';
import { clicked, menuFromKeyboard, pressed } from '../../../lib/shared/keymap';
import { keymap } from '../../../lib/page/keymap';
import { strings } from '../../../lib/shared/strings';
import type { ChangeArea } from '../shared/protocol';
import { fileHitAt, type FileHit } from './fileHits';
import { fileTipAt } from './filesTips';
import {
  dragThresholdPx,
  dropTargetAt,
  edgeScrollStep,
  emptySpaceArea,
  needsFloatingDropZone,
  visibleDropAreas,
  type FilesDragPayload,
} from './filesDrag';
import type { FilesMenuPart } from './filesMenu';
import type { FileRowLook } from './fileRowLooks';
import type { FileClickMode } from './filesSelection';
import { gitKeymap } from './keymap';

interface FloatingZone {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
  readonly area: ChangeArea;
  readonly active: boolean;
}

interface ActiveDrag {
  readonly payload: FilesDragPayload;
  readonly x: number;
  readonly y: number;
  readonly zone: FloatingZone | undefined;
}

const dropZoneInset = 4;

const ghostOffset = 12;

function insideBox(
  x: number,
  y: number,
  box: {
    readonly left: number;
    readonly top: number;
    readonly width: number;
    readonly height: number;
  },
): boolean {
  return (
    x >= box.left &&
    x <= box.left + box.width &&
    y >= box.top &&
    y <= box.top + box.height
  );
}

function useFilesPointer({
  list,
  hits,
  line,
  cursor,
  lookOf,
  onRow,
  onToggleFolder,
  onMenu,
  dragScope,
  dragPayload,
  onDrop,
  onDropAreaChange,
}: {
  list: React.RefObject<HTMLElement | null>;
  hits: { current: readonly FileHit[] };
  line: number;
  cursor?: string | undefined;
  lookOf: (index: number) => FileRowLook | undefined;
  onRow: (index: number, mode?: FileClickMode) => void;
  onToggleFolder?: ((index: number) => void) | undefined;
  onMenu: (
    index: number | undefined,
    at: { readonly x: number; readonly y: number },
    part?: FilesMenuPart,
  ) => boolean;
  dragScope?: string | undefined;
  dragPayload?: ((index: number) => FilesDragPayload | undefined) | undefined;
  onDrop?: ((payload: FilesDragPayload) => void) | undefined;
  onDropAreaChange?: ((area: ChangeArea | undefined) => void) | undefined;
}) {
  const [drag, setDrag] = useState<ActiveDrag>();
  const suppressClick = useRef(false);
  const dragging = useRef(false);
  const tipAnchor = useRef<TipAnchor | undefined>(undefined);
  const cancelDrag = useRef<(() => void) | undefined>(undefined);
  const clearSuppress = useRef<(() => void) | undefined>(undefined);

  const areaOfIndex = useEffectEvent((index: number) => lookOf(index)?.area);
  const lineHeight = useEffectEvent(() => line);
  const dropPayload = useEffectEvent((payload: FilesDragPayload) =>
    onDrop?.(payload),
  );
  const reportDropArea = useEffectEvent((area: ChangeArea | undefined) =>
    onDropAreaChange?.(area),
  );

  useEffect(
    () => () => {
      cancelDrag.current?.();
      clearSuppress.current?.();
    },
    [],
  );

  useEffect(() => {
    if (dragScope === undefined) {
      cancelDrag.current?.();
      return undefined;
    }
    return () => {
      cancelDrag.current?.();
    };
  }, [dragScope]);

  const resetSuppressAfterClick = () => {
    clearSuppress.current?.();
    const timer = window.setTimeout(() => {
      clearSuppress.current = undefined;
      suppressClick.current = false;
    }, 0);
    clearSuppress.current = () => {
      window.clearTimeout(timer);
      clearSuppress.current = undefined;
    };
  };

  const resetSuppressOnRelease = () => {
    clearSuppress.current?.();
    const released = () => {
      window.removeEventListener('pointerup', released, true);
      window.removeEventListener('pointercancel', released, true);
      clearSuppress.current = undefined;
      resetSuppressAfterClick();
    };
    window.addEventListener('pointerup', released, true);
    window.addEventListener('pointercancel', released, true);
    clearSuppress.current = () => {
      window.removeEventListener('pointerup', released, true);
      window.removeEventListener('pointercancel', released, true);
      clearSuppress.current = undefined;
    };
  };

  const hitOf = (event: { clientX: number; clientY: number }) => {
    const element = list.current;
    if (element === null) {
      return undefined;
    }
    const box = element.getBoundingClientRect();
    return fileHitAt(
      hits.current,
      event.clientX - box.left - element.clientLeft,
      event.clientY - box.top - element.clientTop,
    );
  };

  const tipAt = useEffectEvent(
    (anchor: TipAnchor, x: number, y: number): Element | undefined => {
      const element = list.current;
      if (dragging.current || element === null) {
        anchor.clear();
        return undefined;
      }
      const found = fileTipAt({
        box: element.getBoundingClientRect(),
        clientLeft: element.clientLeft,
        clientTop: element.clientTop,
        x,
        y,
        hits: hits.current,
        lookOf,
      });
      if (found === undefined) {
        anchor.clear();
        return undefined;
      }
      return anchor.at(found.place, found.said, found.box);
    },
  );

  useEffect(() => {
    const element = list.current;
    if (element === null) {
      return undefined;
    }
    const anchor = new TipAnchor(element.ownerDocument);
    tipAnchor.current = anchor;
    const stopTips = registerTipUnder(element, (x, y) => tipAt(anchor, x, y));
    return () => {
      anchor.clear();
      if (tipAnchor.current === anchor) {
        tipAnchor.current = undefined;
      }
      stopTips();
    };
  }, [list]);

  const onClick = useEffectEvent((event: MouseEvent) => {
    if (suppressClick.current) {
      suppressClick.current = false;
      return;
    }
    const hit = hitOf(event);
    if (hit === undefined) {
      return;
    }
    if (hit.kind === 'twisty') {
      onToggleFolder?.(hit.row.index);
      return;
    }
    onRow(hit.row.index, clicked(gitKeymap.selectFiles, event));
  });

  const onDoubleClick = useEffectEvent((event: MouseEvent) => {
    if (suppressClick.current || clicked(keymap.drag, event) === undefined) {
      return;
    }
    const hit = hitOf(event);
    const look = hit && lookOf(hit.row.index);
    if (
      hit !== undefined &&
      hit.kind !== 'twisty' &&
      look?.kind === 'folder' &&
      look.changed
    ) {
      onToggleFolder?.(hit.row.index);
    }
  });

  const onPointerDown = useEffectEvent((event: PointerEvent) => {
    const hadDrag = cancelDrag.current !== undefined;
    cancelDrag.current?.();
    if (clicked(keymap.drag, event) === undefined) {
      return;
    }
    if (!hadDrag) {
      clearSuppress.current?.();
      suppressClick.current = false;
    }
    const element = list.current;
    const hit = hitOf(event);
    const payload = hit && dragPayload?.(hit.row.index);
    if (element === null || payload === undefined) {
      return;
    }
    const startX = event.clientX;
    const startY = event.clientY;
    let pointerX = startX;
    let pointerY = startY;
    let active = false;
    let cancelled = false;
    let currentDrop: ChangeArea | undefined;
    let reportedCanvasArea: ChangeArea | undefined;
    let overFloatingZone = false;
    let evaluatedScrollTop = element.scrollTop;
    let frame = 0;

    const evaluate = (
      clientX: number,
      clientY: number,
      showFeedback = true,
    ) => {
      evaluatedScrollTop = element.scrollTop;
      const box = element.getBoundingClientRect();
      const visibleAreas = visibleDropAreas(
        hits.current,
        element.clientHeight,
        areaOfIndex,
      );
      const showZone = needsFloatingDropZone(payload.targetArea, visibleAreas);
      const zoneHeight = lineHeight() + 2 * dropZoneInset;
      const zoneWidth = Math.max(0, element.clientWidth - 2 * dropZoneInset);
      const zoneBox =
        showZone && zoneWidth > 0
          ? {
              left: box.left + element.clientLeft + dropZoneInset,
              top:
                payload.targetArea === 'staged'
                  ? box.top + element.clientTop + dropZoneInset
                  : box.top +
                    element.clientTop +
                    element.clientHeight -
                    zoneHeight -
                    dropZoneInset,
              width: zoneWidth,
              height: zoneHeight,
            }
          : undefined;
      const overZone =
        zoneBox !== undefined && insideBox(clientX, clientY, zoneBox);
      overFloatingZone = overZone;
      const overHit = overZone ? undefined : hitOf({ clientX, clientY });
      let hoveredArea =
        overHit === undefined ? undefined : areaOfIndex(overHit.row.index);
      if (!overZone && overHit === undefined) {
        const lastRow = hits.current.reduce<FileHit | undefined>(
          (lowest, row) =>
            !row.pinned &&
            row.top < element.clientHeight &&
            (lowest === undefined ||
              row.top + row.height > lowest.top + lowest.height)
              ? row
              : lowest,
          undefined,
        );
        hoveredArea = emptySpaceArea(
          clientX - box.left - element.clientLeft,
          clientY - box.top - element.clientTop,
          element.clientWidth,
          element.clientHeight,
          lastRow === undefined ? undefined : lastRow.top + lastRow.height,
          lastRow === undefined ? undefined : areaOfIndex(lastRow.index),
        );
      }
      currentDrop = dropTargetAt(payload.targetArea, hoveredArea, overZone);
      if (!showFeedback) {
        return;
      }
      const canvasArea = overZone ? undefined : currentDrop;
      if (canvasArea !== reportedCanvasArea) {
        reportedCanvasArea = canvasArea;
        reportDropArea(canvasArea);
      }
      setDrag({
        payload,
        x: clientX,
        y: clientY,
        zone:
          zoneBox === undefined
            ? undefined
            : {
                ...zoneBox,
                area: payload.targetArea,
                active: overZone,
              },
      });
    };

    const tick = () => {
      if (!active || cancelled) {
        frame = 0;
        return;
      }
      if (element.scrollTop !== evaluatedScrollTop) {
        evaluate(pointerX, pointerY);
      }
      const box = element.getBoundingClientRect();
      const inX =
        pointerX >= box.left + element.clientLeft &&
        pointerX <= box.left + element.clientLeft + element.clientWidth;
      if (inX) {
        const step = edgeScrollStep(
          pointerY - (box.top + element.clientTop),
          element.clientHeight,
          overFloatingZone,
        );
        if (step !== 0) {
          const before = element.scrollTop;
          element.scrollTop = before + step;
          if (element.scrollTop !== before) {
            evaluate(pointerX, pointerY);
          }
        }
      }
      frame = window.requestAnimationFrame(tick);
    };

    const stopLoop = () => {
      if (frame !== 0) {
        window.cancelAnimationFrame(frame);
        frame = 0;
      }
    };

    let stopFollow: () => void = () => undefined;
    const onKeyDown = (keyEvent: KeyboardEvent) => {
      if (pressed(keymap.close, keyEvent, false) === true) {
        keyEvent.preventDefault();
        keyEvent.stopPropagation();
        cancelled = true;
        currentDrop = undefined;
        finish(false);
      }
    };
    const onBlur = () => {
      cancelled = true;
      currentDrop = undefined;
      finish(true);
    };
    const onScroll = () => {
      if (active && !cancelled) {
        evaluate(pointerX, pointerY);
      }
    };

    let finished = false;
    const finish = (pointerEnded: boolean) => {
      if (finished) {
        return;
      }
      finished = true;
      cancelDrag.current = undefined;
      stopFollow();
      stopLoop();
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('blur', onBlur);
      element.removeEventListener('scroll', onScroll);
      if (active) {
        if (!cancelled) {
          evaluate(pointerX, pointerY, false);
        }
        dragging.current = false;
        setDrag(undefined);
        if (reportedCanvasArea !== undefined) {
          reportedCanvasArea = undefined;
          reportDropArea(undefined);
        }
        if (pointerEnded) {
          resetSuppressAfterClick();
        } else {
          resetSuppressOnRelease();
        }
        if (!cancelled && currentDrop !== undefined) {
          dropPayload(payload);
        }
      }
    };
    cancelDrag.current = () => {
      cancelled = true;
      currentDrop = undefined;
      finish(false);
    };

    window.addEventListener('blur', onBlur);
    stopFollow = followDrag<PointerEvent>(
      window,
      (move) => {
        if (cancelled) {
          return;
        }
        pointerX = move.clientX;
        pointerY = move.clientY;
        if (!active) {
          if (
            Math.hypot(pointerX - startX, pointerY - startY) < dragThresholdPx
          ) {
            return;
          }
          active = true;
          dragging.current = true;
          suppressClick.current = true;
          tipAnchor.current?.clear();
          window.addEventListener('keydown', onKeyDown, true);
          element.addEventListener('scroll', onScroll);
          frame = window.requestAnimationFrame(tick);
        }
        evaluate(pointerX, pointerY);
      },
      (completed) => {
        if (!completed) {
          cancelled = true;
          currentDrop = undefined;
        }
        finish(true);
      },
    );
  });

  const onContextMenu = useEffectEvent((event: MouseEvent) => {
    if (menuFromKeyboard(event)) {
      const element = list.current;
      const box = element?.getBoundingClientRect();
      const selected =
        cursor === undefined
          ? hits.current.find((row) => lookOf(row.index)?.selected === true)
          : hits.current.find((row) => lookOf(row.index)?.key === cursor);
      const at =
        selected !== undefined && box !== undefined && element !== null
          ? {
              x: box.left + element.clientLeft + selected.nameLeft,
              y: box.top + element.clientTop + selected.top + selected.height,
            }
          : { x: box?.left ?? 0, y: box?.bottom ?? 0 };
      if (onMenu(selected?.index, at)) {
        event.preventDefault();
        event.stopPropagation();
      }
      return;
    }
    const hit = hitOf(event);
    if (hit === undefined) {
      return;
    }
    if (
      onMenu(
        hit.row.index,
        { x: event.clientX, y: event.clientY },
        hit.kind === 'part' ? hit.part : undefined,
      )
    ) {
      event.preventDefault();
      event.stopPropagation();
    }
  });

  useEffect(() => {
    const element = list.current;
    if (element === null) {
      return undefined;
    }
    const click = (event: MouseEvent) => onClick(event);
    const doubleClick = (event: MouseEvent) => onDoubleClick(event);
    const pointerDown = (event: PointerEvent) => onPointerDown(event);
    const menu = (event: MouseEvent) => onContextMenu(event);
    element.addEventListener('click', click);
    element.addEventListener('dblclick', doubleClick);
    element.addEventListener('pointerdown', pointerDown);
    element.addEventListener('contextmenu', menu);
    return () => {
      element.removeEventListener('click', click);
      element.removeEventListener('dblclick', doubleClick);
      element.removeEventListener('pointerdown', pointerDown);
      element.removeEventListener('contextmenu', menu);
    };
  }, [list]);

  return { drag };
}

export function FilesPointer({
  list,
  hits,
  line,
  cursor,
  lookOf,
  onRow,
  onToggleFolder,
  onMenu,
  dragScope,
  dragPayload,
  onDrop,
  onDropAreaChange,
}: {
  list: React.RefObject<HTMLElement | null>;
  hits: { current: readonly FileHit[] };
  line: number;
  cursor?: string | undefined;
  lookOf: (index: number) => FileRowLook | undefined;
  onRow: (index: number, mode?: FileClickMode) => void;
  onToggleFolder?: ((index: number) => void) | undefined;
  onMenu: (
    index: number | undefined,
    at: { readonly x: number; readonly y: number },
    part?: FilesMenuPart,
  ) => boolean;
  dragScope?: string | undefined;
  dragPayload?: ((index: number) => FilesDragPayload | undefined) | undefined;
  onDrop?: ((payload: FilesDragPayload) => void) | undefined;
  onDropAreaChange?: ((area: ChangeArea | undefined) => void) | undefined;
}) {
  const { drag } = useFilesPointer({
    list,
    hits,
    line,
    cursor,
    lookOf,
    onRow,
    onToggleFolder,
    onMenu,
    dragScope,
    dragPayload,
    onDrop,
    onDropAreaChange,
  });
  return (
    <>
      {drag?.zone && (
        <div
          className={`files-drop-zone${drag.zone.active ? ' active' : ''}`}
          data-drag-target={drag.zone.area}
          style={{
            left: drag.zone.left,
            top: drag.zone.top,
            width: drag.zone.width,
            height: drag.zone.height,
          }}
        >
          {drag.zone.area === 'staged'
            ? strings.files.dropToStage
            : strings.files.dropToUnstage}
        </div>
      )}
      {drag && (
        <div
          className="files-drag-ghost"
          style={{
            left: drag.x + ghostOffset,
            top: drag.y + ghostOffset,
          }}
        >
          {drag.payload.label}
        </div>
      )}
    </>
  );
}
