export function StatusLine({
  children,
  font,
  announced = false,
  empty = false,
}: {
  children?: React.ReactNode;
  font: 'monospace' | 'proportional';
  announced?: boolean;
  empty?: boolean;
}) {
  return (
    <span
      className={[
        'column-status',
        ...(font === 'monospace' ? ['monospace'] : []),
        ...(empty ? ['empty'] : []),
      ].join(' ')}
      role={announced ? 'status' : undefined}
    >
      {children}
    </span>
  );
}
