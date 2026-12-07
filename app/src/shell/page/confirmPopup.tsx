import { closeLabel } from '../../lib/page/closeLabel';
import { useLayoutEffect, useRef } from 'react';
import { strings } from '../../lib/shared/strings';
import type { Line } from '../../lib/shared/sentences';
import { useDismiss } from '../../lib/page/dismiss';
import { CloseIcon } from '../../lib/page/icons';
import { moveBetweenButtons } from '../../lib/page/dialogButtons';
import { useModalDialog } from '../../lib/page/modalDialog';
import { useDialogDrag } from '../../lib/page/dialogDrag';
import { NameLines } from '../../lib/page/name';
import { confirmation, type Confirming } from './confirming';

export function ConfirmPopup({
  title,
  message,
  lines = [],
  note,
  confirm,
  onConfirm,
  onCancel,
  cancel = strings.confirm.cancel,
  extra,
}: {
  title: string;
  message?: string;
  lines?: readonly Line[];
  note?: string;
  confirm: string;
  onConfirm: () => void;
  onCancel: () => void;
  cancel?: string | null;
  extra?: { readonly label: string; readonly onClick: () => void } | undefined;
}) {
  const popup = useRef<HTMLDivElement>(null);
  const confirming = useRef<HTMLButtonElement>(null);
  useDismiss(popup, onCancel, { byKeyOnly: true });
  const dialog = useModalDialog(popup);
  const drag = useDialogDrag(popup);
  useLayoutEffect(() => confirming.current?.focus(), []);
  return (
    <div
      className="backdrop"
      onMouseDown={(event) =>
        event.target === event.currentTarget && event.preventDefault()
      }
    >
      <div
        className="shortcuts-popup confirm-popup"
        ref={popup}
        {...dialog}
        style={drag.style}
        aria-label={title}
      >
        <div className="shortcuts-title" onPointerDown={drag.onPointerDown}>
          <span>{title}</span>
          <button className="nav-button" {...closeLabel} onClick={onCancel}>
            <CloseIcon />
          </button>
        </div>
        <div className="confirm-body">
          {(message !== undefined ||
            lines.length > 0 ||
            note !== undefined) && (
            <div className="confirm-question">
              {message !== undefined && <span>{message}</span>}
              {lines.length > 0 && <NameLines lines={lines} />}
              {note !== undefined && <span>{note}</span>}
            </div>
          )}
          <div className="confirm-buttons" onKeyDown={moveBetweenButtons}>
            {cancel !== null && (
              <button className="confirm-button" onClick={onCancel}>
                {cancel}
              </button>
            )}
            {extra && (
              <button className="confirm-button" onClick={extra.onClick}>
                {extra.label}
              </button>
            )}
            <button
              className="confirm-button default"
              ref={confirming}
              onClick={onConfirm}
            >
              {confirm}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export function ShellConfirm({
  confirming,
  onConfirm,
  onDontSave,
  onCancel,
}: {
  readonly confirming: Confirming;
  readonly onConfirm: () => void;
  readonly onDontSave: () => void;
  readonly onCancel: () => void;
}) {
  const { dontSave, ...asked } = confirmation(confirming);
  return (
    <ConfirmPopup
      {...asked}
      onConfirm={onConfirm}
      onCancel={onCancel}
      {...(dontSave === true && {
        extra: { label: strings.confirm.dontSave, onClick: onDontSave },
      })}
    />
  );
}
