import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { CommanderTool } from '../../../../../tools/commander/page/tool';
import { inTool } from '../../../../helpers/toolFixtures';

suite('Commander global popups while inactive', () => {
  test('renders nothing when inactive and idle, but renders transfer, password, and update popups when inactive', () =>
    inTool('commander', CommanderTool, async (tool) => {
      await tool.shown(false);
      assert.strictEqual(tool.document.querySelector('main')?.innerHTML, '');

      await tool.send({
        type: 'askPassword',
        ask: 7,
        name: 'secret.zip',
        wrong: false,
      });
      assert.ok(tool.document.querySelector('.prompt-input') !== null);

      await tool.send({ type: 'cancelPassword', ask: 7 });
      assert.strictEqual(tool.document.querySelector('.prompt-input'), null);

      await tool.send({
        type: 'askUpdate',
        ask: 9,
        name: 'note.txt',
        archive: 'secret.zip',
      });
      assert.ok(tool.document.querySelector('.confirm-popup') !== null);

      await tool.send({ type: 'cancelUpdate', ask: 9 });
      assert.strictEqual(tool.document.querySelector('.confirm-popup'), null);

      await tool.send({
        type: 'transfer',
        view: {
          id: 1,
          move: false,
          items: 1,
          target: '/dest',
          progress: {
            files: 0,
            totalFiles: 1,
            bytes: 0,
            totalBytes: 10,
            current: 'a.txt',
          },
          stopping: false,
          clash: {
            asked: 1,
            name: 'a.txt',
            source: { size: 10, modified: 1 },
            target: { size: 20, modified: 2 },
            keptAs: 'a (2).txt',
          },
        },
      });
      assert.ok(tool.document.querySelector('.transfer-popup') !== null);
    }));
});
