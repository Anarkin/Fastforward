import type { ReactNode } from 'react';
import { clicked } from '../../../lib/shared/keymap';
import { paintKeymap } from './keymap';
import { usePaintActions } from './store';

export function PaintPanel({
  className,
  label,
  hasImage,
  onFocusSurface,
  children,
}: {
  readonly className: string;
  readonly label: string;
  readonly hasImage: boolean;
  readonly onFocusSurface?: (() => void) | undefined;
  readonly children: ReactNode;
}) {
  const { endEditText, selectObject } = usePaintActions();
  return (
    <aside
      className={`paint-panel ${className}`}
      aria-label={label}
      onPointerDown={(event) => {
        if (
          !hasImage ||
          clicked(paintKeymap.act, event) === undefined ||
          (event.target instanceof Element &&
            event.target.closest('button') !== null)
        ) {
          return;
        }
        const panel = event.currentTarget;
        const rect = panel.getBoundingClientRect();
        if (
          event.clientX - rect.left >= panel.clientWidth ||
          event.clientY - rect.top >= panel.clientHeight
        ) {
          return;
        }
        event.preventDefault();
        endEditText();
        selectObject(undefined);
        onFocusSurface?.();
      }}
    >
      {children}
    </aside>
  );
}
