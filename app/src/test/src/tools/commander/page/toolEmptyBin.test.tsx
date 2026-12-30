import * as assert from 'node:assert';
import { act } from 'react';
import { suite, test } from 'vitest';
import { setKeyPlatform } from '../../../../../lib/shared/keymap';
import type { CommanderToWebviewOf } from '../../../../../tools/commander/shared/protocol';
import { CommanderTool } from '../../../../../tools/commander/page/tool';
import {
  commanderSettings,
  inCommanderTool,
  listingOf,
} from './commanderToolFixtures';

function settingsFor(platform: string): CommanderToWebviewOf<'settings'> {
  assert.strictEqual(commanderSettings.type, 'settings');
  return { ...commanderSettings, platform };
}

suite('Commander empty bin shortcut and confirmation', () => {
  test('triggers askEmptyBin on Mod+Shift+Delete, ignores Ctrl+Shift+Backspace without preventing default on Windows, ignores inputs, and sends emptyBin on confirm or cancel', () =>
    inCommanderTool(
      CommanderTool,
      async ({ posted, send, window, document }) => {
        setKeyPlatform('win32');
        try {
          await send(settingsFor('win32'));
          await send({ type: 'show', tab: 'c1' });
          await send(listingOf('c1', 'left', 'C:\\a', ['one.txt']));
          await send(listingOf('c1', 'right', 'C:\\b', ['two.txt']));
          posted.length = 0;

          const backspaceEvent = new window.KeyboardEvent('keydown', {
            key: 'Backspace',
            ctrlKey: true,
            shiftKey: true,
            bubbles: true,
            cancelable: true,
          });
          act(() => {
            window.dispatchEvent(backspaceEvent);
          });
          assert.strictEqual(backspaceEvent.defaultPrevented, false);
          assert.deepStrictEqual(
            posted.filter((message) => message.type === 'askEmptyBin'),
            [],
          );

          const input = document.createElement('input');
          document.body.append(input);
          act(() => {
            input.dispatchEvent(
              new window.KeyboardEvent('keydown', {
                key: 'Delete',
                ctrlKey: true,
                shiftKey: true,
                bubbles: true,
                cancelable: true,
              }),
            );
          });
          input.remove();
          assert.deepStrictEqual(
            posted.filter((message) => message.type === 'askEmptyBin'),
            [],
          );

          act(() => {
            window.dispatchEvent(
              new window.KeyboardEvent('keydown', {
                key: 'Delete',
                ctrlKey: true,
                shiftKey: true,
                bubbles: true,
                cancelable: true,
              }),
            );
          });
          assert.deepStrictEqual(
            posted.filter((message) => message.type === 'askEmptyBin'),
            [{ type: 'askEmptyBin', tab: 'c1' }],
          );

          await send({
            type: 'askEmptyBin',
            ask: 7,
            summary: {
              items: 5,
              bytes: 3072,
              volumes: [
                { location: 'C:\\', items: 3, bytes: 2048 },
                { location: 'D:\\', items: 2, bytes: 1024 },
              ],
            },
          });
          const dialog = document.querySelector<HTMLElement>(
            '[role="dialog"][aria-label="Empty Recycle Bin"]',
          );
          assert.ok(dialog);
          assert.match(dialog.textContent ?? '', /C:\\/);
          assert.match(dialog.textContent ?? '', /3 items, 2\.0 KB/);
          assert.match(dialog.textContent ?? '', /D:\\/);
          assert.match(dialog.textContent ?? '', /Total/);

          const confirm = dialog.querySelector<HTMLButtonElement>(
            '.confirm-button.default',
          );
          assert.ok(confirm);
          act(() => confirm.click());
          assert.deepStrictEqual(
            posted.filter((message) => message.type === 'emptyBin'),
            [{ type: 'emptyBin', ask: 7, confirm: true }],
          );
          assert.strictEqual(
            document.querySelector(
              '[role="dialog"][aria-label="Empty Recycle Bin"]',
            ),
            null,
          );

          await send({
            type: 'askEmptyBin',
            ask: 8,
            summary: { items: 1, bytes: 512, volumes: [] },
          });
          const second = document.querySelector<HTMLElement>(
            '[role="dialog"][aria-label="Empty Recycle Bin"]',
          );
          assert.ok(second);
          const cancel = second.querySelector<HTMLButtonElement>(
            '.confirm-button:not(.default)',
          );
          assert.ok(cancel);
          act(() => cancel.click());
          assert.deepStrictEqual(
            posted.filter((message) => message.type === 'emptyBin'),
            [
              { type: 'emptyBin', ask: 7, confirm: true },
              { type: 'emptyBin', ask: 8, confirm: false },
            ],
          );
        } finally {
          setKeyPlatform('linux');
        }
      },
    ));

  test('also triggers askEmptyBin on Cmd+Shift+Backspace on macOS and dismisses on cancelEmptyBin, hide, or switching Commander tabs', () =>
    inCommanderTool(
      CommanderTool,
      async ({ posted, send, window, document }) => {
        setKeyPlatform('darwin');
        try {
          await send(settingsFor('darwin'));
          await send({ type: 'show', tab: 'c1' });
          await send(listingOf('c1', 'left', '/a', ['one.txt']));
          await send(listingOf('c1', 'right', '/b', ['two.txt']));
          posted.length = 0;

          act(() => {
            window.dispatchEvent(
              new window.KeyboardEvent('keydown', {
                key: 'Backspace',
                metaKey: true,
                shiftKey: true,
                bubbles: true,
                cancelable: true,
              }),
            );
          });
          assert.deepStrictEqual(
            posted.filter((message) => message.type === 'askEmptyBin'),
            [{ type: 'askEmptyBin', tab: 'c1' }],
          );

          await send({
            type: 'askEmptyBin',
            ask: 9,
            summary: { items: 2, bytes: undefined, volumes: [] },
          });
          assert.ok(
            document.querySelector('[role="dialog"][aria-label="Empty Trash"]'),
          );
          await send({ type: 'cancelEmptyBin', ask: 9 });
          assert.strictEqual(
            document.querySelector('[role="dialog"][aria-label="Empty Trash"]'),
            null,
          );

          await send({
            type: 'askEmptyBin',
            ask: 10,
            summary: { items: 2, bytes: undefined, volumes: [] },
          });
          assert.ok(
            document.querySelector('[role="dialog"][aria-label="Empty Trash"]'),
          );
          await send({ type: 'hide' });
          assert.strictEqual(
            document.querySelector('[role="dialog"][aria-label="Empty Trash"]'),
            null,
          );

          await send({ type: 'show', tab: 'c1' });
          await send({
            type: 'askEmptyBin',
            ask: 11,
            summary: { items: 2, bytes: undefined, volumes: [] },
          });
          assert.ok(
            document.querySelector('[role="dialog"][aria-label="Empty Trash"]'),
          );
          await send({ type: 'show', tab: 'c2' });
          assert.strictEqual(
            document.querySelector('[role="dialog"][aria-label="Empty Trash"]'),
            null,
          );
        } finally {
          setKeyPlatform('linux');
        }
      },
    ));
});
