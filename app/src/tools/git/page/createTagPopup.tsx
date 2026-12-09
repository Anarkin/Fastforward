import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { closeLabel } from '../../../lib/page/closeLabel';
import { moveBetweenButtons } from '../../../lib/page/dialogButtons';
import { useDialogDrag } from '../../../lib/page/dialogDrag';
import { useDismiss } from '../../../lib/page/dismiss';
import { CloseIcon } from '../../../lib/page/icons';
import { keymap } from '../../../lib/page/keymap';
import { useModalDialog } from '../../../lib/page/modalDialog';
import { NameLines, Words } from '../../../lib/page/name';
import { keyPressed } from '../../../lib/page/shortcuts';
import { shortHash } from '../../../lib/shared/hashes';
import { strings } from '../../../lib/shared/strings';
import { maxRefName, maxTagMessage } from '../shared/protocol';
import { createTagProblem, ignoresRefCase } from '../shared/refValidation';
import type { RefModal } from './refAsk';
import { useGit, useGitActions } from './store';

type CreateTagModal = Extract<RefModal, { readonly kind: 'createTag' }>;

export function CreateTagPopup({
  modal,
  platform,
}: {
  readonly modal: CreateTagModal;
  readonly platform: string | undefined;
}) {
  const repository = useGit((state) => state.tab.repository);
  const busy = useGit((state) => state.refBusy);
  const refError = useGit((state) => state.refError);
  const { closeRefModal, clearRefError, createTag } = useGitActions();
  const [name, setName] = useState('');
  const [message, setMessage] = useState('');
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

  const existingTags = useMemo(
    () =>
      (repository?.refs ?? [])
        .filter((ref) => ref.kind === 'tag')
        .map((ref) => ref.name),
    [repository?.refs],
  );
  const trimmed = name.trim();
  const problem = createTagProblem(
    trimmed,
    existingTags,
    ignoresRefCase(platform),
  );
  const shownProblem = refError ?? (trimmed !== '' ? problem : undefined);
  const ready = !busy && problem === undefined;
  const submit = () => {
    if (ready) {
      createTag(
        trimmed,
        modal.commit,
        message.trim() === '' ? undefined : message,
      );
    }
  };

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
        aria-label={strings.refForm.createTagTitle}
      >
        <div className="shortcuts-title" onPointerDown={drag.onPointerDown}>
          <span>{strings.refForm.createTagTitle}</span>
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
            submit();
          }}
        >
          <NameLines
            lines={strings.refForm.onLines(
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
          <div className="ref-field">
            <label htmlFor={`${ids}message`}>{strings.refForm.message}</label>
            <textarea
              id={`${ids}message`}
              className="prompt-input tag-message"
              aria-label={strings.refForm.message}
              placeholder={strings.refForm.messagePlaceholder}
              value={message}
              maxLength={maxTagMessage}
              disabled={busy}
              onChange={(event) => {
                setMessage(event.target.value);
                clearRefError();
              }}
              onKeyDown={(event) => {
                if (keyPressed(keymap.submit, event)) {
                  event.preventDefault();
                  submit();
                }
              }}
            />
          </div>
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
