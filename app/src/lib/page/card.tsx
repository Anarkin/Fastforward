import { Fragment } from 'react';
import { CloseIcon, ErrorIcon } from './icons';
import { Words } from './name';
import { labelled, type TipRow } from './tips';
import type { Sentence } from '../shared/sentences';
import { strings } from '../shared/strings';

export function Card({
  kind,
  said,
  error = false,
  rows,
  className,
  onClose,
  ...rest
}: {
  readonly kind: 'notice' | 'tip';
  readonly said: Sentence;
  readonly error?: boolean;
  readonly rows?: readonly TipRow[] | undefined;
  readonly className?: string;
  readonly onClose?: () => void;
} & Omit<React.ComponentProps<'div'>, 'className' | 'children'>) {
  const detailed = rows !== undefined && rows.length > 0;
  return (
    <div
      {...rest}
      className={`card ${kind} ${error ? 'error' : 'info'}${detailed ? ' detailed' : ''}${className === undefined ? '' : ` ${className}`}`}
    >
      {error && <ErrorIcon />}
      <span className="card-message">
        <Words>{said}</Words>
      </span>
      {onClose && (
        <button
          className="card-close"
          {...labelled(strings.messages.dismiss)}
          onMouseDown={(event) => event.preventDefault()}
          onClick={onClose}
        >
          <CloseIcon />
        </button>
      )}
      {detailed && (
        <span className="card-details">
          {rows?.map(({ name, values }) => (
            <Fragment key={name}>
              <span className="card-row-name">{name}</span>
              <code className="card-row-values">{values}</code>
            </Fragment>
          ))}
        </span>
      )}
    </div>
  );
}
