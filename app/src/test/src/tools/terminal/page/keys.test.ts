import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { terminalKey } from '../../../../../tools/terminal/page/keys';
import { keyPress, withMacKeys } from '../../../../helpers/keys';

const ctrl = { ctrlKey: true };
const ctrlShift = { ctrlKey: true, shiftKey: true };

suite('Terminal keys', () => {
  test('leaves Ctrl+C to the shell to stop a command, unless text is selected, which it copies', () => {
    assert.strictEqual(terminalKey(keyPress('c', ctrl), false), 'shell');
    assert.strictEqual(terminalKey(keyPress('c', ctrl), true), 'copy');
  });

  test('copies on Ctrl+Shift+C, selected or not, and on Cmd+C on macOS', () => {
    assert.strictEqual(terminalKey(keyPress('C', ctrlShift), false), 'copy');
    assert.strictEqual(
      withMacKeys(() => terminalKey(keyPress('c', { metaKey: true }), true)),
      'copy',
    );
  });

  test('pastes on Ctrl+V and Ctrl+Shift+V, or Cmd+V on macOS without intercepting Cmd+Shift+V or Ctrl+Shift+V on macOS', () => {
    assert.strictEqual(terminalKey(keyPress('v', ctrl), false), 'paste');
    assert.strictEqual(terminalKey(keyPress('V', ctrlShift), false), 'paste');
    assert.strictEqual(
      withMacKeys(() => terminalKey(keyPress('v', { metaKey: true }), false)),
      'paste',
    );
    assert.strictEqual(
      withMacKeys(() =>
        terminalKey(keyPress('V', { metaKey: true, shiftKey: true }), false),
      ),
      'shell',
    );
    assert.strictEqual(
      withMacKeys(() => terminalKey(keyPress('V', ctrlShift), false)),
      'shell',
    );
  });

  test('goes on copying and pasting while the key is held, sending the shell nothing, as a held Ctrl+V typed ^V after the paste', () => {
    const held = { ...ctrl, repeat: true };
    assert.strictEqual(terminalKey(keyPress('v', held), false), 'paste');
    assert.strictEqual(terminalKey(keyPress('c', held), true), 'copy');
    assert.strictEqual(
      terminalKey(keyPress('C', { ...ctrlShift, repeat: true }), false),
      'copy',
    );
  });

  test('leaves switching, opening and closing tabs to the app, held down too, but Ctrl+T and Ctrl+W to the shell', () => {
    assert.strictEqual(terminalKey(keyPress('Tab', ctrl), false), 'app');
    assert.strictEqual(terminalKey(keyPress('Tab', ctrlShift), false), 'app');
    assert.strictEqual(
      terminalKey(keyPress('T', { ...ctrlShift, repeat: true }), false),
      'app',
    );
    assert.strictEqual(terminalKey(keyPress('W', ctrlShift), false), 'app');
    assert.strictEqual(terminalKey(keyPress('t', ctrl), false), 'shell');
    assert.strictEqual(terminalKey(keyPress('w', ctrl), false), 'shell');
  });

  test('leaves zooming to the app, held down too, but Ctrl+Shift+- to the shell, whose undo it is', () => {
    assert.strictEqual(terminalKey(keyPress('+', ctrl), false), 'app');
    assert.strictEqual(terminalKey(keyPress('=', ctrl), false), 'app');
    assert.strictEqual(
      terminalKey(keyPress('-', { ...ctrl, repeat: true }), false),
      'app',
    );
    assert.strictEqual(terminalKey(keyPress('0', ctrl), false), 'app');
    assert.strictEqual(terminalKey(keyPress('_', ctrlShift), false), 'shell');
  });

  test('leaves opening a new window to the app, but Ctrl+N to the shell, whose history it steps through', () => {
    assert.strictEqual(terminalKey(keyPress('N', ctrlShift), false), 'app');
    assert.strictEqual(terminalKey(keyPress('n', ctrl), false), 'shell');
  });

  test('leaves opening the folder of the tab in another tool to the app, but Ctrl+O to the shell', () => {
    assert.strictEqual(terminalKey(keyPress('O', ctrlShift), false), 'app');
    assert.strictEqual(terminalKey(keyPress('o', ctrl), false), 'shell');
  });

  test('leaves quitting the app on Ctrl+Shift+Q to the app, but Ctrl+Q to the shell', () => {
    assert.strictEqual(terminalKey(keyPress('Q', ctrlShift), false), 'app');
    assert.strictEqual(terminalKey(keyPress('q', ctrl), false), 'shell');
  });

  test('opens the search of the terminal on Ctrl+Shift+F, or Cmd+Shift+F on macOS, but leaves Ctrl+F to the shell, which moves its cursor on it', () => {
    assert.strictEqual(terminalKey(keyPress('F', ctrlShift), false), 'find');
    assert.strictEqual(
      withMacKeys(() =>
        terminalKey(keyPress('F', { metaKey: true, shiftKey: true }), false),
      ),
      'find',
    );
    assert.strictEqual(terminalKey(keyPress('f', ctrl), false), 'shell');
  });

  test('leaves every other key to the shell, the app shortcuts included', () => {
    for (const press of [
      keyPress('F1'),
      keyPress('?'),
      keyPress('f', { altKey: true }),
      keyPress('Delete'),
      keyPress('Escape'),
    ]) {
      assert.strictEqual(terminalKey(press, true), 'shell', press.key);
    }
  });
});
