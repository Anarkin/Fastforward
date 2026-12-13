import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { useBinding } from '../../../../lib/page/shortcuts';
import { bind } from '../../../../lib/shared/keymap';
import { mounted } from '../../../helpers/mounted';

const undo = bind(
  'Editing',
  'Undo',
  { 'Ctrl+Z': true, 'Mod+Z': true },
  { fields: true },
);

function Bound({
  leavesFields,
  onUndo,
}: {
  leavesFields: boolean;
  onUndo: () => void;
}) {
  useBinding(undo, onUndo, true, { leavesFields });
  return (
    <>
      <input />
      <textarea />
      <div className="drawn" tabIndex={0} />
    </>
  );
}

suite('Shortcuts pressed in a text box', () => {
  test('are left to the text box where their binding leaves them, as Ctrl+Z in the find bar of a canvas undid the canvas', async () => {
    for (const leavesFields of [false, true]) {
      const done: string[] = [];
      let at = '';
      await mounted(
        <Bound leavesFields={leavesFields} onUndo={() => done.push(at)} />,
        (main, window) => {
          for (at of ['input', 'textarea', '.drawn']) {
            main.querySelector(at)?.dispatchEvent(
              new window.KeyboardEvent('keydown', {
                key: 'z',
                code: 'KeyZ',
                ctrlKey: true,
                bubbles: true,
                cancelable: true,
              }),
            );
          }
        },
      );
      assert.deepStrictEqual(
        done,
        leavesFields ? ['.drawn'] : ['input', 'textarea', '.drawn'],
      );
    }
  });
});
