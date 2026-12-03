import type { KeyboardEventHandler, ReactNode } from 'react';

export function FloatingSearch({
  below = false,
  onKeyDown,
  children,
}: {
  below?: boolean;
  onKeyDown?: KeyboardEventHandler<HTMLDivElement>;
  children: ReactNode;
}) {
  return (
    <div
      className={below ? 'floating-search below' : 'floating-search'}
      onKeyDown={onKeyDown}
    >
      {children}
    </div>
  );
}
