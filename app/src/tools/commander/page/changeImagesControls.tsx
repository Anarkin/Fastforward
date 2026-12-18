import { useMemo } from 'react';
import { MenuButton } from '../../../lib/page/menu';
import { tip } from '../../../lib/page/tips';
import { strings } from '../../../lib/shared/strings';
import { useShell } from '../../../shell/page/store';
import {
  imageOutputFormats,
  imageOutputModes,
  imageResizeModes,
  maxImageSuffixLength,
  type ImageConfig,
} from '../shared/imagePlan';
import { imageInputErrors, imagePresetMenuItems } from './changeFilesState';
import { useCommander, useCommanderActions } from './store';

const noRecentImages: readonly ImageConfig[] = [];

export function ChangeImagesControls({
  disabled,
}: {
  readonly disabled: boolean;
}) {
  const tab = useCommander((state) => state.view.tab);
  const session = useCommander((state) =>
    tab === undefined ? undefined : state.changeFiles.get(tab),
  );
  const presets = useCommander((state) => state.view.imagePresets);
  const scrolling = useShell((state) => state.scrolling);
  const {
    updateChangeImages,
    updateChangeImagesText,
    resetChangeImages,
    askSaveImagePreset,
    removeImagePreset,
  } = useCommanderActions();

  const config = session?.images;
  const text = session?.imagesText;
  const recent = session?.recentImages ?? noRecentImages;
  const errors =
    config !== undefined && text !== undefined
      ? imageInputErrors(text, config)
      : undefined;

  const presetItems = useMemo(
    () =>
      config === undefined
        ? []
        : imagePresetMenuItems({
            presets,
            recent,
            current: config,
            canSave: errors?.any !== true,
            onSave: askSaveImagePreset,
            onReset: resetChangeImages,
            onLoad: (loaded) => updateChangeImages(loaded),
            onRemove: removeImagePreset,
          }),
    [
      askSaveImagePreset,
      config,
      errors?.any,
      presets,
      recent,
      removeImagePreset,
      resetChangeImages,
      updateChangeImages,
    ],
  );

  if (config === undefined || text === undefined || errors === undefined) {
    return null;
  }

  const { commander } = strings;
  const qualityDisabled = disabled || config.format === 'png';
  const fitDisabled = disabled || config.mode !== 'fit';

  return (
    <div className="change-fields">
      <span>{commander.changeImageSize}</span>
      <div className="change-options-line">
        <div
          className="change-choices"
          role="radiogroup"
          aria-label={commander.changeImageSize}
        >
          {imageResizeModes.map((mode) => (
            <button
              key={mode}
              type="button"
              role="radio"
              className="confirm-button change-choice"
              aria-checked={config.mode === mode}
              disabled={disabled}
              onClick={() => updateChangeImages({ mode })}
            >
              {commander.changeImageModes[mode]}
            </button>
          ))}
        </div>

        {config.mode === 'fit' && (
          <div className="change-inline-number">
            <input
              type="text"
              inputMode="numeric"
              aria-label={commander.changeImageWidthLabel}
              aria-invalid={errors.width || undefined}
              placeholder={commander.changeImageAutoPlaceholder}
              className="prompt-input change-number"
              value={text.width}
              disabled={disabled}
              onChange={(event) =>
                updateChangeImagesText({ width: event.target.value })
              }
              onBlur={() => {
                const trimmed = text.width.trim();
                if (trimmed !== text.width) {
                  updateChangeImagesText({ width: trimmed });
                }
              }}
            />
            <span className="change-arrow" aria-hidden="true">
              {strings.symbols.cross}
            </span>
            <input
              type="text"
              inputMode="numeric"
              aria-label={commander.changeImageHeightLabel}
              aria-invalid={errors.height || undefined}
              placeholder={commander.changeImageAutoPlaceholder}
              className="prompt-input change-number"
              value={text.height}
              disabled={disabled}
              onChange={(event) =>
                updateChangeImagesText({ height: event.target.value })
              }
              onBlur={() => {
                const trimmed = text.height.trim();
                if (trimmed !== text.height) {
                  updateChangeImagesText({ height: trimmed });
                }
              }}
            />
            <span className="change-hint">
              {commander.changeImagePixelsUnit}
            </span>
          </div>
        )}

        {config.mode === 'percent' && (
          <label className="change-inline-number">
            <input
              type="text"
              inputMode="numeric"
              aria-label={commander.changeImagePercentLabel}
              aria-invalid={errors.percent || undefined}
              className="prompt-input change-number change-digits"
              value={text.percent}
              disabled={disabled}
              onChange={(event) =>
                updateChangeImagesText({ percent: event.target.value })
              }
              onBlur={() => {
                const trimmed = text.percent.trim();
                if (trimmed !== text.percent) {
                  updateChangeImagesText({ percent: trimmed });
                }
              }}
            />
            <span className="change-hint">
              {commander.changeImagePercentUnit}
            </span>
          </label>
        )}

        <span className="change-presets-end">
          <MenuButton
            scrolling={scrolling}
            title={commander.changePresetsButton}
            label={commander.changePresetsButton}
            disabled={disabled}
            items={presetItems}
          />
        </span>
      </div>

      <span>{commander.changeImageFormat}</span>
      <div className="change-options-line">
        <div
          className="change-choices"
          role="radiogroup"
          aria-label={commander.changeImageFormat}
        >
          {imageOutputFormats.map((format) => (
            <button
              key={format}
              type="button"
              role="radio"
              className="confirm-button change-choice"
              aria-checked={config.format === format}
              disabled={disabled}
              onClick={() => updateChangeImages({ format })}
            >
              {commander.changeImageFormats[format]}
            </button>
          ))}
        </div>

        <label className="change-inline-number">
          <span>{commander.changeImageQuality}</span>
          <input
            type="text"
            inputMode="numeric"
            aria-label={commander.changeImageQuality}
            aria-invalid={errors.quality || undefined}
            className="prompt-input change-number change-digits"
            value={text.quality}
            disabled={qualityDisabled}
            onChange={(event) =>
              updateChangeImagesText({ quality: event.target.value })
            }
            onBlur={() => {
              const trimmed = text.quality.trim();
              if (trimmed !== text.quality) {
                updateChangeImagesText({ quality: trimmed });
              }
            }}
          />
          <span className="change-hint">
            {commander.changeImagePercentUnit}
          </span>
        </label>
      </div>

      <span>{commander.changeImageOutput}</span>
      <div className="change-options-line">
        <div
          className="change-choices"
          role="radiogroup"
          aria-label={commander.changeImageOutput}
        >
          {imageOutputModes.map((outputMode) => (
            <button
              key={outputMode}
              type="button"
              role="radio"
              className="confirm-button change-choice"
              aria-checked={config.outputMode === outputMode}
              disabled={disabled}
              onClick={() => updateChangeImages({ outputMode })}
            >
              {commander.changeImageOutputs[outputMode]}
            </button>
          ))}
        </div>

        {config.outputMode === 'copy' && (
          <label className="change-inline-number">
            <span>{commander.changeImageSuffix}</span>
            <input
              type="text"
              aria-label={commander.changeImageSuffix}
              className="prompt-input change-suffix-input"
              value={config.suffix}
              maxLength={maxImageSuffixLength}
              disabled={disabled}
              spellCheck={false}
              autoComplete="off"
              onChange={(event) =>
                updateChangeImages({ suffix: event.target.value })
              }
            />
          </label>
        )}
      </div>

      <span>{commander.changeImageOptions}</span>
      <div className="change-checks">
        <label
          className="change-check"
          {...tip(commander.changeImageDontEnlargeTip)}
        >
          <input
            type="checkbox"
            checked={config.dontEnlarge}
            disabled={fitDisabled}
            onChange={(event) =>
              updateChangeImages({ dontEnlarge: event.target.checked })
            }
          />
          {commander.changeImageDontEnlarge}
        </label>
        <label
          className="change-check"
          {...tip(commander.changeImageIgnoreOrientationTip)}
        >
          <input
            type="checkbox"
            checked={config.ignoreOrientation}
            disabled={fitDisabled}
            onChange={(event) =>
              updateChangeImages({ ignoreOrientation: event.target.checked })
            }
          />
          {commander.changeImageIgnoreOrientation}
        </label>
        <label
          className="change-check"
          {...tip(commander.changeImageKeepMetadataTip)}
        >
          <input
            type="checkbox"
            checked={config.keepMetadata}
            disabled={disabled}
            onChange={(event) =>
              updateChangeImages({ keepMetadata: event.target.checked })
            }
          />
          {commander.changeImageKeepMetadata}
        </label>
        <label
          className="change-check"
          {...tip(commander.changeImageKeepDatesTip)}
        >
          <input
            type="checkbox"
            checked={config.keepDates}
            disabled={disabled}
            onChange={(event) =>
              updateChangeImages({ keepDates: event.target.checked })
            }
          />
          {commander.changeImageKeepDates}
        </label>
      </div>
    </div>
  );
}
