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
});
