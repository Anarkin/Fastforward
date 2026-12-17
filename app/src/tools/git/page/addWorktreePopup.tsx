import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { closeLabel } from '../../../lib/page/closeLabel';
import { moveBetweenButtons } from '../../../lib/page/dialogButtons';
import { useDialogDrag } from '../../../lib/page/dialogDrag';
import { useDismiss } from '../../../lib/page/dismiss';
import { CloseIcon } from '../../../lib/page/icons';
import { useModalDialog } from '../../../lib/page/modalDialog';
import { NamedPath, NameLines, Words } from '../../../lib/page/name';
import { tip } from '../../../lib/page/tips';
import { shortHash } from '../../../lib/shared/hashes';
import { namedFolder } from '../../../lib/shared/sentences';
import { strings } from '../../../lib/shared/strings';
import { nameProblem, targetPath } from '../shared/clone';
import { maxRefName, type WorktreeAddMode } from '../shared/protocol';
import { createBranchProblem, ignoresRefCase } from '../shared/refValidation';
import {
  folderNameOf,
  parentFolderOf,
  remoteBranchShortName,
  suggestedWorktreeName,
} from './worktreeNames';
import type { RefModal } from './refAsk';
import { useGit, useGitActions } from './store';

type AddWorktreeModal = Extract<RefModal, { readonly kind: 'addWorktree' }>;

export function AddWorktreePopup({
  modal,
  platform,
}: {
  readonly modal: AddWorktreeModal;
  readonly platform: string | undefined;
}) {
  const repository = useGit((state) => state.tab.repository);
  const tabRoot = useGit((state) => state.tab.root);
  const worktrees = useGit((state) => state.worktrees);
  const busy = useGit((state) => state.refBusy);
  const refError = useGit((state) => state.refError);
  const chosenFolder = useGit((state) => state.worktreeFolder);
  const checked = useGit((state) => state.worktreeTarget);
  const {
    closeRefModal,
    clearRefError,
    chooseWorktreeFolder,
    checkWorktreeTarget,
    addWorktree,
  } = useGitActions();

  const mainRoot = worktrees?.find((wt) => wt.main)?.root ?? tabRoot ?? '';
  const repoFolder = folderNameOf(mainRoot);
  const canUseExisting =
    modal.refKind === 'branch' &&
    modal.fromRef !== undefined &&
    modal.branchInUse !== true;
  const initialMode: WorktreeAddMode = canUseExisting ? 'existing' : 'new';
  const initialBranch =
    modal.refKind === 'remote' && modal.fromRef !== undefined
      ? remoteBranchShortName(modal.fromRef, modal.remote)
      : '';

  const [mode, setMode] = useState<WorktreeAddMode>(initialMode);
  const [branch, setBranch] = useState(initialBranch);
  const [folder, setFolder] = useState(() => parentFolderOf(mainRoot));
  const [name, setName] = useState('');
  const [switchTo, setSwitchTo] = useState(true);

  const popup = useRef<HTMLDivElement>(null);
  const branchField = useRef<HTMLInputElement>(null);
  const nameField = useRef<HTMLInputElement>(null);
  const ids = useId();
  useDismiss(popup, closeRefModal, { byKeyOnly: true });
  const dialog = useModalDialog(popup);
  const drag = useDialogDrag(popup);

  useEffect(() => {
    if (initialMode === 'new') {
      branchField.current?.focus();
      if (initialBranch !== '') {
        branchField.current?.select();
      }
    } else {
      nameField.current?.focus();
    }
  }, [initialMode, initialBranch]);

  useEffect(() => {
    if (!busy && refError !== undefined) {
      (mode === 'new' ? branchField : nameField).current?.focus();
    }
  }, [busy, refError, mode]);

  useEffect(() => {
    if (chosenFolder !== undefined) {
      setFolder(chosenFolder.folder);
      clearRefError();
    }
  }, [chosenFolder, clearRefError]);

  const existingBranches = useMemo(
    () =>
      (repository?.refs ?? [])
        .filter((ref) => ref.kind === 'branch')
        .map((ref) => ref.name),
    [repository?.refs],
  );

  const trimmedBranch = branch.trim();
  const deriveLabel =
    mode === 'existing'
      ? (modal.fromRef ?? '')
      : mode === 'new'
        ? trimmedBranch
        : shortHash(modal.commit);
  const derived = suggestedWorktreeName(repoFolder, deriveLabel);
  const effectiveName = name === '' ? derived : name;

  useEffect(() => {
    if (folder === '' || nameProblem(effectiveName) !== undefined) {
      return undefined;
    }
    return checkWorktreeTarget(folder, effectiveName);
  }, [folder, effectiveName, checkWorktreeTarget]);

  const branchProblem =
    mode === 'new'
      ? createBranchProblem(
          trimmedBranch,
          existingBranches,
          ignoresRefCase(platform),
        )
      : undefined;
  const folderProblem = folder === '' ? strings.clone.noFolder('') : undefined;
  const targetNameProblem = nameProblem(effectiveName);
  const diskProblem =
    checked?.folder === folder && checked.name === effectiveName
      ? checked.problem
      : undefined;

  const shownProblem =
    refError ??
    (trimmedBranch !== '' ? branchProblem : undefined) ??
    (name !== '' ? targetNameProblem : undefined) ??
    diskProblem;

  const ready =
    !busy &&
    branchProblem === undefined &&
    folderProblem === undefined &&
    targetNameProblem === undefined &&
    diskProblem === undefined;

  const switchMode = (next: WorktreeAddMode) => {
    setMode(next);
    clearRefError();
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
        aria-label={strings.worktree.addTitle}
      >
        <div className="shortcuts-title" onPointerDown={drag.onPointerDown}>
          <span>{strings.worktree.addTitle}</span>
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
            if (!ready) {
              return;
            }
            addWorktree({
              folder,
              name: effectiveName,
              mode,
              commit: modal.commit,
              ...(mode === 'existing' && modal.fromRef !== undefined
                ? { branch: modal.fromRef }
                : mode === 'new'
                  ? {
                      branch: trimmedBranch,
                      ...(modal.refKind === 'remote' &&
                        modal.fromRef !== undefined && {
                          trackRemote: modal.fromRef,
                        }),
                    }
                  : {}),
              switchTo,
            });
          }}
        >
          <NameLines
            lines={strings.refForm.fromLines(
              shortHash(modal.commit),
              modal.fromRef,
            )}
          />
          <div className="ref-checks">
            {modal.refKind === 'branch' && (
              <label
                className={`ref-option ${!canUseExisting || busy ? 'disabled' : ''}`}
                htmlFor={`${ids}existing`}
                {...(!canUseExisting ? tip(strings.worktree.branchInUse) : {})}
              >
                <input
                  id={`${ids}existing`}
                  type="radio"
                  name={`${ids}mode`}
                  checked={mode === 'existing'}
                  disabled={!canUseExisting || busy}
                  onChange={() => switchMode('existing')}
                />
                {strings.worktree.existingBranch}
              </label>
            )}
            <label
              className={`ref-option ${busy ? 'disabled' : ''}`}
              htmlFor={`${ids}new`}
            >
              <input
                id={`${ids}new`}
                type="radio"
                name={`${ids}mode`}
                checked={mode === 'new'}
                disabled={busy}
                onChange={() => switchMode('new')}
              />
              {strings.worktree.newBranch}
            </label>
            <label
              className={`ref-option ${busy ? 'disabled' : ''}`}
              htmlFor={`${ids}detach`}
            >
              <input
                id={`${ids}detach`}
                type="radio"
                name={`${ids}mode`}
                checked={mode === 'detach'}
                disabled={busy}
                onChange={() => switchMode('detach')}
              />
              {strings.worktree.detachHead}
            </label>
          </div>
          <div className="clone-fields">
            {mode === 'new' && (
              <>
                <label htmlFor={`${ids}branch`}>{strings.refForm.name}</label>
                <input
                  id={`${ids}branch`}
                  ref={branchField}
                  className="prompt-input"
                  value={branch}
                  placeholder={strings.worktree.branchPlaceholder}
                  maxLength={maxRefName}
                  spellCheck={false}
                  autoComplete="off"
                  disabled={busy}
                  onChange={(event) => {
                    setBranch(event.target.value);
                    clearRefError();
                  }}
                />
              </>
            )}
            <label htmlFor={`${ids}folder`}>{strings.worktree.folder}</label>
            <div className="clone-folder">
              <input
                id={`${ids}folder`}
                className="prompt-input"
                value={folder}
                spellCheck={false}
                autoComplete="off"
                disabled={busy}
                onChange={(event) => {
                  setFolder(event.target.value);
                  clearRefError();
                }}
              />
              <button
                type="button"
                className="confirm-button"
                disabled={busy}
                {...tip(strings.worktree.chooseFolder)}
                onClick={() => chooseWorktreeFolder(folder)}
              >
                {strings.tabs.browse}
              </button>
            </div>
            <label htmlFor={`${ids}name`}>{strings.worktree.name}</label>
            <input
              id={`${ids}name`}
              ref={nameField}
              className="prompt-input"
              value={name}
              placeholder={derived}
              spellCheck={false}
              autoComplete="off"
              disabled={busy}
              onChange={(event) => {
                setName(event.target.value);
                clearRefError();
              }}
            />
            {folder !== '' && targetNameProblem === undefined && (
              <>
                <label>{strings.worktree.target}</label>
                <div
                  className="clone-target"
                  {...tip([namedFolder(targetPath(folder, effectiveName))], {
                    at: 'over',
                    cut: true,
                  })}
                >
                  <NamedPath path={targetPath(folder, effectiveName)} />
                </div>
              </>
            )}
          </div>
          <label
            className={`ref-option ${busy ? 'disabled' : ''}`}
            htmlFor={`${ids}switch`}
          >
            <input
              id={`${ids}switch`}
              type="checkbox"
              checked={switchTo}
              disabled={busy}
              onChange={(event) => {
                setSwitchTo(event.target.checked);
                clearRefError();
              }}
            />
            {strings.worktree.switchTo}
          </label>
          {shownProblem !== undefined && (
            <div className="prompt-problem clone-problem" role="alert">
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
              {busy ? strings.worktree.creating : strings.worktree.create}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
