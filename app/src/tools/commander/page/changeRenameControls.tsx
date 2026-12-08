import { useEffect, useId, useMemo, useRef } from 'react';
import { MenuButton } from '../../../lib/page/menu';
import { SearchBar } from '../../../lib/page/searchBar';
import { tip } from '../../../lib/page/tips';
import { strings } from '../../../lib/shared/strings';
import { useShell } from '../../../shell/page/store';
import {
  renameCases,
  type RenameCase,
  type RenameConfig,
} from '../shared/changeFiles';
import {
  insertTokenAt,
  presetMenuItems,
  tokenMenuItems,
} from './changeFilesState';
import { useCommander, useCommanderActions } from './store';

const noRecent: readonly RenameConfig[] = [];

function CaseChoiceBar({
  value,
  disabled,
  onChange,
}: {
  readonly value: RenameCase;
  readonly disabled: boolean;
  readonly onChange: (mode: RenameCase) => void;
}) {
  const { commander } = strings;
  return (
    <div
      className="change-choices"
      role="radiogroup"
      aria-label={commander.changeCase}
    >
      {renameCases.map((mode) => (
        <button
          key={mode}
          type="button"
          role="radio"
          className="confirm-button change-choice"
          aria-checked={mode === value}
          disabled={disabled}
          onClick={() => onChange(mode)}
        >
          {commander.changeCases[mode]}
        </button>
      ))}
    </div>
  );
}

export function ChangeRenameControls({
  disabled,
}: {
  readonly disabled: boolean;
}) {
  const tab = useCommander((state) => state.view.tab);
  const platform = useCommander((state) => state.view.platform);
  const session = useCommander((state) =>
    tab === undefined ? undefined : state.changeFiles.get(tab),
  );
  const presets = useCommander((state) => state.view.renamePresets);
  const scrolling = useShell((state) => state.scrolling);
  const {
    updateChangeRename,
    updateChangeRenameText,
    resetChangeRename,
    askSaveRenamePreset,
    removeRenamePreset,
  } = useCommanderActions();
  const ids = useId();
  const templateField = useRef<HTMLInputElement>(null);
  const findField = useRef<HTMLInputElement>(null);
  const focusedOnce = useRef(false);

  const fresh = session?.fresh === true;
  useEffect(() => {
    const input = templateField.current;
    if (input === null || focusedOnce.current) {
      return;
    }
    focusedOnce.current = true;
    input.focus();
    if (fresh && input.value === '[name][.ext]') {
      input.setSelectionRange(0, '[name]'.length);
    } else if (fresh) {
      input.select();
    }
  }, [fresh]);

  const firstFile = session?.items[0];
  const folder = session?.folder ?? '';
  const config: RenameConfig | undefined = session?.rename;
  const renameText = session?.renameText;
  const recent = session?.recent ?? noRecent;

  const presetItems = useMemo(
    () =>
      config === undefined
        ? []
        : presetMenuItems({
            presets,
            recent,
            current: config,
            onSave: askSaveRenamePreset,
            onReset: resetChangeRename,
            onLoad: (loaded) => updateChangeRename(loaded),
            onRemove: removeRenamePreset,
          }),
    [
      askSaveRenamePreset,
      config,
      presets,
      recent,
      removeRenamePreset,
      resetChangeRename,
      updateChangeRename,
    ],
  );

  const templateId = `${ids}template`;
  const tokens = useMemo(
    () =>
      config === undefined
        ? []
        : tokenMenuItems(firstFile, folder, config, platform, (token) => {
            const element = document.getElementById(templateId);
            const input =
              element instanceof HTMLInputElement ? element : undefined;
            const inserted = insertTokenAt(
              config.template,
              token,
              input?.selectionStart ?? null,
              input?.selectionEnd ?? null,
            );
            updateChangeRename({ template: inserted.value });
            requestAnimationFrame(() => {
              const target = document.getElementById(templateId);
              if (target instanceof HTMLInputElement) {
                target.focus();
                target.setSelectionRange(inserted.caret, inserted.caret);
              }
            });
          }),
    [config, firstFile, folder, platform, templateId, updateChangeRename],
  );

  if (config === undefined || renameText === undefined) {
    return null;
  }

  const { commander } = strings;

  return (
    <div className="change-fields">
      <label htmlFor={templateId}>{commander.changeNewName}</label>
      <div className="change-template-line">
        <input
          id={templateId}
          ref={templateField}
          className="prompt-input change-template-input"
          value={config.template}
          disabled={disabled}
          spellCheck={false}
          autoComplete="off"
          onChange={(event) =>
            updateChangeRename({ template: event.target.value })
          }
        />
        <MenuButton
          scrolling={scrolling}
          title={commander.changeTokenButton}
          label={commander.changeTokenButton}
          disabled={disabled}
          items={tokens}
        />
        <MenuButton
          scrolling={scrolling}
          title={commander.changePresetsButton}
          label={commander.changePresetsButton}
          disabled={disabled}
          items={presetItems}
        />
      </div>

      <label htmlFor={`${ids}find`}>{commander.changeReplace}</label>
      <div className="change-replace-line">
        <SearchBar
          id={`${ids}find`}
          font="proportional"
          query={config.find}
          options={config.findOptions}
          placeholder={commander.changeFindPlaceholder}
          disabled={disabled}
          input={findField}
          onQuery={(query) => updateChangeRename({ find: query })}
          onOptions={(options) => updateChangeRename({ findOptions: options })}
        />
        <button
          type="button"
          className="confirm-button change-choice change-toggle"
          aria-pressed={config.firstOnly}
          disabled={disabled}
          {...tip(commander.changeFirstOnlyTip)}
          onClick={() => updateChangeRename({ firstOnly: !config.firstOnly })}
        >
          {commander.changeFirstOnly}
        </button>
        <span className="change-arrow" aria-hidden="true">
          {strings.symbols.arrowRight}
        </span>
        <input
          aria-label={commander.changeReplace}
          className="prompt-input change-replace-input"
          value={config.replace}
          placeholder={commander.changeReplacePlaceholder}
          disabled={disabled}
          spellCheck={false}
          autoComplete="off"
          onChange={(event) =>
            updateChangeRename({ replace: event.target.value })
          }
        />
      </div>

      <span>{commander.changeCounter}</span>
      <div className="change-options-line">
        <label className="change-inline-number">
          <span>{commander.changeCounterStart}</span>
          <input
            type="text"
            inputMode="numeric"
            className="prompt-input change-number"
            value={renameText.counterStart}
            disabled={disabled}
            onChange={(event) =>
              updateChangeRenameText({ counterStart: event.target.value })
            }
            onBlur={() =>
              updateChangeRenameText({
                counterStart: String(config.counterStart),
              })
            }
          />
        </label>
        <label className="change-inline-number">
          <span>{commander.changeCounterStep}</span>
          <input
            type="text"
            inputMode="numeric"
            className="prompt-input change-number"
            value={renameText.counterStep}
            disabled={disabled}
            onChange={(event) =>
              updateChangeRenameText({ counterStep: event.target.value })
            }
            onBlur={() =>
              updateChangeRenameText({
                counterStep: String(config.counterStep),
              })
            }
          />
        </label>
        <label className="change-inline-number">
          <span>{commander.changeCounterDigits}</span>
          <input
            type="text"
            inputMode="numeric"
            className="prompt-input change-number change-digits"
            value={renameText.counterDigits}
            disabled={disabled}
            onChange={(event) =>
              updateChangeRenameText({ counterDigits: event.target.value })
            }
            onBlur={() =>
              updateChangeRenameText({
                counterDigits: String(config.counterDigits),
              })
            }
          />
        </label>
        <label className="change-check">
          <input
            type="checkbox"
            checked={config.perFolder}
            disabled={disabled}
            onChange={(event) =>
              updateChangeRename({ perFolder: event.target.checked })
            }
          />
          {commander.changePerFolder}
        </label>
        <label className="change-check">
          <input
            type="checkbox"
            checked={config.autoNumberDuplicates}
            disabled={disabled}
            onChange={(event) =>
              updateChangeRename({
                autoNumberDuplicates: event.target.checked,
              })
            }
          />
          {commander.changeAutoNumber}
        </label>
      </div>

      <span>{commander.changeCase}</span>
      <CaseChoiceBar
        value={config.caseMode}
        disabled={disabled}
        onChange={(caseMode) => updateChangeRename({ caseMode })}
      />
    </div>
  );
}
