import { useEffect, useId, useRef } from 'react';
import { closeLabel } from '../../../lib/page/closeLabel';
import { moveBetweenButtons } from '../../../lib/page/dialogButtons';
import { useDialogDrag } from '../../../lib/page/dialogDrag';
import { useDismiss } from '../../../lib/page/dismiss';
import { CloseIcon } from '../../../lib/page/icons';
import { keymap } from '../../../lib/page/keymap';
import { useModalDialog } from '../../../lib/page/modalDialog';
import { Words } from '../../../lib/page/name';
import { keyPressed } from '../../../lib/page/shortcuts';
import { tip } from '../../../lib/page/tips';
import { strings } from '../../../lib/shared/strings';
import { maxCommitMessage } from '../shared/protocol';
import {
  canSubmitCommit,
  commitTargetSummary,
  firstLineLength,
  firstLineLimit,
} from './commitDraft';
import { commitDraftOf } from './selectors';
import { useGit, useGitActions } from './store';

export function CommitPopup() {
  const draft = useGit(commitDraftOf);
  const info = useGit((state) => state.tab.commitInfo);
  const commitError = useGit((state) => state.tab.commitError);
  const committing = useGit((state) => state.tab.committing);
  const repository = useGit((state) => state.tab.repository);
  const stagedFiles = useGit((state) => state.tab.staged);
  const {
    closeCommit,
    setCommitMessage,
    setCommitAmend,
    setCommitNoVerify,
    submitCommit,
  } = useGitActions();
  const popup = useRef<HTMLDivElement>(null);
  const textarea = useRef<HTMLTextAreaElement>(null);
  const ids = useId();
  useDismiss(popup, closeCommit, { byKeyOnly: true });
  const dialog = useModalDialog(popup);
  const drag = useDialogDrag(popup);
  useEffect(() => {
    textarea.current?.focus();
  }, []);
  useEffect(() => {
    if (!committing && commitError !== undefined) {
      textarea.current?.focus();
    }
  }, [committing, commitError]);

  const summary = commitTargetSummary(info, {
    headCommit: repository?.headCommit,
    stagedCount: stagedFiles?.length ?? 0,
  });
  const ready = canSubmitCommit(draft, info, summary, committing);
  const tooLong = draft.text.length > maxCommitMessage;
  const shownError =
    commitError ??
    (tooLong ? strings.commit.messageTooLong(maxCommitMessage) : undefined);
  const firstLength = firstLineLength(draft.text);
  const overLimit = firstLength > firstLineLimit;
  const submitLabel = committing
    ? draft.amend
      ? strings.commit.amending
      : strings.commit.committing
    : draft.amend
      ? strings.commit.amend
      : strings.commit.commit;

  return (
    <div
      className="backdrop"
      onMouseDown={(event) =>
        event.target === event.currentTarget && event.preventDefault()
      }
    >
      <div
        className="shortcuts-popup commit-popup"
        ref={popup}
        {...dialog}
        style={drag.style}
        aria-label={strings.commit.title}
      >
        <div className="shortcuts-title" onPointerDown={drag.onPointerDown}>
          <span>{strings.commit.title}</span>
          <button className="nav-button" {...closeLabel} onClick={closeCommit}>
            <CloseIcon />
          </button>
        </div>
        <form
          className="confirm-body"
          onSubmit={(event) => {
            event.preventDefault();
            if (ready) {
              submitCommit();
            }
          }}
        >
          <textarea
            id={`${ids}message`}
            ref={textarea}
            className="prompt-input commit-message"
            aria-label={strings.commit.messageLabel}
            placeholder={strings.commit.placeholder}
            value={draft.text}
            maxLength={maxCommitMessage}
            disabled={committing}
            onChange={(event) => setCommitMessage(event.target.value)}
            onKeyDown={(event) => {
              if (keyPressed(keymap.submit, event)) {
                event.preventDefault();
                if (ready) {
                  submitCommit();
                }
              }
            }}
          />
          <div className="commit-meta">
            <div className="commit-options">
              <label
                className={`commit-option ${!summary.canAmend || committing ? 'disabled' : ''}`}
                htmlFor={`${ids}amend`}
                {...(summary.amendDisabledReason !== undefined
                  ? tip(summary.amendDisabledReason)
                  : {})}
              >
                <input
                  id={`${ids}amend`}
                  type="checkbox"
                  checked={draft.amend}
                  disabled={!summary.canAmend || committing}
                  onChange={(event) => setCommitAmend(event.target.checked)}
                />
                {strings.commit.amend}
              </label>
              <label
                className={`commit-option ${committing ? 'disabled' : ''}`}
                htmlFor={`${ids}no-verify`}
              >
                <input
                  id={`${ids}no-verify`}
                  type="checkbox"
                  checked={draft.noVerify}
                  disabled={committing}
                  onChange={(event) => setCommitNoVerify(event.target.checked)}
                />
                {strings.commit.withoutHooks}
              </label>
            </div>
            <span className={`commit-count ${overLimit ? 'over' : ''}`}>
              {strings.commit.firstLineCount(firstLength, firstLineLimit)}
            </span>
          </div>
          {shownError !== undefined && (
            <div className="prompt-problem commit-problem" role="alert">
              <Words>{shownError}</Words>
            </div>
          )}
          <div className="confirm-buttons" onKeyDown={moveBetweenButtons}>
            <button
              type="button"
              className="confirm-button"
              onClick={closeCommit}
            >
              {strings.confirm.cancel}
            </button>
            <button
              type="submit"
              className="confirm-button default"
              disabled={!ready}
              {...(summary.rebasing
                ? tip(strings.commit.rebasingPreventCommit)
                : summary.hasConflicts
                  ? tip(strings.commit.conflictsPreventCommit)
                  : {})}
            >
              {submitLabel}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
