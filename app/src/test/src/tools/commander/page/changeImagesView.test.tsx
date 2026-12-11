import * as assert from 'node:assert';
import { act } from 'react';
import { suite, test } from 'vitest';
import { strings } from '../../../../../lib/shared/strings';
import { defaultImageConfig } from '../../../../../tools/commander/shared/imagePlan';
import { CommanderTool } from '../../../../../tools/commander/page/tool';
import {
  commanderSettings,
  inCommanderTool,
  listingOf,
} from './commanderToolFixtures';
import type { ShownTool } from '../../../../helpers/toolFixtures';

const shownChangeFiles = async (
  run: (shown: ShownTool<'commander'>) => Promise<void>,
) =>
  inCommanderTool(
    ({ active, post, listen }) => (
      <CommanderTool active={active} post={post} listen={listen} />
    ),
    async (shown) => {
      await shown.send(commanderSettings);
      await shown.send({ type: 'show', tab: 't1' });
      await shown.send(listingOf('t1', 'left', 'C:\\Photos', ['IMG_1.JPG']));
      await shown.send(
        listingOf('t1', 'right', 'C:\\Photos', ['IMG_1.JPG', 'IMG_2.MOV']),
      );
      await run(shown);
    },
  );

function setInputValue(
  win: ShownTool<'commander'>['window'],
  input: HTMLInputElement,
  value: string,
): void {
  Reflect.set(win.HTMLInputElement.prototype, 'value', value, input);
  input.dispatchEvent(new win.Event('input', { bubbles: true }));
}

suite('ChangeImagesView', () => {
  test('switches across Rename, Dates, Attributes, and Images continuously with Ctrl+Tab and Ctrl+Shift+Tab without losing dialog focus, and shows Name header on non-Rename tabs', async () => {
    await shownChangeFiles(async ({ document: doc, send, press }) => {
      await send({
        type: 'changeFilesOpened',
        tab: 't1',
        side: 'right',
        folder: 'C:\\Photos',
        initialTab: 'rename',
        items: [
          {
            relative: 'IMG_1.JPG',
            name: 'IMG_1.JPG',
            folder: false,
            size: 4_800_000,
            media: {
              writeKind: 'image',
              width: 5712,
              height: 4284,
              orientation: 6,
            },
          },
        ],
        recent: [],
        canUndo: false,
        mediaLoading: false,
      });

      const activeTabLabel = () =>
        doc.querySelector('[role="tab"][aria-selected="true"]')?.textContent;
      const firstHeaderText = () =>
        doc.querySelector('.change-header-left .change-sort-button')
          ?.textContent;

      assert.strictEqual(activeTabLabel(), strings.commander.changeTabs.rename);
      assert.strictEqual(
        firstHeaderText(),
        strings.commander.changeCurrentName,
      );

      await press('Tab', { ctrlKey: true });
      assert.strictEqual(activeTabLabel(), strings.commander.changeTabs.dates);
      assert.strictEqual(
        doc.activeElement,
        doc.querySelector('[role="tab"][aria-selected="true"]'),
      );
      assert.strictEqual(firstHeaderText(), strings.commander.changeName);

      await press('Tab', { ctrlKey: true });
      assert.strictEqual(
        activeTabLabel(),
        strings.commander.changeTabs.attributes,
      );
      assert.strictEqual(
        doc.activeElement,
        doc.querySelector('[role="tab"][aria-selected="true"]'),
      );
      assert.strictEqual(firstHeaderText(), strings.commander.changeName);

      await press('Tab', { ctrlKey: true });
      assert.strictEqual(activeTabLabel(), strings.commander.changeTabs.images);
      assert.strictEqual(
        doc.activeElement,
        doc.querySelector('[role="tab"][aria-selected="true"]'),
      );
      assert.strictEqual(firstHeaderText(), strings.commander.changeName);

      await press('Tab', { ctrlKey: true });
      assert.strictEqual(activeTabLabel(), strings.commander.changeTabs.rename);

      await press('Tab', { ctrlKey: true, shiftKey: true });
      assert.strictEqual(activeTabLabel(), strings.commander.changeTabs.images);
      assert.strictEqual(
        doc.activeElement,
        doc.querySelector('[role="tab"][aria-selected="true"]'),
      );
    });
  });

  test('renders Images tab controls, restores last config, handles formats, copy collisions, sorting, presets, and submits applyChangeImages', async () => {
    await shownChangeFiles(
      async ({ window: win, document: doc, send, click, asked }) => {
        for (const [prop, size] of [
          ['offsetWidth', 600],
          ['offsetHeight', 320],
          ['clientWidth', 600],
          ['clientHeight', 320],
        ] as const) {
          Object.defineProperty(win.HTMLElement.prototype, prop, {
            configurable: true,
            get: () => size,
          });
        }
        win.HTMLElement.prototype.getBoundingClientRect = function (
          this: HTMLElement,
        ) {
          const height = this.classList.contains('virtual-row') ? 24 : 320;
          return {
            x: 0,
            y: 0,
            left: 0,
            top: 0,
            right: 600,
            bottom: height,
            width: 600,
            height,
            toJSON: () => ({}),
          };
        };

        await send({
          type: 'changeFilesOpened',
          tab: 't1',
          side: 'right',
          folder: 'C:\\Photos',
          initialTab: 'images',
          items: [
            {
              relative: 'big.jpg',
              name: 'big.jpg',
              folder: false,
              size: 9_000_000,
              media: {
                writeKind: 'image',
                width: 5712,
                height: 4284,
                orientation: 6,
              },
            },
            {
              relative: 'already.jpg',
              name: 'already.jpg',
              folder: false,
              size: 2_900_000,
              media: { writeKind: 'image', width: 3024, height: 4032 },
            },
            {
              relative: 'clip.mov',
              name: 'clip.mov',
              folder: false,
              size: 40_000_000,
              media: { writeKind: 'video', width: 1920, height: 1080 },
            },
          ],
          existingRelatives: [
            'big.jpg',
            'already.jpg',
            'clip.mov',
            'big-resized.jpg',
          ],
          recent: [],
          lastImageConfig: {
            ...defaultImageConfig,
            width: 4032,
            height: 4032,
            quality: 66,
          },
          canUndo: false,
          mediaLoading: false,
        });

        const qualityInput = doc.querySelector<HTMLInputElement>(
          `input[aria-label="${strings.commander.changeImageQuality}"]`,
        );
        assert.ok(qualityInput);
        assert.strictEqual(qualityInput.value, '66');
        assert.strictEqual(qualityInput.disabled, false);

        const cells = [...doc.querySelectorAll('.change-cell-changed')].map(
          (el) => el.textContent,
        );
        assert.deepStrictEqual(cells, [
          '3024 × 4032 · JPEG 66%',
          '3024 × 4032 · JPEG 66%',
        ]);

        const submit = doc.querySelector<HTMLButtonElement>(
          '.change-popup button[type="submit"]',
        );
        assert.ok(submit);
        assert.strictEqual(submit.disabled, false);
        assert.strictEqual(
          submit.textContent,
          strings.commander.changeApplyImages(2, false),
        );

        await click(submit);
        const applied = asked('applyChangeImages');
        assert.strictEqual(applied.length, 1);
        assert.strictEqual(applied[0]?.config.quality, 66);
        assert.deepStrictEqual(applied[0]?.relatives, [
          'big.jpg',
          'already.jpg',
          'clip.mov',
        ]);

        const pngRadio = [
          ...doc.querySelectorAll<HTMLButtonElement>('[role="radio"]'),
        ].find(
          (btn) => btn.textContent === strings.commander.changeImageFormats.png,
        );
        assert.ok(pngRadio);
        await click(pngRadio);
        assert.strictEqual(qualityInput.disabled, true);

        const keepRadio = [
          ...doc.querySelectorAll<HTMLButtonElement>('[role="radio"]'),
        ].find(
          (btn) =>
            btn.textContent === strings.commander.changeImageFormats.keep,
        );
        assert.ok(keepRadio);
        await click(keepRadio);
        assert.strictEqual(qualityInput.disabled, false);

        const copyRadio = [
          ...doc.querySelectorAll<HTMLButtonElement>('[role="radio"]'),
        ].find(
          (btn) =>
            btn.textContent === strings.commander.changeImageOutputs.copy,
        );
        assert.ok(copyRadio);
        await click(copyRadio);
        assert.strictEqual(submit.disabled, true);
        assert.ok(
          doc
            .querySelector('.change-status-error')
            ?.textContent?.includes(strings.commander.changeImageExists),
        );

        const suffixInput = doc.querySelector<HTMLInputElement>(
          '.change-suffix-input',
        );
        assert.ok(suffixInput);
        await act(async () => {
          setInputValue(win, suffixInput, '-small');
        });
        assert.strictEqual(submit.disabled, false);
        assert.strictEqual(
          submit.textContent,
          strings.commander.changeApplyImages(2, true),
        );

        const sizeSortButton = doc.querySelector<HTMLButtonElement>(
          '.change-header-meta .change-image-size-col',
        );
        assert.ok(sizeSortButton);
        await click(sizeSortButton);
        const sortedNames = [
          ...doc.querySelectorAll('.change-cell-left .change-cell-name'),
        ].map((el) => el.textContent);
        assert.deepStrictEqual(sortedNames, [
          'already.jpg',
          'big.jpg',
          'clip.mov',
        ]);

        const dimsSortButton = doc.querySelector<HTMLButtonElement>(
          '.change-header-meta .change-image-dims-col',
        );
        assert.ok(dimsSortButton);
        await click(dimsSortButton);
        const sortedByDims = [
          ...doc.querySelectorAll('.change-cell-left .change-cell-name'),
        ].map((el) => el.textContent);
        assert.deepStrictEqual(sortedByDims, [
          'clip.mov',
          'already.jpg',
          'big.jpg',
        ]);

        const presetsButton = [
          ...doc.querySelectorAll<HTMLButtonElement>('.menu-button-trigger'),
        ].find((button) =>
          button.textContent?.includes(strings.commander.changePresetsButton),
        );
        assert.ok(presetsButton);
        await click(presetsButton);
        const savePresetItem = [
          ...doc.querySelectorAll<HTMLButtonElement>('.menu button'),
        ].find((button) =>
          button.textContent?.includes(strings.commander.changeSavePreset),
        );
        assert.ok(savePresetItem);
        await click(savePresetItem);
        const presetInput = doc.querySelector<HTMLInputElement>(
          `[role="dialog"][aria-label="${strings.commander.changePresetPromptTitle}"] input`,
        );
        assert.ok(presetInput);
        await act(async () => {
          setInputValue(win, presetInput, 'iPhone 4K');
        });
        const confirmSave = doc.querySelector<HTMLButtonElement>(
          `[role="dialog"][aria-label="${strings.commander.changePresetPromptTitle}"] button[type="submit"]`,
        );
        assert.ok(confirmSave);
        await click(confirmSave);
        const savedPresets = asked('saveImagePreset');
        assert.strictEqual(savedPresets.length, 1);
        assert.strictEqual(savedPresets[0]?.preset.name, 'iPhone 4K');
        assert.strictEqual(savedPresets[0]?.preset.quality, 66);
        assert.strictEqual(asked('saveRenamePreset').length, 0);
      },
    );
  });

  test('flags invalid numeric inputs, waits for mediaLoading, and disables sorting while busy', async () => {
    await shownChangeFiles(async ({ window: win, document: doc, send }) => {
      await send({
        type: 'changeFilesOpened',
        tab: 't1',
        side: 'right',
        folder: 'C:\\Photos',
        initialTab: 'images',
        items: [
          {
            relative: 'big.jpg',
            name: 'big.jpg',
            folder: false,
            size: 4_000_000,
            media: { writeKind: 'image', width: 4000, height: 3000 },
          },
        ],
        existingRelatives: ['big.jpg'],
        recent: [],
        canUndo: false,
        mediaLoading: true,
      });

      const submit = doc.querySelector<HTMLButtonElement>(
        '.change-popup button[type="submit"]',
      );
      assert.ok(submit);
      assert.strictEqual(submit.disabled, true);
      assert.ok(
        doc
          .querySelector('.change-summary')
          ?.textContent?.includes('reading metadata'),
      );

      await send({
        type: 'changeFilesMedia',
        tab: 't1',
        media: {
          'big.jpg': {
            writeKind: 'image',
            width: 4000,
            height: 3000,
            orientation: 1,
          },
        },
      });
      assert.strictEqual(submit.disabled, false);

      const widthInput = doc.querySelector<HTMLInputElement>(
        `input[aria-label="${strings.commander.changeImageWidthLabel}"]`,
      );
      const qualityInput = doc.querySelector<HTMLInputElement>(
        `input[aria-label="${strings.commander.changeImageQuality}"]`,
      );
      assert.ok(widthInput && qualityInput);

      await act(async () => {
        setInputValue(win, widthInput, '0');
      });
      assert.strictEqual(widthInput.getAttribute('aria-invalid'), 'true');
      assert.strictEqual(submit.disabled, true);
      assert.strictEqual(
        doc.querySelector('.change-summary')?.textContent,
        strings.commander.changeImageInvalidSize,
      );

      await act(async () => {
        setInputValue(win, widthInput, '2000');
        setInputValue(win, qualityInput, '');
      });
      assert.strictEqual(widthInput.getAttribute('aria-invalid'), null);
      assert.strictEqual(qualityInput.getAttribute('aria-invalid'), 'true');
      assert.strictEqual(submit.disabled, true);
      assert.strictEqual(
        doc.querySelector('.change-summary')?.textContent,
        strings.commander.changeImageInvalidQuality,
      );

      await act(async () => {
        setInputValue(win, qualityInput, '66');
      });
      assert.strictEqual(qualityInput.getAttribute('aria-invalid'), null);
      assert.strictEqual(submit.disabled, false);

      await send({
        type: 'changeFilesProgress',
        tab: 't1',
        progress: { kind: 'images', done: 0, total: 1, current: 'big.jpg' },
      });
      const sortButtons = [
        ...doc.querySelectorAll<HTMLButtonElement>('.change-sort-button'),
      ];
      assert.ok(sortButtons.length > 0);
      assert.ok(sortButtons.every((button) => button.disabled));
    });
  });
});
