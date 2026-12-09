import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { closeLabel } from '../../../lib/page/closeLabel';
import { moveBetweenButtons } from '../../../lib/page/dialogButtons';
import { useDialogDrag } from '../../../lib/page/dialogDrag';
import { useDismiss } from '../../../lib/page/dismiss';
import { CloseIcon } from '../../../lib/page/icons';
import { useModalDialog } from '../../../lib/page/modalDialog';
import { Words } from '../../../lib/page/name';
import { tip } from '../../../lib/page/tips';
import { shortHash } from '../../../lib/shared/hashes';
import { strings } from '../../../lib/shared/strings';
import { maxStashMessage, type StashMode } from '../shared/protocol';
import { useGit, useGitActions } from './store';

export function StashPopup() {
  const repository = useGit((state) => state.tab.repository);
  const files = useGit((state) => state.tab.files);
  const staged = useGit((state) => state.tab.staged);
  const busy = useGit((state) => state.refBusy);
  const refError = useGit((state) => state.refError);
  const { closeRefModal, clearRefError, createStash } = useGitActions();
  const [message, setMessage] = useState('');
  const [mode, setMode] = useState<StashMode>('all');
  const [includeUntracked, setIncludeUntracked] = useState(true);
  const [keepIndex, setKeepIndex] = useState(false);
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

  const headCommit = repository?.headCommit;
  const inProgress = repository?.inProgress;
  const target =
    headCommit === undefined
      ? { kind: 'unborn' as const }
      : repository?.head !== undefined
        ? { kind: 'branch' as const, name: repository.head }
        : { kind: 'detached' as const, hash: shortHash(headCommit) };
  const stagedCount = staged?.length ?? 0;
  const untrackedCount = useMemo(
    () => files.filter((file) => file.status === 'U').length,
    [files],
  );
  const hasTrackedChanges = useMemo(
    () => stagedCount > 0 || files.some((file) => file.status !== 'U'),
    [files, stagedCount],
  );
  const changedCount = useMemo(
    () =>
      new Set([
        ...files.map((file) => file.path),
        ...(staged ?? []).map((file) => file.path),
      ]).size,
    [files, staged],
  );
  const hasConflicts = useMemo(
    () => files.some((file) => file.conflict === true),
    [files],
  );
  const effectiveIncludeUntracked = mode === 'all' && includeUntracked;
  const effectiveKeepIndex = mode === 'all' && stagedCount > 0 && keepIndex;
  const problem =
    headCommit === undefined
      ? strings.stash.unbornHead
      : inProgress !== undefined
        ? strings.stash.operationPreventsStash(inProgress)
        : hasConflicts
          ? strings.stash.conflictsPreventStash
          : mode === 'staged' && stagedCount === 0
            ? strings.stash.noStagedChanges
            : mode === 'all' &&
                (effectiveIncludeUntracked
                  ? changedCount === 0
                  : !hasTrackedChanges)
              ? strings.stash.nothingToStash
              : undefined;
  const shownProblem = refError ?? problem;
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
        aria-label={strings.stash.title}
      >
        <div className="shortcuts-title" onPointerDown={drag.onPointerDown}>
          <span>{strings.stash.title}</span>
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
              const trimmed = message.trim();
              createStash({
                mode,
                ...(trimmed !== '' && { message: trimmed }),
                includeUntracked: effectiveIncludeUntracked,
                keepIndex: effectiveKeepIndex,
              });
            }
          }}
        >
          <div>
            <Words>
              {strings.stash.summary(target, changedCount, untrackedCount)}
            </Words>
          </div>
          <div className="ref-field">
            <label htmlFor={`${ids}message`}>{strings.stash.message}</label>
            <input
              id={`${ids}message`}
              ref={field}
              className="prompt-input"
              placeholder={strings.stash.placeholder}
              value={message}
              maxLength={maxStashMessage}
              autoComplete="off"
              disabled={busy}
              onChange={(event) => {
                setMessage(event.target.value);
                clearRefError();
              }}
            />
          </div>
          <div className="ref-checks">
            <label
              className={`ref-option ${busy ? 'disabled' : ''}`}
              htmlFor={`${ids}all`}
            >
              <input
                id={`${ids}all`}
                type="radio"
                name={`${ids}mode`}
                checked={mode === 'all'}
                disabled={busy}
                onChange={() => {
                  setMode('all');
                  clearRefError();
                }}
              />
              {strings.stash.allChanges}
            </label>
            <label
              className={`ref-option ${stagedCount === 0 || busy ? 'disabled' : ''}`}
              htmlFor={`${ids}staged`}
              {...(stagedCount === 0 ? tip(strings.stash.noStagedChanges) : {})}
            >
              <input
                id={`${ids}staged`}
                type="radio"
                name={`${ids}mode`}
                checked={mode === 'staged'}
                disabled={stagedCount === 0 || busy}
                onChange={() => {
                  setMode('staged');
                  clearRefError();
                }}
              />
              {strings.stash.stagedOnly}
            </label>
          </div>
          <div className="ref-checks">
            <label
              className={`ref-option ${mode === 'staged' || busy ? 'disabled' : ''}`}
              htmlFor={`${ids}untracked`}
            >
              <input
                id={`${ids}untracked`}
                type="checkbox"
                checked={effectiveIncludeUntracked}
                disabled={mode === 'staged' || busy}
                onChange={(event) => {
                  setIncludeUntracked(event.target.checked);
                  clearRefError();
                }}
              />
              {strings.stash.includeUntracked}
            </label>
            <label
              className={`ref-option ${mode === 'staged' || stagedCount === 0 || busy ? 'disabled' : ''}`}
              htmlFor={`${ids}keep`}
              {...(mode === 'all' && stagedCount === 0
                ? tip(strings.stash.noStagedChanges)
                : {})}
            >
              <input
                id={`${ids}keep`}
                type="checkbox"
                checked={effectiveKeepIndex}
                disabled={mode === 'staged' || stagedCount === 0 || busy}
                onChange={(event) => {
                  setKeepIndex(event.target.checked);
                  clearRefError();
                }}
              />
              {strings.stash.keepStaged}
            </label>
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
              {busy ? strings.stash.stashing : strings.stash.stash}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
