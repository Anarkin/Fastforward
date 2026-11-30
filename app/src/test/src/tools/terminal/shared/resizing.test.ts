import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { Terminal } from '@xterm/headless';
import { UnicodeGraphemesAddon } from '../../../../../tools/terminal/main/graphemes';
import { resizeKeepingCursor } from '../../../../../tools/terminal/shared/resizing';

async function terminalWith(
  text: string,
  { columns = 30, rows = 8, reflowCursorLine = true } = {},
): Promise<Terminal> {
  const terminal = new Terminal({
    cols: columns,
    rows,
    scrollback: 50,
    allowProposedApi: true,
    reflowCursorLine,
  });
  terminal.loadAddon(new UnicodeGraphemesAddon());
  await new Promise<void>((resolve) => terminal.write(text, resolve));
  return terminal;
}

function underCursor({ buffer: { active } }: Terminal): string {
  const line = active.getLine(active.baseY + active.cursorY);
  return line?.getCell(active.cursorX)?.getChars() ?? '';
}

const at = ({ buffer: { active } }: Terminal) => [
  active.cursorX,
  active.cursorY,
];

const prompt = 'files> echo one two three four';

suite('Terminal resizing', () => {
  test('keeps the cursor after the text typed as the terminal narrows and widens, as PowerShell draws it again only at the next key, so it stood in the midst of the text', async () => {
    const typed = 'files> echo one two';
    const terminal = await terminalWith(typed);
    resizeKeepingCursor(terminal, 12, 8);
    assert.deepStrictEqual(at(terminal), [typed.length - 12, 1]);
    resizeKeepingCursor(terminal, 5, 8);
    assert.deepStrictEqual(at(terminal), [typed.length % 5, 3]);
    resizeKeepingCursor(terminal, 30, 8);
    assert.deepStrictEqual(at(terminal), [typed.length, 0]);
    terminal.dispose();
  });

  test('keeps the cursor on the character it is on within the text, a wide one wrapped early, lines dropped off the top of a full scrollback and suggestions drawn below it alike, at every width', async () => {
    const suggestion = 'a suggestion below the prompt';
    const scrolled = Array.from({ length: 20 }, (_, line) =>
      `line ${line} `.repeat(4),
    ).join('\r\n');
    for (const [text, back, character] of [
      [prompt, 14, 't'],
      ['files> 日本語テキスト漢字 end', 8, '漢'],
      [`${scrolled}\r\n${prompt}`, 14, 't'],
      [`${prompt}\r\n\r\n${suggestion}\x1b[2A\r\x1b[30C`, 14, 't'],
      [`${scrolled}\r\n${prompt}\r\n${suggestion}\x1b[A\r\x1b[30C`, 14, 't'],
    ] as const) {
      const terminal = await terminalWith(`${text}\x1b[${back}D`, {
        columns: 40,
      });
      const before = underCursor(terminal);
      assert.strictEqual(before, character, text);
      for (const columns of [33, 21, 20, 13, 9, 22, 11, 40]) {
        resizeKeepingCursor(terminal, columns, 8);
        assert.strictEqual(underCursor(terminal), before, `${columns}`);
      }
      terminal.dispose();
    }
  });

  test('writes what comes after a resize where the cursor is, what was still to be drawn as it was resized too', async () => {
    const terminal = await terminalWith('files> echo one');
    terminal.write(' two');
    resizeKeepingCursor(terminal, 12, 8);
    await new Promise<void>((resolve) => terminal.write(' three', resolve));
    resizeKeepingCursor(terminal, 30, 8);
    assert.strictEqual(
      terminal.buffer.active.getLine(0)?.translateToString(true),
      'files> echo one two three',
    );
    terminal.dispose();
  });

  test('leaves the cursor to xterm.js where the shells draw the prompt again, on the screen of a full-screen program, and as only the rows change', async () => {
    for (const [text, reflowCursorLine, columns] of [
      ['files> echo one two', false, 12],
      ['\x1b[?1049hfiles> echo one two', true, 12],
      ['files> echo one two', true, 30],
    ] as const) {
      const terminal = await terminalWith(text, { reflowCursorLine });
      const plain = await terminalWith(text, { reflowCursorLine });
      resizeKeepingCursor(terminal, columns, 6);
      plain.resize(columns, 6);
      assert.deepStrictEqual(at(terminal), at(plain));
      terminal.dispose();
      plain.dispose();
    }
  });
});
