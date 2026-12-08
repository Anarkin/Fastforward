import { useCallback, useEffect, useMemo, useRef } from 'react';
import { closeLabel } from '../../../lib/page/closeLabel';
import { moveBetweenButtons } from '../../../lib/page/dialogButtons';
import { useDialogDrag } from '../../../lib/page/dialogDrag';
import { useDismiss } from '../../../lib/page/dismiss';
import { CloseIcon } from '../../../lib/page/icons';
import { useModalDialog } from '../../../lib/page/modalDialog';
import { PromptPopup } from '../../../lib/page/promptPopup';
import { strings } from '../../../lib/shared/strings';
import {
  changeTabs,
  isActionableDatePlanItem,
  planAttributeChanges,
  planDateChanges,
  type ChangeFileInfo,
} from '../shared/changeFiles';
import { planRenames } from '../shared/renamePlan';
import { ChangeAttributesControls } from './changeAttributesControls';
import { ChangeDatesControls } from './changeDatesControls';
import { ChangeFilesList } from './changeFilesList';
import { dateActionOfForm } from './changeFilesState';
import { ChangeRenameControls } from './changeRenameControls';
import { useCommander, useCommanderActions } from './store';

const noItems: readonly ChangeFileInfo[] = [];

function ChangeFilesDialog() {
  const tab = useCommander((state) => state.view.tab);
  const platform = useCommander((state) => state.view.platform);
  const session = useCommander((state) =>
    tab === undefined ? undefined : state.changeFiles.get(tab),
  );
  const {
    closeChangeFiles,
    setChangeTab,
    applyChangeRename,
    undoChangeRename,
    applyChangeDates,
    applyChangeAttributes,
    stopChangeFiles,
    keepPresetTyped,
    saveRenamePreset,
    cancelSaveRenamePreset,
  } = useCommanderActions();

  const popup = useRef<HTMLDivElement>(null);
  const stopButton = useRef<HTMLButtonElement>(null);
  const busy = session?.progress !== undefined;
  const askingPresetOpen = session?.askingPreset !== undefined;
  const onDismiss = useCallback(() => {
    if (busy) {
      stopChangeFiles();
    } else {
      closeChangeFiles();
    }
  }, [busy, closeChangeFiles, stopChangeFiles]);

  useDismiss(popup, onDismiss, { byKeyOnly: true });
  const dialog = useModalDialog(popup);
  const drag = useDialogDrag(popup);

  useEffect(() => {
    if (askingPresetOpen) {
      return;
    }
    const element = popup.current;
    if (element === null) {
      return;
    }
    if (busy) {
      stopButton.current?.focus();
      return;
    }
    const active = element.ownerDocument.activeElement;
    if (active === null || !element.contains(active)) {
      element.focus();
    }
  }, [askingPresetOpen, busy]);

  const items = session?.items ?? noItems;
  const folder = session?.folder ?? '';
  const renameConfig = session?.rename;
  const mediaLoading = session?.mediaLoading === true;

  const renamePlan = useMemo(
    () =>
      renameConfig === undefined
        ? undefined
        : planRenames(items, folder, renameConfig, platform, !mediaLoading),
    [folder, items, mediaLoading, platform, renameConfig],
  );

  const datePlan = useMemo(
    () =>
      session === undefined
        ? []
        : planDateChanges(
            items,
            session.dates.targets,
            dateActionOfForm(session.dates),
            session.dates.offsetMinutes,
          ),
    [items, session],
  );

  const attributePlan = useMemo(
    () =>
      session === undefined
        ? []
        : planAttributeChanges(items, session.attributes, platform),
    [items, platform, session],
  );

  if (session === undefined) {
    return null;
  }

  const { commander } = strings;
  const renameApplyCount = renamePlan?.renameCount ?? 0;
  const renameCanApply =
    !busy && (renamePlan?.errorCount ?? 0) === 0 && renameApplyCount > 0;

  const datesApplyCount = datePlan.filter(isActionableDatePlanItem).length;
  const datesSkippedCount = datePlan.length - datesApplyCount;
  const datesCanApply = !busy && datesApplyCount > 0;

  const attributesChangedCount = attributePlan.filter(
    (item) => item.changed,
  ).length;
  const attributesCanApply = !busy && attributesChangedCount > 0;

  const onSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (session.activeTab === 'rename' && renameCanApply) {
      applyChangeRename();
    } else if (session.activeTab === 'dates' && datesCanApply) {
      applyChangeDates();
    } else if (session.activeTab === 'attributes' && attributesCanApply) {
      applyChangeAttributes();
    }
  };

  const progressDone =
    session.progress === undefined
      ? 0
      : Math.round(
          (session.progress.done / Math.max(1, session.progress.total)) * 100,
        );

  return (
    <>
      <div
        className="backdrop"
        onMouseDown={(event) =>
          event.target === event.currentTarget && event.preventDefault()
        }
      >
        <div
          className="shortcuts-popup confirm-popup change-popup"
          ref={popup}
          {...dialog}
          style={drag.style}
          aria-label={commander.changeFiles}
        >
          <div className="shortcuts-title" onPointerDown={drag.onPointerDown}>
            <span className="change-title">
              <span>{commander.changeFiles}</span>
              <span className="change-folder-note">
                {commander.changeFolderNote(items.length, folder)}
              </span>
            </span>
            <button
              type="button"
              className="nav-button"
              {...closeLabel}
              onClick={onDismiss}
            >
              <CloseIcon />
            </button>
          </div>

          <form className="confirm-body change-body" onSubmit={onSubmit}>
            <div
              className="change-tabs"
              role="tablist"
              aria-label={commander.changeFiles}
            >
              {changeTabs.map((each) => (
                <button
                  key={each}
                  type="button"
                  role="tab"
                  className="confirm-button change-tab"
                  aria-selected={session.activeTab === each}
                  disabled={busy}
                  onClick={() => setChangeTab(each)}
                >
                  {commander.changeTabs[each]}
                </button>
              ))}
            </div>

            {session.activeTab === 'rename' && (
              <ChangeRenameControls disabled={busy} />
            )}
            {session.activeTab === 'dates' && (
              <ChangeDatesControls disabled={busy} />
            )}
            {session.activeTab === 'attributes' && (
              <ChangeAttributesControls disabled={busy} />
            )}

            <ChangeFilesList
              activeTab={session.activeTab}
              items={items}
              renameItems={renamePlan?.items ?? []}
              dateItems={datePlan}
              attributeItems={attributePlan}
              mediaLoading={mediaLoading}
            />

            <div className="change-footer">
              {session.progress !== undefined ? (
                <>
                  <div className="change-progress">
                    <span className="change-progress-text">
                      {commander.changeProgressText(
                        session.progress.done,
                        session.progress.total,
                        session.progress.current,
                      )}
                    </span>
                    <div
                      className="progress-bar change-progress-bar"
                      role="progressbar"
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={progressDone}
                    >
                      <div
                        className="progress-bar-done"
                        style={{ width: `${progressDone}%` }}
                      />
                    </div>
                  </div>
                  <div
                    className="confirm-buttons"
                    onKeyDown={moveBetweenButtons}
                  >
                    <button
                      ref={stopButton}
                      type="button"
                      className="confirm-button default"
                      onClick={stopChangeFiles}
                    >
                      {commander.changeStop}
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <span className="change-summary">
                    {session.activeTab === 'rename' &&
                      commander.changeRenameSummary(
                        items.length,
                        renameApplyCount,
                        renamePlan?.warningCount ?? 0,
                        renamePlan?.errorCount ?? 0,
                      )}
                    {session.activeTab === 'dates' &&
                      commander.changeDatesSummary(
                        items.length,
                        datesApplyCount,
                        datesSkippedCount,
                      )}
                    {session.activeTab === 'attributes' &&
                      commander.changeAttributesSummary(
                        items.length,
                        attributesChangedCount,
                      )}
                  </span>
                  <div
                    className="confirm-buttons"
                    onKeyDown={moveBetweenButtons}
                  >
                    {session.activeTab === 'rename' && (
                      <button
                        type="button"
                        className="confirm-button"
                        disabled={!session.canUndo}
                        onClick={undoChangeRename}
                      >
                        {commander.changeUndo}
                      </button>
                    )}
                    <button
                      type="button"
                      className="confirm-button"
                      onClick={closeChangeFiles}
                    >
                      {commander.changeClose}
                    </button>
                    {session.activeTab === 'rename' && (
                      <button
                        type="submit"
                        className="confirm-button default"
                        disabled={!renameCanApply}
                      >
                        {commander.changeRenameConfirm(renameApplyCount)}
                      </button>
                    )}
                    {session.activeTab === 'dates' && (
                      <button
                        type="submit"
                        className="confirm-button default"
                        disabled={!datesCanApply}
                      >
                        {commander.changeApplyDates(datesApplyCount)}
                      </button>
                    )}
                    {session.activeTab === 'attributes' && (
                      <button
                        type="submit"
                        className="confirm-button default"
                        disabled={!attributesCanApply}
                      >
                        {commander.changeApplyAttributes(
                          attributesChangedCount,
                        )}
                      </button>
                    )}
                  </div>
                </>
              )}
            </div>
          </form>
        </div>
      </div>

      {session.askingPreset !== undefined && (
        <PromptPopup
          title={commander.changePresetPromptTitle}
          label={commander.changePresetPromptLabel}
          fieldLabel={commander.changePresetPromptLabel}
          confirm={commander.changePresetSave}
          problemOf={(value) => (value === '' ? commander.noName : undefined)}
          typed={session.askingPreset.typed}
          onTyped={keepPresetTyped}
          onConfirm={saveRenamePreset}
          onCancel={cancelSaveRenamePreset}
        />
      )}
    </>
  );
}

export function ChangeFilesView() {
  const tab = useCommander((state) => state.view.tab);
  const open = useCommander(
    (state) =>
      state.view.tab !== undefined && state.changeFiles.has(state.view.tab),
  );
  return open && tab !== undefined ? <ChangeFilesDialog key={tab} /> : null;
}
