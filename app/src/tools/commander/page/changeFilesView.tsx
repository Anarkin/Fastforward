import { useCallback, useEffect, useMemo, useRef } from 'react';
import { closeLabel } from '../../../lib/page/closeLabel';
import { moveBetweenButtons } from '../../../lib/page/dialogButtons';
import { useDialogDrag } from '../../../lib/page/dialogDrag';
import { useDismiss } from '../../../lib/page/dismiss';
import { CloseIcon } from '../../../lib/page/icons';
import { useModalDialog } from '../../../lib/page/modalDialog';
import { PromptPopup } from '../../../lib/page/promptPopup';
import { keyPressed } from '../../../lib/page/shortcuts';
import { tip } from '../../../lib/page/tips';
import { strings } from '../../../lib/shared/strings';
import {
  changeTabs,
  isActionableDatePlanItem,
  planAttributeChanges,
  planDateChanges,
  type ChangeFileInfo,
  type ChangeTab,
} from '../shared/changeFiles';
import { maxPresetName, planImageChanges } from '../shared/imagePlan';
import { planRenames } from '../shared/renamePlan';
import { ChangeAttributesControls } from './changeAttributesControls';
import { ChangeDatesControls } from './changeDatesControls';
import { ChangeFilesList } from './changeFilesList';
import { dateActionOfForm, imageInputErrors } from './changeFilesState';
import { ChangeImagesControls } from './changeImagesControls';
import { ChangeRenameControls } from './changeRenameControls';
import { commanderKeymap } from './keymap';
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
    applyChangeImages,
    stopChangeFiles,
    keepPresetTyped,
    saveRenamePreset,
    saveImagePreset,
    cancelSaveRenamePreset,
  } = useCommanderActions();

  const popup = useRef<HTMLDivElement>(null);
  const stopButton = useRef<HTMLButtonElement>(null);
  const tabButtons = useRef<(HTMLButtonElement | null)[]>([]);
  const focusTabOnSwitch = useRef<ChangeTab | undefined>(undefined);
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

  const activeTab = session?.activeTab;
  useEffect(() => {
    if (askingPresetOpen || activeTab === undefined) {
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
    if (focusTabOnSwitch.current === activeTab) {
      focusTabOnSwitch.current = undefined;
      const tabButton = tabButtons.current[changeTabs.indexOf(activeTab)];
      if (tabButton !== null && tabButton !== undefined) {
        tabButton.focus();
        return;
      }
    }
    const active = element.ownerDocument.activeElement;
    if (active === null || !element.contains(active)) {
      element.focus();
    }
  }, [activeTab, askingPresetOpen, busy]);

  const items = session?.items ?? noItems;
  const folder = session?.folder ?? '';
  const renameConfig = session?.rename;
  const datesForm = session?.dates;
  const attributesConfig = session?.attributes;
  const imagesConfig = session?.images;
  const existingRelatives = session?.existingRelatives;
  const mediaLoading = session?.mediaLoading === true;

  const renamePlan = useMemo(
    () =>
      activeTab !== 'rename' || renameConfig === undefined
        ? undefined
        : planRenames(items, folder, renameConfig, platform, !mediaLoading),
    [activeTab, folder, items, mediaLoading, platform, renameConfig],
  );

  const datePlan = useMemo(
    () =>
      activeTab !== 'dates' || datesForm === undefined
        ? []
        : planDateChanges(
            items,
            datesForm.targets,
            dateActionOfForm(datesForm),
            datesForm.offsetMinutes,
            mediaLoading,
          ),
    [activeTab, datesForm, items, mediaLoading],
  );

  const attributePlan = useMemo(
    () =>
      activeTab !== 'attributes' || attributesConfig === undefined
        ? []
        : planAttributeChanges(items, attributesConfig, platform),
    [activeTab, attributesConfig, items, platform],
  );

  const imagePlan = useMemo(
    () =>
      activeTab !== 'images' || imagesConfig === undefined
        ? undefined
        : planImageChanges(
            items,
            imagesConfig,
            platform,
            mediaLoading,
            new Set(existingRelatives),
          ),
    [activeTab, existingRelatives, imagesConfig, items, mediaLoading, platform],
  );

  if (session === undefined) {
    return null;
  }

  const { commander } = strings;
  const renameApplyCount = renamePlan?.renameCount ?? 0;
  const renameCanApply =
    !busy &&
    (renamePlan?.errorCount ?? 0) === 0 &&
    (renamePlan?.loadingCount ?? 0) === 0 &&
    renameApplyCount > 0;

  const datesLoadingCount = datePlan.filter(
    (item) => item.status === 'loadingMedia',
  ).length;
  const datesApplyCount = datePlan.filter(isActionableDatePlanItem).length;
  const datesSkippedCount =
    datePlan.length - datesApplyCount - datesLoadingCount;
  const datesCanApply = !busy && datesLoadingCount === 0 && datesApplyCount > 0;

  const attributesChangedCount = attributePlan.filter(
    (item) => item.changed,
  ).length;
  const attributesCanApply = !busy && attributesChangedCount > 0;

  const imageErrors = imageInputErrors(session.imagesText, session.images);
  const imagesApplyCount = imagePlan?.processCount ?? 0;
  const imagesErrorCount =
    (imagePlan?.errorCount ?? 0) + (imageErrors.any ? 1 : 0);
  const imagesCanApply =
    !busy &&
    !mediaLoading &&
    !imageErrors.any &&
    (imagePlan?.loadingCount ?? 0) === 0 &&
    (imagePlan?.errorCount ?? 0) === 0 &&
    imagesApplyCount > 0;

  const onDialogKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (!busy && !askingPresetOpen) {
      const step = keyPressed(commanderKeymap.changeFilesTab, event);
      if (step !== undefined) {
        event.preventDefault();
        const at = changeTabs.indexOf(session.activeTab);
        const next =
          changeTabs[(at + step + changeTabs.length) % changeTabs.length];
        if (next !== undefined) {
          focusTabOnSwitch.current = next;
          setChangeTab(next);
        }
        return;
      }
    }
    dialog.onKeyDown(event);
  };

  const onSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (session.activeTab === 'rename' && renameCanApply) {
      applyChangeRename();
    } else if (session.activeTab === 'dates' && datesCanApply) {
      applyChangeDates();
    } else if (session.activeTab === 'attributes' && attributesCanApply) {
      applyChangeAttributes();
    } else if (session.activeTab === 'images' && imagesCanApply) {
      applyChangeImages();
    }
  };

  const progressDone =
    session.progress === undefined
      ? 0
      : Math.round(
          (session.progress.done / Math.max(1, session.progress.total)) * 100,
        );

  const progressText =
    session.progress === undefined
      ? undefined
      : commander.changeProgressText(
          session.progress.done,
          session.progress.total,
          session.progress.current,
        );

  const summaryText =
    session.activeTab === 'rename'
      ? commander.changeRenameSummary(
          items.length,
          renameApplyCount,
          renamePlan?.warningCount ?? 0,
          renamePlan?.errorCount ?? 0,
        )
      : session.activeTab === 'dates'
        ? commander.changeDatesSummary(
            items.length,
            datesApplyCount,
            datesSkippedCount,
          )
        : session.activeTab === 'attributes'
          ? commander.changeAttributesSummary(
              items.length,
              attributesChangedCount,
            )
          : imageErrors.quality
            ? commander.changeImageInvalidQuality
            : imageErrors.width || imageErrors.height || imageErrors.percent
              ? commander.changeImageInvalidSize
              : commander.changeImageSummary(
                  items.length,
                  imagesApplyCount,
                  imagePlan?.skippedCount ?? 0,
                  imagesErrorCount,
                  imagePlan?.loadingCount ?? 0,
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
          onKeyDown={onDialogKeyDown}
          style={drag.style}
          aria-label={commander.changeFiles}
        >
          <div className="shortcuts-title" onPointerDown={drag.onPointerDown}>
            <span>{commander.changeFiles}</span>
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
              {changeTabs.map((each, index) => (
                <button
                  key={each}
                  ref={(el) => {
                    tabButtons.current[index] = el;
                  }}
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
            {session.activeTab === 'images' && (
              <ChangeImagesControls disabled={busy} />
            )}

            <ChangeFilesList
              activeTab={session.activeTab}
              items={items}
              renameItems={renamePlan?.items ?? []}
              dateItems={datePlan}
              attributeItems={attributePlan}
              imageItems={imagePlan?.items ?? []}
              mediaLoading={mediaLoading}
              disabled={busy}
            />

            <div className="change-footer">
              {session.progress !== undefined ? (
                <>
                  <div className="change-progress">
                    <span
                      className="change-progress-text"
                      {...tip(progressText, { cut: true })}
                    >
                      {progressText}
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
                  <span
                    className="change-summary"
                    {...tip(summaryText, { cut: true })}
                  >
                    {summaryText}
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
                      {strings.confirm.cancel}
                    </button>
                    <button
                      type="submit"
                      className="confirm-button default"
                      disabled={
                        session.activeTab === 'rename'
                          ? !renameCanApply
                          : session.activeTab === 'dates'
                            ? !datesCanApply
                            : session.activeTab === 'attributes'
                              ? !attributesCanApply
                              : !imagesCanApply
                      }
                    >
                      {commander.changeApply(
                        session.activeTab === 'rename'
                          ? renameApplyCount
                          : session.activeTab === 'dates'
                            ? datesApplyCount
                            : session.activeTab === 'attributes'
                              ? attributesChangedCount
                              : imagesApplyCount,
                      )}
                    </button>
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
          problemOf={(value) => {
            const trimmed = value.trim();
            return trimmed === ''
              ? commander.noName
              : trimmed.length > maxPresetName
                ? commander.changePresetNameTooLong(maxPresetName)
                : undefined;
          }}
          typed={session.askingPreset.typed}
          onTyped={keepPresetTyped}
          onConfirm={
            session.askingPreset.kind === 'images'
              ? saveImagePreset
              : saveRenamePreset
          }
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
