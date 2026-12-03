export function StatusLine({
  children,
  announced = false,
  empty = false,
}: {
  children?: React.ReactNode;
  announced?: boolean;
  empty?: boolean;
}) {
  return (
    <span
      className={['column-status', ...(empty ? ['empty'] : [])].join(' ')}
      role={announced ? 'status' : undefined}
    >
      {children}
    </span>
  );
}
