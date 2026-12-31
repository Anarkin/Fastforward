import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { defaultCursorLook } from '../../../../../lib/shared/cursorSettings';
import { TerminalView } from '../../../../../tools/terminal/page/view';
import { noop } from '../../../../helpers/fixtures';
import {
  posingAsXterm,
  quiet,
  QuietAddon,
  QuietTerminal,
  withPage,
} from './viewFixtures';

const viewOptions = (posted: unknown[]) => ({
  tab: '1',
  scrollback: 20,
  minimumContrastRatio: 4.5,
  windowsPty: undefined,
  post: (message: unknown) => posted.push(message),
  onCopy: noop,
  scrolling: () => ({ wheelRows: 3, smooth: false, smoothSnap: true }),
  zoomed: () => false,
  cursor: defaultCursorLook,
  onFind: noop,
  onFound: noop,
});

suite('Reports a program asks the terminal for', () => {
  test('sends the program a mouse report it asked for in the oldest form, which is bytes rather than text, as its clicks and wheel did nothing', () => {
    withPage((screen) => {
      const posted: unknown[] = [];
      let report: (data: string) => void = noop;
      const view = new TerminalView(
        posingAsXterm({
          Terminal: class extends QuietTerminal {
            readonly cols = 80;
            readonly rows = 24;
            readonly options = {};
            override onBinary = (listener: (data: string) => void) => {
              report = listener;
              return quiet();
            };
            loadAddon() {}
            attachCustomKeyEventHandler() {}
            onData() {}
            onResize() {}
            open() {}
            focus() {}
            dispose() {}
          },
          WebglAddon: QuietAddon,
          UnicodeGraphemesAddon: QuietAddon,
        }),
        screen,
        viewOptions(posted),
      );
      posted.length = 0;
      report('\x1b[M !!');
      view.receive({ type: 'exited', tab: '1' });
      report('\x1b[M !!');
      assert.deepStrictEqual(posted, [
        { type: 'inputBytes', tab: '1', data: '\x1b[M !!' },
      ]);
      view.dispose();
    });
  });

  test('resets theme before writing a screen snapshot and updates only cursor color when toggling page-drawn cursor styles', () => {
    withPage((screen) => {
      const events: string[] = [];
      const colors = {
        background: { css: '#112233', rgba: 0x112233ff },
        foreground: { css: '#eeeeee', rgba: 0xeeeeeeff },
        cursor: { css: '#ff0000', rgba: 0xff0000ff },
      };
      let csiQ: ((params: (number | number[])[]) => boolean) | undefined;
      let themeWrites = 0;
      const optionsObj: { theme?: unknown } = {};
      Object.defineProperty(optionsObj, 'theme', {
        enumerable: true,
        configurable: true,
        get: () => undefined,
        set: () => {
          themeWrites += 1;
          events.push('setTheme');
        },
      });
      const view = new TerminalView(
        posingAsXterm({
          Terminal: class extends QuietTerminal {
            readonly cols = 80;
            readonly rows = 24;
            readonly options = optionsObj;
            readonly _core = {
              _themeService: {
                modifyColors(callback: (c: typeof colors) => void) {
                  events.push('modifyColors');
                  callback(colors);
                },
              },
            };
            override readonly parser = {
              registerCsiHandler: (
                ident?: { intermediates?: string; final?: string },
                handler?: (params: (number | number[])[]) => boolean,
              ) => {
                if (ident?.intermediates === ' ' && ident.final === 'q') {
                  csiQ = handler;
                }
                return quiet();
              },
              registerEscHandler: quiet,
            };
            loadAddon() {}
            attachCustomKeyEventHandler() {}
            onData() {}
            onResize() {}
            open() {}
            focus() {}
            reset() {
              events.push('reset');
            }
            write(data: string, done?: () => void) {
              events.push(`write:${data}`);
              done?.();
            }
            scrollToLine() {}
            getSelectionPosition() {
              return undefined;
            }
            select() {}
            registerMarker() {
              return { line: 0, isDisposed: false, dispose: noop };
            }
            dispose() {}
          },
          WebglAddon: QuietAddon,
          UnicodeGraphemesAddon: QuietAddon,
        }),
        screen,
        viewOptions([]),
      );
      events.length = 0;
      themeWrites = 0;

      view.receive({
        type: 'screen',
        tab: '1',
        data: 'hello',
        exited: false,
      });
      assert.deepStrictEqual(events, [
        'reset',
        'setTheme',
        'write:\x1b[?25hhello',
      ]);

      const themeWritesBefore = themeWrites;
      colors.background = { css: '#001122', rgba: 0x001122ff };
      colors.cursor = { css: '#00ff00', rgba: 0x00ff00ff };
      csiQ?.([4]);
      assert.strictEqual(themeWrites, themeWritesBefore);
      assert.deepStrictEqual(colors.cursor, colors.background);
      csiQ?.([2]);
      assert.strictEqual(themeWrites, themeWritesBefore);
      assert.deepStrictEqual(colors.cursor, {
        css: '#00ff00',
        rgba: 0x00ff00ff,
      });
      view.dispose();
    });
  });
});
