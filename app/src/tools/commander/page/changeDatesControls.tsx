import { useId, useMemo } from 'react';
import { MenuButton } from '../../../lib/page/menu';
import { strings } from '../../../lib/shared/strings';
import { useShell } from '../../../shell/page/store';
import {
  dateSources,
  type DateAction,
  type DateSource,
} from '../shared/changeFiles';
import {
  clampedInteger,
  dateNumberBounds,
  timezoneLabelOf,
  timezoneMenuItems,
} from './changeFilesState';
import { useCommander, useCommanderActions } from './store';

const dateActionKinds: readonly DateAction['kind'][] = [
  'set',
  'shift',
  'fromFilename',
  'sync',
];

export function ChangeDatesControls({
  disabled,
}: {
  readonly disabled: boolean;
}) {
  const tab = useCommander((state) => state.view.tab);
  const platform = useCommander((state) => state.view.platform);
  const dates = useCommander((state) =>
    tab === undefined ? undefined : state.changeFiles.get(tab)?.dates,
  );
  const scrolling = useShell((state) => state.scrolling);
  const { updateChangeDates } = useCommanderActions();
  const ids = useId();
  const offsetMinutes = dates?.offsetMinutes ?? 0;

  const zoneItems = useMemo(
    () =>
      timezoneMenuItems(offsetMinutes, (minutes) =>
        updateChangeDates({ offsetMinutes: minutes }),
      ),
    [offsetMinutes, updateChangeDates],
  );

  if (dates === undefined) {
    return null;
  }

  const { commander } = strings;
  const canSetCreated = platform === 'win32';

  return (
    <div className="change-fields">
      <span>{commander.changeWriteTo}</span>
      <div className="change-options-line">
        <label className="change-check">
          <input
            type="checkbox"
            checked={dates.targets.media}
            disabled={disabled}
            onChange={(event) =>
              updateChangeDates({
                targets: { ...dates.targets, media: event.target.checked },
              })
            }
          />
          {commander.changeTargetMedia}
        </label>
        <label className="change-check">
          <input
            type="checkbox"
            checked={dates.targets.modified}
            disabled={disabled}
            onChange={(event) =>
              updateChangeDates({
                targets: {
                  ...dates.targets,
                  modified: event.target.checked,
                },
              })
            }
          />
          {commander.changeTargetModified}
        </label>
        {canSetCreated && (
          <label className="change-check">
            <input
              type="checkbox"
              checked={dates.targets.created}
              disabled={disabled}
              onChange={(event) =>
                updateChangeDates({
                  targets: {
                    ...dates.targets,
                    created: event.target.checked,
                  },
                })
              }
            />
            {commander.changeTargetCreated}
          </label>
        )}
      </div>

      <span>{commander.changeAction}</span>
      <div
        className="change-choices"
        role="radiogroup"
        aria-label={commander.changeAction}
      >
        {dateActionKinds.map((kind) => (
          <button
            key={kind}
            type="button"
            role="radio"
            className="confirm-button change-choice"
            aria-checked={dates.actionKind === kind}
            disabled={disabled}
            onClick={() => updateChangeDates({ actionKind: kind })}
          >
            {commander.changeDateActions[kind]}
          </button>
        ))}
      </div>

      <span>
        {dates.actionKind === 'sync'
          ? commander.changeSyncSource
          : commander.changeDateLabel}
      </span>
      <div className="change-options-line">
        {dates.actionKind === 'set' && (
          <>
            <input
              id={`${ids}date`}
              aria-label={commander.changeDateLabel}
              type="date"
              className="prompt-input change-date-input"
              value={dates.dateText}
              disabled={disabled}
              onChange={(event) =>
                updateChangeDates({ dateText: event.target.value })
              }
            />
            <input
              id={`${ids}time`}
              aria-label={commander.changeTimeLabel}
              type="time"
              step={1}
              className="prompt-input change-time-input"
              value={dates.timeText}
              disabled={disabled}
              onChange={(event) =>
                updateChangeDates({ timeText: event.target.value })
              }
            />
            <label className="change-inline-number">
              <span>{commander.changeStepSeconds}</span>
              <input
                type="text"
                inputMode="numeric"
                className="prompt-input change-number"
                value={dates.stepSecondsText}
                disabled={disabled}
                onChange={(event) =>
                  updateChangeDates({ stepSecondsText: event.target.value })
                }
                onBlur={() =>
                  updateChangeDates({
                    stepSecondsText: String(
                      clampedInteger(
                        dates.stepSecondsText,
                        0,
                        ...dateNumberBounds.stepSeconds,
                      ),
                    ),
                  })
                }
              />
            </label>
            <div className="change-inline-number">
              <span>{commander.changeTimezone}</span>
              <MenuButton
                scrolling={scrolling}
                title={commander.changeTimezone}
                label={timezoneLabelOf(dates.offsetMinutes)}
                disabled={disabled}
                items={zoneItems}
              />
            </div>
          </>
        )}

        {dates.actionKind === 'shift' && (
          <>
            <label className="change-inline-number">
              <span>{commander.changeShiftDays}</span>
              <input
                type="text"
                inputMode="numeric"
                className="prompt-input change-number"
                value={dates.shiftDaysText}
                disabled={disabled}
                onChange={(event) =>
                  updateChangeDates({ shiftDaysText: event.target.value })
                }
                onBlur={() =>
                  updateChangeDates({
                    shiftDaysText: String(
                      clampedInteger(
                        dates.shiftDaysText,
                        0,
                        ...dateNumberBounds.shiftDays,
                      ),
                    ),
                  })
                }
              />
            </label>
            <label className="change-inline-number">
              <span>{commander.changeShiftHours}</span>
              <input
                type="text"
                inputMode="numeric"
                className="prompt-input change-number"
                value={dates.shiftHoursText}
                disabled={disabled}
                onChange={(event) =>
                  updateChangeDates({ shiftHoursText: event.target.value })
                }
                onBlur={() =>
                  updateChangeDates({
                    shiftHoursText: String(
                      clampedInteger(
                        dates.shiftHoursText,
                        0,
                        ...dateNumberBounds.shiftHours,
                      ),
                    ),
                  })
                }
              />
            </label>
            <label className="change-inline-number">
              <span>{commander.changeShiftMinutes}</span>
              <input
                type="text"
                inputMode="numeric"
                className="prompt-input change-number"
                value={dates.shiftMinutesText}
                disabled={disabled}
                onChange={(event) =>
                  updateChangeDates({ shiftMinutesText: event.target.value })
                }
                onBlur={() =>
                  updateChangeDates({
                    shiftMinutesText: String(
                      clampedInteger(
                        dates.shiftMinutesText,
                        0,
                        ...dateNumberBounds.shiftMinutes,
                      ),
                    ),
                  })
                }
              />
            </label>
            <label className="change-inline-number">
              <span>{commander.changeShiftSeconds}</span>
              <input
                type="text"
                inputMode="numeric"
                className="prompt-input change-number"
                value={dates.shiftSecondsText}
                disabled={disabled}
                onChange={(event) =>
                  updateChangeDates({ shiftSecondsText: event.target.value })
                }
                onBlur={() =>
                  updateChangeDates({
                    shiftSecondsText: String(
                      clampedInteger(
                        dates.shiftSecondsText,
                        0,
                        ...dateNumberBounds.shiftSeconds,
                      ),
                    ),
                  })
                }
              />
            </label>
          </>
        )}

        {dates.actionKind === 'fromFilename' && (
          <span className="change-hint">
            {commander.changeFromFilenameHint}
          </span>
        )}

        {dates.actionKind === 'sync' && (
          <div
            className="change-choices"
            role="radiogroup"
            aria-label={commander.changeSyncSource}
          >
            {dateSources.map((source: DateSource) => (
              <button
                key={source}
                type="button"
                role="radio"
                className="confirm-button change-choice"
                aria-checked={dates.syncSource === source}
                disabled={disabled}
                onClick={() => updateChangeDates({ syncSource: source })}
              >
                {commander.changeDateSources[source]}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
