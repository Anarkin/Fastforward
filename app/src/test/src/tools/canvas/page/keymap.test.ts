import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import {
  clicked,
  pressed,
  setKeyPlatform,
  usesMacKeys,
} from '../../../../../lib/shared/keymap';
import { canvasKeymap } from '../../../../../tools/canvas/page/keymap';

const press = (modifiers: {
  shiftKey?: boolean;
  ctrlKey?: boolean;
  metaKey?: boolean;
}) => ({
  button: 0,
  shiftKey: false,
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  ...modifiers,
});

suite('Canvas keymap', () => {
  test('puts a node clicked with Shift in the selection or takes it out, as Excalidraw, tldraw and Figma do, and with Mod alike, a click alone selecting it alone', () => {
    const mod = usesMacKeys() ? { metaKey: true } : { ctrlKey: true };
    assert.deepStrictEqual(
      [
        clicked(canvasKeymap.select, press({})),
        clicked(canvasKeymap.select, press({ shiftKey: true })),
        clicked(canvasKeymap.select, press(mod)),
      ],
      ['one', 'toggle', 'toggle'],
    );
  });

  test('toggles the grid on Ctrl+G on every platform, whether typing in a field or not', () => {
    const wasMac = usesMacKeys();
    const ctrlG = {
      key: 'g',
      code: 'KeyG',
      ctrlKey: true,
      metaKey: false,
      altKey: false,
      shiftKey: false,
    };
    const metaG = { ...ctrlG, ctrlKey: false, metaKey: true };
    try {
      for (const platform of ['win32', 'darwin']) {
        setKeyPlatform(platform);
        assert.strictEqual(
          pressed(canvasKeymap.showGrid, ctrlG, false),
          true,
          platform,
        );
        assert.strictEqual(
          pressed(canvasKeymap.showGrid, ctrlG, true),
          true,
          platform,
        );
        assert.strictEqual(
          pressed(canvasKeymap.showGrid, metaG, false),
          undefined,
          platform,
        );
      }
    } finally {
      setKeyPlatform(wasMac ? 'darwin' : 'linux');
    }
  });
});
