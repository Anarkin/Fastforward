import { useEffect, useMemo, useRef, useState } from 'react';
import { closeLabel } from '../../../lib/page/closeLabel';
import { moveBetweenButtons } from '../../../lib/page/dialogButtons';
import { useDialogDrag } from '../../../lib/page/dialogDrag';
import { useDismiss } from '../../../lib/page/dismiss';
import { CloseIcon } from '../../../lib/page/icons';
import { useModalDialog } from '../../../lib/page/modalDialog';
import { NameLines, Words } from '../../../lib/page/name';
import { shortHash } from '../../../lib/shared/hashes';
import { strings } from '../../../lib/shared/strings';
import { maxRefName } from '../shared/protocol';
import { createBranchProblem, ignoresRefCase } from '../shared/refValidation';
import type { RefModal } from './refAsk';
import { useGit, useGitActions } from './store';

type StashBranchModal = Extract<RefModal, { readonly kind: 'stashBranch' }>;

export function StashBranchPopup({
  modal,
  platform,
}: {
  readonly modal: StashBranchModal;
  readonly platform: string | undefined;
}) {
  const repository = useGit((state) => state.tab.repository);
  const busy = useGit((state) => state.refBusy);
  const refError = useGit((state) => state.refError);
  const { closeRefModal, clearRefError, stashBranch } = useGitActions();
  const [name, setName] = useState('');
  const popup = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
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
        aria-label={strings.stashForm.branchTitle}
      >
        <div className="shortcuts-title" onPointerDown={drag.onPointerDown}>
          <span>{strings.stashForm.branchTitle}</span>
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
              stashBranch(trimmed, modal.stashName, modal.stashCommit);
            }
          }}
        >
          <NameLines
            lines={strings.stashForm.stashLines(
              modal.stashName,
              shortHash(modal.stashCommit),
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
