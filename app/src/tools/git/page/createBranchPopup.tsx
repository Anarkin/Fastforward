import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { closeLabel } from '../../../lib/page/closeLabel';
import { moveBetweenButtons } from '../../../lib/page/dialogButtons';
import { useDialogDrag } from '../../../lib/page/dialogDrag';
import { useDismiss } from '../../../lib/page/dismiss';
import { CloseIcon } from '../../../lib/page/icons';
import { useModalDialog } from '../../../lib/page/modalDialog';
import { NameLines, Words } from '../../../lib/page/name';
import { tip } from '../../../lib/page/tips';
import { shortHash } from '../../../lib/shared/hashes';
import { strings } from '../../../lib/shared/strings';
import { maxRefName } from '../shared/protocol';
import { createBranchProblem, ignoresRefCase } from '../shared/refValidation';
import type { RefModal } from './refAsk';
import { useGit, useGitActions } from './store';

type CreateBranchModal = Extract<RefModal, { readonly kind: 'createBranch' }>;

export function CreateBranchPopup({
  modal,
  platform,
}: {
  readonly modal: CreateBranchModal;
  readonly platform: string | undefined;
}) {
  const repository = useGit((state) => state.tab.repository);
  const busy = useGit((state) => state.refBusy);
  const refError = useGit((state) => state.refError);
  const { closeRefModal, clearRefError, createBranch } = useGitActions();
  const inProgress = repository?.inProgress;
  const blocked = inProgress !== undefined;
  const [name, setName] = useState('');
  const [checkout, setCheckout] = useState(true);
  const popup = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const ids = useId();
  useDismiss(popup, closeRefModal, { byKeyOnly: true });
  const dialog = useModalDialog(popup);
  const drag = useDialogDrag(popup);
  useEffect(() => {
    field.current?.focus();
  }, []);
  useEffect(() => {
    if (!busy && refError !== undefined) {
      field.current?.focus();
    }
  }, [busy, refError]);

  const existingBranches = useMemo(
    () =>
      (repository?.refs ?? [])
        .filter((ref) => ref.kind === 'branch')
        .map((ref) => ref.name),
    [repository?.refs],
  );
  const trimmed = name.trim();
  const problem = createBranchProblem(
    trimmed,
    existingBranches,
    ignoresRefCase(platform),
  );
  const shownProblem = refError ?? (trimmed !== '' ? problem : undefined);
  const willCheckout = !blocked && checkout;
  const ready = !busy && problem === undefined;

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
        aria-label={strings.refForm.createBranchTitle}
      >
        <div className="shortcuts-title" onPointerDown={drag.onPointerDown}>
          <span>{strings.refForm.createBranchTitle}</span>
          <button
            className="nav-button"
            {...closeLabel}
            onClick={closeRefModal}
          >
            <CloseIcon />
          </button>
        </div>
        <form
          className="confirm-body"
          onSubmit={(event) => {
            event.preventDefault();
            if (ready) {
              createBranch(trimmed, modal.commit, willCheckout);
            }
          }}
        >
          <NameLines
            lines={strings.refForm.fromLines(
              shortHash(modal.commit),
              modal.fromRef,
            )}
          >
            <span className="name-label prompt-label">
              {strings.refForm.name}
            </span>
            <input
              ref={field}
              className="prompt-input"
              aria-label={strings.refForm.name}
              value={name}
              maxLength={maxRefName}
              spellCheck={false}
              autoComplete="off"
              disabled={busy}
              onChange={(event) => {
                setName(event.target.value);
                clearRefError();
              }}
            />
          </NameLines>
          <label
            className={`ref-option ${blocked || busy ? 'disabled' : ''}`}
            htmlFor={`${ids}checkout`}
            {...(blocked
              ? tip(strings.refForm.checkoutBlockedByOperation(inProgress))
              : {})}
          >
            <input
              id={`${ids}checkout`}
              type="checkbox"
              checked={willCheckout}
              disabled={blocked || busy}
              onChange={(event) => {
                setCheckout(event.target.checked);
                clearRefError();
              }}
            />
            {strings.refForm.checkout}
          </label>
          {shownProblem !== undefined && (
            <div className="prompt-problem ref-problem" role="alert">
              <Words>{shownProblem}</Words>
            </div>
          )}
          <div className="confirm-buttons" onKeyDown={moveBetweenButtons}>
            <button
              type="button"
              className="confirm-button"
              onClick={closeRefModal}
            >
              {strings.confirm.cancel}
            </button>
            <button
              type="submit"
              className="confirm-button default"
              disabled={!ready}
            >
              {busy ? strings.refForm.creating : strings.refForm.create}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
