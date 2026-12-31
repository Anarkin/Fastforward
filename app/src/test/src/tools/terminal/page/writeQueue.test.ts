import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { defaultCursorLook } from '../../../../../lib/shared/cursorSettings';
import { TerminalView } from '../../../../../tools/terminal/page/view';
import { noop } from '../../../../helpers/fixtures';
import {
  posingAsXterm,
  QuietAddon,
  QuietTerminal,
  withPage,
} from './viewFixtures';

suite('Terminal view write chunking', () => {
  test('chunks large screen snapshots sequentially and queues arriving output behind them so WriteBuffer stays bounded and acks stay ordered', () => {
    withPage((screen) => {
      const posted: unknown[] = [];
      const written: string[] = [];
      const callbacks: (() => void)[] = [];
      const scrolled: number[] = [];
      const xterm = posingAsXterm({
        Terminal: class extends QuietTerminal {
          readonly cols = 80;
          readonly rows = 24;
          readonly options = {};
          loadAddon() {}
          attachCustomKeyEventHandler() {}
          onData() {}
          onResize() {}
          open() {}
          focus() {}
          reset() {}
          getSelectionPosition() {
            return undefined;
          }
          clearSelection() {}
          scrollToLine(line: number) {
            scrolled.push(line);
          }
          write(data: string, callback?: () => void) {
            written.push(data);
            if (callback !== undefined) {
              callbacks.push(callback);
            }
          }
          dispose() {}
        },
        WebglAddon: QuietAddon,
        UnicodeGraphemesAddon: QuietAddon,
      });
      const view = new TerminalView(xterm, screen, {
        tab: '1',
        scrollback: 1000,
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
      posted.length = 0;

      const huge = 'a'.repeat(2_200_000);
      view.receive({
        type: 'screen',
        tab: '1',
        data: huge,
        top: 7,
        exited: false,
      });
      assert.strictEqual(written.length, 1);
      assert.ok((written[0]?.length ?? Infinity) < huge.length);

      view.receive({
        type: 'output',
        tab: '1',
        data: 'live',
      });
      assert.strictEqual(written.length, 1);

      while (callbacks.length > 0) {
        callbacks.shift()?.();
      }
      assert.strictEqual(written.join(''), `\x1b[?25h${huge}live`);
      assert.deepStrictEqual(scrolled, [7]);
      assert.deepStrictEqual(posted, [{ type: 'ack', tab: '1', chars: 4 }]);

      written.length = 0;
      scrolled.length = 0;
      posted.length = 0;
      view.receive({
        type: 'screen',
        tab: '1',
        data: 'b'.repeat(2_200_000),
        top: 2,
        exited: false,
      });
      view.receive({ type: 'output', tab: '1', data: 'stale' });
      const staleCallback = callbacks.shift();
      view.receive({
        type: 'screen',
        tab: '1',
        data: 'fresh',
        top: 9,
        exited: false,
      });
      staleCallback?.();
      while (callbacks.length > 0) {
        callbacks.shift()?.();
      }
      assert.strictEqual(written.at(-1), '\x1b[?25hfresh');
      assert.deepStrictEqual(scrolled, [9]);
      assert.deepStrictEqual(posted, []);
      view.dispose();
    });
  });
});
