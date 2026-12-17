import { labelTip } from './tips';

export type StatusDotTone = 'warning' | 'error' | 'focus';

export function StatusDot({
  tone,
  label,
  className,
}: {
  tone: StatusDotTone;
  label?: string;
  className?: string;
}) {
  return (
    <span
      className={
        className === undefined
          ? `status-dot ${tone}`
          : `status-dot ${tone} ${className}`
      }
      {...(label !== undefined && {
        role: 'img',
        ...labelTip(label),
      })}
    />
  );
}
