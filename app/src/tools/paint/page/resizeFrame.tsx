import type { Box } from '../../../lib/shared/geometry';
import { resizeHandles, type ResizeHandle } from '../shared/objects';

export function ResizeFrame({
  className,
  area,
  onHandleDown,
}: {
  readonly className: string;
  readonly area: Box;
  readonly onHandleDown?:
    | ((
        event: React.PointerEvent<HTMLDivElement>,
        handle: ResizeHandle,
      ) => void)
    | undefined;
}) {
  return (
    <div
      className={`paint-frame ${className}`}
      style={{
        left: `${area.left}px`,
        top: `${area.top}px`,
        width: `${area.width}px`,
        height: `${area.height}px`,
      }}
    >
      {onHandleDown !== undefined &&
        resizeHandles.map((handle) => (
          <div
            key={handle}
            className="paint-handle"
            data-handle={handle}
            onPointerDown={(event) => onHandleDown(event, handle)}
            onDoubleClick={(event) => event.stopPropagation()}
          />
        ))}
    </div>
  );
}
