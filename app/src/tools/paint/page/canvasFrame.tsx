import { useEffect } from 'react';
import { groundUnder } from '../../../components/cells/page/cellLook';
import { followDrag } from '../../../lib/page/followDrag';
import { hexOf } from '../../../lib/shared/cssColor';
import type { Box, Size } from '../../../lib/shared/geometry';
import { clicked } from '../../../lib/shared/keymap';
import { resizedArea } from '../shared/canvas';
import type { ResizeHandle } from '../shared/objects';
import { paintKeymap } from './keymap';
import { ResizeFrame } from './resizeFrame';
import { toImagePoint } from './stagePointers';
import { usePaintActions } from './store';

export function CanvasFrame({
  tab,
  size,
  imageSize,
  canvasElement,
  framed,
  active,
  resizing,
  onResizing,
  onFocusSurface,
}: {
  readonly tab: string;
  readonly size: Size;
  readonly imageSize: Size | undefined;
  readonly canvasElement: () => HTMLCanvasElement | null;
  readonly framed: (area: Box) => Box;
  readonly active: boolean;
  readonly resizing: Box | undefined;
  readonly onResizing: (area: Box | undefined) => void;
  readonly onFocusSurface: () => void;
}) {
  const { resizeCanvas } = usePaintActions();
  useEffect(() => () => onResizing(undefined), [onResizing]);

  const startResizing = (
    event: React.PointerEvent<HTMLDivElement>,
    handle: ResizeHandle,
  ) => {
    if (clicked(paintKeymap.act, event) === undefined) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    onFocusSurface();
    const grip = event.currentTarget;
    const start = toImagePoint(
      canvasElement(),
      size,
      event.clientX,
      event.clientY,
    );
    const ground = hexOf(groundUnder(grip.closest('.viewer-preview') ?? grip));
    grip.setPointerCapture(event.pointerId);
    let resized: Box | undefined;
    followDrag<PointerEvent>(
      grip,
      (move) => {
        const current = toImagePoint(
          canvasElement(),
          size,
          move.clientX,
          move.clientY,
        );
        if (start !== undefined && current !== undefined) {
          resized = resizedArea(
            size,
            handle,
            current.x - start.x,
            current.y - start.y,
            imageSize ?? size,
          );
          onResizing(resized);
        }
      },
      () => {
        onResizing(undefined);
        const shown = canvasElement();
        if (
          resized !== undefined &&
          grip.isConnected &&
          shown?.width === size.width &&
          shown.height === size.height
        ) {
          resizeCanvas(tab, resized, ground);
        }
      },
    );
  };

  return (
    <ResizeFrame
      className={`paint-canvas-frame${active ? '' : ' idle'}`}
      area={framed(resizing ?? { left: 0, top: 0, ...size })}
      onHandleDown={active ? startResizing : undefined}
    />
  );
}
