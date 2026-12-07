import * as assert from 'node:assert';
import { act } from 'react';
import { suite, test } from 'vitest';
import { CommanderTool } from '../../../../../tools/commander/page/tool';
import {
  commanderSettings,
  inCommanderTool,
  listingOf,
} from './commanderToolFixtures';

suite('Commander mouse history with modal dialogs', () => {
  test('ignores mouse Back and Forward buttons while a modal dialog is open and handles them once closed', () =>
    inCommanderTool(
      CommanderTool,
      async ({ posted, send, window, document }) => {
        await send(commanderSettings);
        await send({ type: 'show', tab: 'c1' });
        await send(listingOf('c1', 'left', 'C:\\a', ['one.txt']));
        await send(listingOf('c1', 'right', 'C:\\b', ['two.txt']));
        posted.length = 0;

        const dialog = document.createElement('div');
        dialog.setAttribute('aria-modal', 'true');
        document.body.append(dialog);
        act(() => {
          window.dispatchEvent(
            new window.MouseEvent('mouseup', {
              button: 3,
              bubbles: true,
              cancelable: true,
            }),
          );
          window.dispatchEvent(
            new window.MouseEvent('mouseup', {
              button: 4,
              bubbles: true,
              cancelable: true,
            }),
          );
        });
        assert.deepStrictEqual(
          posted.filter((message) => message.type === 'step'),
          [],
        );

        dialog.remove();
        act(() => {
          window.dispatchEvent(
            new window.MouseEvent('mouseup', {
              button: 3,
              bubbles: true,
              cancelable: true,
            }),
          );
        });
        assert.deepStrictEqual(
          posted.filter((message) => message.type === 'step'),
          [{ type: 'step', tab: 'c1', side: 'right', step: -1 }],
        );
      },
    ));
});
