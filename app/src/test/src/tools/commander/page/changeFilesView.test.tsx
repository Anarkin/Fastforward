import * as assert from 'node:assert';
import { act } from 'react';
import { suite, test } from 'vitest';
import { strings } from '../../../../../lib/shared/strings';
import { defaultRenameConfig } from '../../../../../tools/commander/shared/changeFiles';
import { localOffsetOfDateParts } from '../../../../../tools/commander/shared/dateParts';
import { initialDatesForm } from '../../../../../tools/commander/page/changeFilesState';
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

suite('ChangeFilesView', () => {
  test('renders Change Files modal window with Rename, Dates, and Attributes tabs, computes live previews, and posts rename and close actions', async () => {
    await shownChangeFiles(
      async ({ window: win, document: doc, send, click, asked }) => {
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
              modified: new Date(2026, 9, 23, 7, 2, 45).getTime(),
              media: {
                writeKind: 'image',
                date: {
                  year: 2026,
                  month: 10,
                  day: 23,
                  hour: 7,
                  minute: 2,
                  second: 45,
                },
              },
              flags: {
                readOnly: false,
                hidden: false,
                system: false,
                archive: true,
              },
            },
            {
              relative: 'IMG_2.MOV',
              name: 'IMG_2.MOV',
              folder: false,
              modified: new Date(2026, 9, 23, 7, 3, 34).getTime(),
              media: {
                writeKind: 'video',
                date: {
                  year: 2026,
                  month: 10,
                  day: 23,
                  hour: 7,
                  minute: 3,
                  second: 34,
                },
              },
              flags: {
                readOnly: false,
                hidden: false,
                system: false,
                archive: true,
              },
            },
          ],
          recent: [
            {
              ...defaultRenameConfig,
              template: 'trip-[name][.ext]',
            },
          ],
          canUndo: false,
          mediaLoading: false,
        });

        assert.ok(doc.querySelector('.change-popup[role="dialog"]'));
        assert.ok(doc.querySelector('.commander-columns'));

        const templateInput = doc.querySelector<HTMLInputElement>(
          '.change-template-input',
        );
        assert.ok(templateInput);
        assert.strictEqual(templateInput.value, '[name][.ext]');

        await act(async () => {
          setInputValue(
            win,
            templateInput,
            '[media.date]--[media.time][.ext:lower]',
          );
        });

        const submit = doc.querySelector<HTMLButtonElement>(
          '.change-popup button[type="submit"]',
        );
        assert.ok(submit);
        assert.strictEqual(submit.disabled, false);
        assert.strictEqual(
          submit.textContent,
          strings.commander.changeRenameConfirm(2),
        );

        await click(submit);
        assert.strictEqual(asked('applyChangeRename').length, 1);

        const datesTab = [
          ...doc.querySelectorAll<HTMLButtonElement>('[role="tab"]'),
        ].find(
          (button) => button.textContent === strings.commander.changeTabs.dates,
        );
        assert.ok(datesTab);
        await click(datesTab);
        assert.ok(doc.querySelector('.change-date-input'));

        const attrTab = [
          ...doc.querySelectorAll<HTMLButtonElement>('[role="tab"]'),
        ].find(
          (button) =>
            button.textContent === strings.commander.changeTabs.attributes,
        );
        assert.ok(attrTab);
        await click(attrTab);
        assert.ok(doc.querySelector('.change-flag-button'));

        const closeButton = [
          ...doc.querySelectorAll<HTMLButtonElement>('.change-footer button'),
        ].find(
          (button) => button.textContent === strings.commander.changeClose,
        );
        assert.ok(closeButton);
        await click(closeButton);
        assert.strictEqual(asked('closeChangeFiles').length, 1);
      },
    );
  });

  test('opens Change Files on Ctrl+M with all marked items even when the cursor sits on the parent folder row', async () => {
    await shownChangeFiles(async ({ document: doc, press, asked }) => {
      const rightList = doc.querySelectorAll<HTMLElement>('.virtual-rows')[1];
      assert.ok(rightList);
      rightList.focus();
      await press('a', { ctrlKey: true });
      await press('m', { ctrlKey: true });
      const opened = asked('openChangeFiles');
      assert.strictEqual(opened.length, 1);
      assert.deepStrictEqual(opened[0].names, ['IMG_1.JPG', 'IMG_2.MOV']);
    });
  });

  test('preserves reordered rows on subset rename updates, renders structured invalid-name problems, sorts attributes by flags, types negative shifts, restores focus after PromptPopup, and stops busy work on Escape', async () => {
    await shownChangeFiles(
      async ({ window: win, document: doc, send, click, press, asked }) => {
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
          initialTab: 'rename',
          items: [
            {
              relative: 'a.txt',
              name: 'a.txt',
              folder: false,
              modified: new Date(2026, 9, 23, 7, 2, 45).getTime(),
              flags: {
                readOnly: false,
                hidden: false,
                system: false,
                archive: true,
              },
            },
            {
              relative: 'b.txt',
              name: 'b.txt',
              folder: false,
              modified: new Date(2026, 9, 23, 7, 3, 34).getTime(),
              flags: {
                readOnly: true,
                hidden: true,
                system: false,
                archive: true,
              },
            },
          ],
          recent: [],
          canUndo: false,
          mediaLoading: false,
        });

        const moveDownButtons = doc.querySelectorAll<HTMLButtonElement>(
          '.change-order-button',
        );
        await click(moveDownButtons[1]);
        const rowNamesBefore = () =>
          [...doc.querySelectorAll('.change-cell-left .change-cell-name')].map(
            (el) => el.textContent,
          );
        assert.deepStrictEqual(rowNamesBefore(), ['b.txt', 'a.txt']);

        await send({
          type: 'changeFilesUpdated',
          tab: 't1',
          items: [
            {
              relative: 'renamed-a.txt',
              name: 'renamed-a.txt',
              folder: false,
              modified: new Date(2026, 9, 23, 7, 2, 45).getTime(),
              flags: {
                readOnly: false,
                hidden: false,
                system: false,
                archive: true,
              },
            },
            {
              relative: 'b.txt',
              name: 'b.txt',
              folder: false,
              modified: new Date(2026, 9, 23, 7, 3, 34).getTime(),
              flags: {
                readOnly: true,
                hidden: true,
                system: false,
                archive: true,
              },
            },
          ],
          recent: [],
          canUndo: true,
          renamed: [{ from: 'a.txt', to: 'renamed-a.txt' }],
        });
        assert.deepStrictEqual(rowNamesBefore(), ['b.txt', 'renamed-a.txt']);
        assert.strictEqual(
          doc.querySelector('.change-row.selected .change-cell-name')
            ?.textContent,
          'renamed-a.txt',
        );

        const templateInput = doc.querySelector<HTMLInputElement>(
          '.change-template-input',
        );
        assert.ok(templateInput);
        await act(async () => {
          setInputValue(win, templateInput, 'bad/name');
        });
        const badge = doc.querySelector('.change-status-error .change-badge');
        assert.ok(badge);
        assert.ok((badge.textContent?.trim().length ?? 0) > 0);
        assert.strictEqual(
          badge.textContent?.includes('[object Object]'),
          false,
        );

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
          button.textContent?.includes(strings.commander.changePresetSave),
        );
        assert.ok(savePresetItem);
        await click(savePresetItem);
        const promptSelector = `[role="dialog"][aria-label="${strings.commander.changePresetPromptTitle}"]`;
        assert.ok(doc.querySelector(promptSelector));
        await press('Escape');
        assert.strictEqual(doc.querySelector(promptSelector), null);
        const popup = doc.querySelector<HTMLElement>('.change-popup');
        assert.ok(popup);
        assert.ok(popup.contains(doc.activeElement));

        const datesTab = [
          ...doc.querySelectorAll<HTMLButtonElement>('[role="tab"]'),
        ].find(
          (button) => button.textContent === strings.commander.changeTabs.dates,
        );
        assert.ok(datesTab);
        await click(datesTab);
        const shiftChoice = [
          ...doc.querySelectorAll<HTMLButtonElement>('[role="radio"]'),
        ].find(
          (button) =>
            button.textContent === strings.commander.changeDateActions.shift,
        );
        assert.ok(shiftChoice);
        await click(shiftChoice);
        const hoursInput =
          doc.querySelectorAll<HTMLInputElement>('.change-number')[1];
        assert.ok(hoursInput);
        await act(async () => {
          setInputValue(win, hoursInput, '-');
        });
        assert.strictEqual(hoursInput.value, '-');
        await act(async () => {
          setInputValue(win, hoursInput, '-2');
        });
        assert.strictEqual(hoursInput.value, '-2');

        const attrTab = [
          ...doc.querySelectorAll<HTMLButtonElement>('[role="tab"]'),
        ].find(
          (button) =>
            button.textContent === strings.commander.changeTabs.attributes,
        );
        assert.ok(attrTab);
        await click(attrTab);
        const flagsSortButton = doc.querySelector<HTMLButtonElement>(
          '.change-header-meta',
        );
        assert.ok(flagsSortButton);
        await click(flagsSortButton);
        assert.deepStrictEqual(rowNamesBefore(), ['renamed-a.txt', 'b.txt']);
        await click(flagsSortButton);
        assert.deepStrictEqual(rowNamesBefore(), ['b.txt', 'renamed-a.txt']);

        await send({
          type: 'changeFilesProgress',
          tab: 't1',
          progress: {
            kind: 'attributes',
            done: 1,
            total: 2,
            current: 'b.txt',
          },
        });
        await press('Escape');
        assert.strictEqual(asked('stopChangeFiles').length, 1);
        assert.strictEqual(asked('closeChangeFiles').length, 0);

        await send({
          type: 'changeFilesProgress',
          tab: 't1',
          progress: undefined,
        });
        await press('Escape');
        assert.strictEqual(asked('closeChangeFiles').length, 1);
      },
    );
  });

  test('preserves form edits, active tab, and custom row order when switching away and back to the same tab', async () => {
    await shownChangeFiles(
      async ({ window: win, document: doc, send, click }) => {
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

        const items = [
          {
            relative: 'a.jpg',
            name: 'a.jpg',
            folder: false,
            modified: new Date(2026, 9, 23, 7, 2, 45).getTime(),
          },
          {
            relative: 'b.jpg',
            name: 'b.jpg',
            folder: false,
            modified: new Date(2026, 9, 23, 7, 3, 34).getTime(),
          },
        ];
        await send({
          type: 'changeFilesOpened',
          tab: 't1',
          side: 'right',
          folder: 'C:\\Photos',
          initialTab: 'rename',
          items,
          recent: [],
          canUndo: false,
          mediaLoading: false,
        });

        const templateInput = doc.querySelector<HTMLInputElement>(
          '.change-template-input',
        );
        assert.ok(templateInput);
        await act(async () => {
          setInputValue(win, templateInput, 'trip-[name][.ext]');
        });

        const moveButtons = doc.querySelectorAll<HTMLButtonElement>(
          '.change-order-button',
        );
        await click(moveButtons[1]);

        const datesTab = [
          ...doc.querySelectorAll<HTMLButtonElement>('[role="tab"]'),
        ].find(
          (button) => button.textContent === strings.commander.changeTabs.dates,
        );
        assert.ok(datesTab);
        await click(datesTab);
        const dateInput =
          doc.querySelector<HTMLInputElement>('.change-date-input');
        assert.ok(dateInput);
        await act(async () => {
          setInputValue(win, dateInput, '2025-01-15');
        });

        await send({ type: 'show', tab: 't2' });
        assert.strictEqual(doc.querySelector('.change-popup'), null);

        await send({ type: 'show', tab: 't1' });
        await send({
          type: 'changeFilesOpened',
          tab: 't1',
          side: 'right',
          folder: 'C:\\Photos',
          initialTab: 'rename',
          items,
          recent: [],
          canUndo: false,
          mediaLoading: false,
          restore: true,
        });

        assert.strictEqual(
          doc.querySelector<HTMLInputElement>('.change-date-input')?.value,
          '2025-01-15',
        );
        const rowNames = [
          ...doc.querySelectorAll('.change-cell-left .change-cell-name'),
        ].map((el) => el.textContent);
        assert.deepStrictEqual(rowNames, ['b.jpg', 'a.jpg']);

        const renameTab = [
          ...doc.querySelectorAll<HTMLButtonElement>('[role="tab"]'),
        ].find(
          (button) =>
            button.textContent === strings.commander.changeTabs.rename,
        );
        assert.ok(renameTab);
        await click(renameTab);
        assert.strictEqual(
          doc.querySelector<HTMLInputElement>('.change-template-input')?.value,
          'trip-[name][.ext]',
        );

        await send({
          type: 'changeFilesOpened',
          tab: 't1',
          side: 'right',
          folder: 'C:\\Photos',
          initialTab: 'rename',
          items,
          recent: [],
          canUndo: false,
          mediaLoading: false,
        });
        assert.strictEqual(
          doc.querySelector<HTMLInputElement>('.change-template-input')?.value,
          '[name][.ext]',
        );
      },
    );
  });

  test('seeds initialDatesForm offsetMinutes from the local offset of an offset-less media date', () => {
    const winterDate = {
      year: 2026,
      month: 1,
      day: 15,
      hour: 12,
      minute: 0,
      second: 0,
    };
    const summerDate = {
      year: 2026,
      month: 8,
      day: 15,
      hour: 12,
      minute: 0,
      second: 0,
    };
    assert.strictEqual(
      initialDatesForm([
        {
          relative: 'winter.jpg',
          name: 'winter.jpg',
          folder: false,
          media: { writeKind: 'image', date: winterDate },
        },
      ]).offsetMinutes,
      localOffsetOfDateParts(winterDate),
    );
    assert.strictEqual(
      initialDatesForm([
        {
          relative: 'summer.jpg',
          name: 'summer.jpg',
          folder: false,
          media: { writeKind: 'image', date: summerDate },
        },
      ]).offsetMinutes,
      localOffsetOfDateParts(summerDate),
    );
  });
});
