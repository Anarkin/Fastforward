import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import {
  CursorThemeColor,
  opaqueHexOf,
  terminalTheme,
  withHiddenCursor,
} from '../../../../../tools/terminal/page/theme';

suite('Terminal theme', () => {
  test('takes the colors of the terminal from the theme, the cursor in the cursor colors of the theme', () => {
    const theme = terminalTheme((color) => `resolved ${color}`);
    assert.deepStrictEqual(
      [theme.background, theme.cursor, theme.cursorAccent, theme.brightWhite],
      [
        'resolved var(--color-terminal-background)',
        'resolved var(--color-cursor)',
        'resolved var(--color-cursor-text)',
        'resolved var(--color-terminal-bright-white)',
      ],
    );
    assert.strictEqual(Object.keys(theme).length, 21);
  });

  test('hides the cursor of xterm.js behind the one the page draws by the color of the background, an opaque one, as xterm.js reads a see-through cursor as white', () => {
    assert.deepStrictEqual(
      withHiddenCursor({
        background: '#111',
        foreground: '#ccc',
        cursor: '#06c',
      }),
      { background: '#111', foreground: '#ccc', cursor: '#111' },
    );
  });

  test('hands the search a see-through color of a find match laid over the ground of the terminal, as the page blends a fill, and a color the page resolves as a color of srgb, rather than the color without its share or no color at all', () => {
    assert.deepStrictEqual(
      [
        opaqueHexOf('rgba(255, 238, 102, 0.5)', [0, 0, 0, 1]),
        opaqueHexOf('color(srgb 1 0.5 0 / 0.4)', [17, 17, 17, 1]),
        opaqueHexOf('rgb(255, 238, 102)', [17, 17, 17, 1]),
        opaqueHexOf('red', [17, 17, 17, 1]),
      ],
      ['#807733', '#703d0a', '#ffee66', undefined],
    );
  });

  test('CursorThemeColor re-masks cursor after OSC 11/12/111/112 dynamic color changes and restores latest cursor color when unmasked', () => {
    const bg1 = { css: '#111111', rgba: 0x111111ff };
    const bg2 = { css: '#222222', rgba: 0x222222ff };
    const cur1 = { css: '#0066cc', rgba: 0x0066ccff };
    const cur2 = { css: '#ffcc00', rgba: 0xffcc00ff };
    const colors = { background: bg1, cursor: cur1 };
    const listeners = new Set<(next: typeof colors) => void>();
    const fire = () => {
      for (const listener of listeners) {
        listener(colors);
      }
    };
    const themeService = {
      colors,
      onChangeColors: (listener: (next: typeof colors) => void) => {
        listeners.add(listener);
        return {
          dispose: () => {
            listeners.delete(listener);
          },
        };
      },
      modifyColors: (callback: (target: typeof colors) => void) => {
        callback(colors);
        fire();
      },
      restoreColor: (slot: number) => {
        if (slot === 257) {
          colors.background = bg1;
        } else if (slot === 258) {
          colors.cursor = cur1;
        }
        fire();
      },
    };
    const terminal = { _core: { _themeService: themeService } };
    const cursorColor = new CursorThemeColor(terminal);
    assert.strictEqual(cursorColor.sync(true), true);
    assert.strictEqual(colors.cursor, bg1);

    themeService.modifyColors((target) => {
      target.background = bg2;
    });
    assert.strictEqual(colors.cursor, bg2);

    themeService.modifyColors((target) => {
      target.cursor = cur2;
    });
    assert.strictEqual(colors.cursor, bg2);

    themeService.restoreColor(257);
    assert.strictEqual(colors.cursor, bg1);

    assert.strictEqual(cursorColor.sync(false), true);
    assert.strictEqual(colors.cursor, cur2);

    assert.strictEqual(cursorColor.sync(true), true);
    assert.strictEqual(colors.cursor, bg1);
    themeService.restoreColor(258);
    assert.strictEqual(colors.cursor, bg1);
    assert.strictEqual(cursorColor.sync(false), true);
    assert.strictEqual(colors.cursor, cur1);

    cursorColor.dispose();
    assert.strictEqual(listeners.size, 0);
  });
});
