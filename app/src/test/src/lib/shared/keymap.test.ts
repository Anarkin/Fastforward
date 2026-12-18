import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { shellKeymap } from '../../../../shell/shared/keymap';
import {
  clicked,
  bind,
  digitTyped,
  keysOf,
  letterTyped,
  menuFromKeyboard,
  modifierKey,
  pinches,
  pressedAlone,
  pressed,
  pressOfInput,
  released,
  releasedKey,
  setKeyPlatform,
  shortcutOf,
  wheeled,
  wheeledAlone,
  winModAlt,
  winModControl,
  winModShift,
  windowsHotkeyOf,
  electronAcceleratorOf,
  normalizedShortcut,
  type KeyPress,
} from '../../../../lib/shared/keymap';
import { keyLabels } from '../../../../shell/page/keyLabels';
import { keymap } from '../../../../lib/page/keymap';
import { gitKeymap } from '../../../../tools/git/page/keymap';
import { keyPress, noModifiers, withMacKeys } from '../../../helpers/keys';

const altPress = (key: string, code?: string) =>
  keyPress(key, { altKey: true, ...(code === undefined ? {} : { code }) });

const ctrl = (key: string, shiftKey = false) =>
  keyPress(key, { ctrlKey: true, shiftKey });

suite('Keymap', () => {
  test('leaves the shortcuts of a text box to the text box it is typed in, select all, copy, cut, paste, undo and redo, unless a binding asks for them there, as select all of the viewer took Ctrl+A from its find', () => {
    const everywhere = bind(undefined, 'every key', {
      'Mod+A': 'a',
      'Mod+C': 'c',
      'Mod+X': 'x',
      'Mod+V': 'v',
      'Mod+Z': 'z',
      'Mod+Y': 'y',
      'Mod+Shift+Z': 'Z',
      'Mod+B': 'b',
    });
    const inFields = bind(
      undefined,
      'in fields',
      { 'Mod+A': 'a' },
      { fields: true },
    );
    assert.deepStrictEqual(
      [
        ...['a', 'c', 'x', 'v', 'z', 'y'].map((key) =>
          pressed(everywhere, ctrl(key), true),
        ),
        pressed(everywhere, ctrl('Z', true), true),
        pressed(everywhere, ctrl('b'), true),
        pressed(everywhere, ctrl('a'), false),
        pressed(inFields, ctrl('a'), true),
        withMacKeys(() =>
          pressed(everywhere, keyPress('a', { metaKey: true }), true),
        ),
      ],
      [
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        'b',
        'a',
        'a',
        undefined,
      ],
    );
  });

  test('takes the plus, minus and asterisk keys of the number pad and of the keyboard alike, whether Shift types them or not, Alt with them, and shows them as their signs', () => {
    const signs = bind(undefined, 'signs', {
      Plus: 'plus',
      Minus: 'minus',
      Asterisk: 'asterisk',
      'Alt+Plus': 'alt plus',
    } as const);
    const press = (key: string, extra: Partial<KeyPress> = {}) =>
      pressed(signs, keyPress(key, extra), false);

    assert.deepStrictEqual(
      [
        press('+', { code: 'NumpadAdd' }),
        press('+', { code: 'Equal', shiftKey: true }),
        press('-', { code: 'NumpadSubtract' }),
        press('*', { code: 'Digit8', shiftKey: true }),
        press('+', { code: 'NumpadAdd', altKey: true }),
        press('+', { code: 'NumpadAdd', ctrlKey: true }),
        press('=', { code: 'Equal' }),
      ],
      ['plus', 'plus', 'minus', 'asterisk', 'alt plus', undefined, undefined],
    );
    assert.deepStrictEqual(
      [
        keyLabels('Plus', false),
        keyLabels('Minus', false),
        keyLabels('Asterisk', false),
        keyLabels('Alt+Plus', false),
      ],
      [['+'], ['-'], ['*'], ['Alt', '+']],
    );
  });

  test('takes the plus and the minus with Mod or Alt by the keys Windows names so, on macOS Option by physical key code, and elsewhere by what they type, an equals sign as a plus', () => {
    const signs = bind(undefined, 'signs', {
      'Mod+Plus': 'plus',
      'Mod+Minus': 'minus',
      'Alt+Plus': 'altPlus',
      'Alt+Minus': 'altMinus',
    } as const);
    const press = (key: string, extra: Partial<KeyPress> = {}) =>
      pressed(signs, keyPress(key, { ctrlKey: true, ...extra }), false);
    const alt = (key: string, code: string, extra: Partial<KeyPress> = {}) =>
      pressed(signs, keyPress(key, { altKey: true, code, ...extra }), false);

    const no = undefined;
    assert.deepStrictEqual(
      [
        press('+'),
        press('='),
        press('+', { shiftKey: true }),
        press('-'),
        press('_', { shiftKey: true }),
        press('ó', { keyCode: 187 }),
        alt('=', 'Equal'),
        alt('-', 'Minus'),
        alt('_', 'Minus', { shiftKey: true }),
      ],
      ['plus', 'plus', 'plus', 'minus', no, no, 'altPlus', 'altMinus', no],
    );
    withMacKeys(() => {
      assert.deepStrictEqual(
        [
          alt('≠', 'Equal'),
          alt('±', 'Equal', { shiftKey: true }),
          alt('+', 'NumpadAdd'),
          alt('–', 'Minus'),
          alt('—', 'Minus', { shiftKey: true }),
          alt('å', 'KeyA'),
        ],
        ['altPlus', 'altPlus', 'altPlus', 'altMinus', no, no],
      );
    });
    setKeyPlatform('win32');
    try {
      assert.deepStrictEqual(
        [
          press('ó', { keyCode: 187 }),
          press('=', { keyCode: 187 }),
          press('+', { keyCode: 187, shiftKey: true }),
          press('+', { keyCode: 107 }),
          press('-', { keyCode: 189 }),
          press('-', { keyCode: 109 }),
          press('_', { keyCode: 189, shiftKey: true }),
          press('-', { keyCode: 191 }),
          press('ó', { keyCode: 187, altKey: true }),
          alt('ó', 'Equal', { keyCode: 187 }),
          alt('-', 'Minus', { keyCode: 189 }),
        ],
        [
          'plus',
          'plus',
          'plus',
          'plus',
          'minus',
          'minus',
          no,
          no,
          no,
          'altPlus',
          'altMinus',
        ],
      );
    } finally {
      setKeyPlatform('linux');
    }
  });

  test('takes any letter for Letter, by the key pressed when Option types another character on macOS, but no digit nor sign, and tells which letter it was', () => {
    const anyLetter = bind('Folders', 'Filter', { 'Alt+Letter': true });

    assert.strictEqual(pressed(anyLetter, altPress('r'), false), true);
    assert.strictEqual(pressed(anyLetter, altPress('´', 'KeyE'), false), true);
    assert.strictEqual(
      pressed(anyLetter, altPress('1', 'Digit1'), false),
      undefined,
    );
    assert.strictEqual(pressed(anyLetter, keyPress('r'), false), undefined);
    assert.strictEqual(pressed(anyLetter, altPress('r'), true), undefined);
    assert.strictEqual(letterTyped(altPress('R')), 'r');
    assert.strictEqual(letterTyped(altPress('´', 'KeyE')), 'e');
    assert.strictEqual(letterTyped(altPress('1', 'Digit1')), undefined);
    assert.strictEqual(keyLabels('Alt+Letter', false).at(-1), 'A–Z');
  });

  test('takes any digit for Digit outside fields, tells which digit it was, and shows 0–9', () => {
    const anyDigit = bind('Files', 'Collapse to depth', { Digit: true });

    assert.strictEqual(pressed(anyDigit, keyPress('0'), false), true);
    assert.strictEqual(pressed(anyDigit, keyPress('1'), false), true);
    assert.strictEqual(pressed(anyDigit, keyPress('9'), false), true);
    assert.strictEqual(
      pressed(anyDigit, keyPress('1', { shiftKey: true }), false),
      true,
    );
    assert.strictEqual(
      pressed(anyDigit, keyPress('!', { shiftKey: true }), false),
      undefined,
    );
    assert.strictEqual(
      pressed(anyDigit, keyPress('1', { ctrlKey: true }), false),
      undefined,
    );
    assert.strictEqual(
      pressed(anyDigit, keyPress('1', { altKey: true }), false),
      undefined,
    );
    assert.strictEqual(pressed(anyDigit, keyPress('a'), false), undefined);
    assert.strictEqual(pressed(anyDigit, keyPress('1'), true), undefined);
    assert.strictEqual(digitTyped(keyPress('0')), 0);
    assert.strictEqual(digitTyped(keyPress('7')), 7);
    assert.strictEqual(digitTyped(keyPress('a')), undefined);
    assert.deepStrictEqual(keyLabels('Digit', false), ['0–9']);
  });

  test('takes a letter typed, with Caps Lock on, or on the key of another layout', () => {
    assert.strictEqual(pressed(gitKeymap.head, keyPress('h'), false), true);
    assert.strictEqual(pressed(gitKeymap.head, keyPress('H'), false), true);
    assert.strictEqual(
      pressed(gitKeymap.head, keyPress('р', { code: 'KeyH' }), false),
      true,
    );
    assert.strictEqual(
      pressed(gitKeymap.head, keyPress('h', { code: 'KeyJ' }), false),
      true,
    );
    assert.strictEqual(
      pressed(gitKeymap.head, keyPress('x'), false),
      undefined,
    );
    assert.strictEqual(
      pressed(
        shellKeymap.newTab,
        keyPress('е', { code: 'KeyT', ctrlKey: true }),
        false,
      ),
      true,
    );
  });

  test('takes the letter typed, not the key pressed, on another Latin layout', () => {
    const dvorak = keyPress('u', { code: 'KeyF', ctrlKey: true });
    assert.strictEqual(pressed(gitKeymap.find, dvorak, false), undefined);
    assert.strictEqual(
      pressed(gitKeymap.find, { ...dvorak, key: 'f', code: 'KeyY' }, false),
      true,
    );
    assert.strictEqual(
      pressed(shellKeymap.newTab, { ...dvorak, key: 'y', code: 'KeyT' }, false),
      undefined,
    );
    assert.strictEqual(
      pressed(shellKeymap.newTab, { ...dvorak, key: 't', code: 'KeyK' }, false),
      true,
    );
    assert.strictEqual(
      pressed(gitKeymap.change, keyPress('h', { code: 'KeyJ' }), false),
      undefined,
    );
    assert.strictEqual(
      pressed(gitKeymap.commits, keyPress('j', { code: 'KeyC' }), false),
      undefined,
    );
    assert.strictEqual(
      pressed(gitKeymap.change, keyPress('j', { code: 'KeyC' }), false),
      1,
    );
    assert.strictEqual(
      pressed(gitKeymap.change, keyPress('л', { code: 'KeyK' }), false),
      -1,
    );
  });

  test('takes Mod as Cmd on macOS and Ctrl elsewhere, leaving Ctrl+T and Ctrl+F to the text fields of macOS, but Ctrl only as Ctrl', () => {
    const t = keyPress('t', { code: 'KeyT' });
    try {
      setKeyPlatform('linux');
      assert.strictEqual(
        pressed(shellKeymap.newTab, { ...t, ctrlKey: true }, false),
        true,
      );
      assert.strictEqual(
        pressed(shellKeymap.newTab, { ...t, metaKey: true }, false),
        undefined,
      );
      setKeyPlatform('darwin');
      assert.strictEqual(
        pressed(shellKeymap.newTab, { ...t, metaKey: true }, false),
        true,
      );
      assert.strictEqual(
        pressed(shellKeymap.newTab, { ...t, ctrlKey: true }, true),
        undefined,
      );
      assert.strictEqual(
        clicked(gitKeymap.compare, {
          button: 0,
          ...noModifiers,
          ctrlKey: true,
        }),
        undefined,
      );
    } finally {
      setKeyPlatform('linux');
    }
    assert.strictEqual(pressed(shellKeymap.newTab, t, false), undefined);
    const tab = keyPress('Tab', { ctrlKey: true });
    assert.strictEqual(pressed(shellKeymap.tab, tab, false), 1);
    assert.strictEqual(
      pressed(shellKeymap.tab, { ...tab, shiftKey: true }, false),
      -1,
    );
    assert.strictEqual(
      pressed(
        shellKeymap.tab,
        { ...tab, ctrlKey: false, metaKey: true },
        false,
      ),
      undefined,
    );
  });

  test('tells keys apart by Shift, but for a character that takes Shift to type', () => {
    assert.strictEqual(
      pressed(gitKeymap.head, keyPress('H', { shiftKey: true }), false),
      undefined,
    );
    assert.strictEqual(
      pressed(gitKeymap.folder, keyPress(' ', { shiftKey: true }), false),
      undefined,
    );
    assert.strictEqual(
      pressed(shellKeymap.shortcuts, keyPress('?', { shiftKey: true }), false),
      true,
    );
    assert.strictEqual(
      pressed(shellKeymap.shortcuts, keyPress('F1', { shiftKey: true }), false),
      undefined,
    );
  });

  test('takes no key bound on its own with Ctrl or Cmd held', () => {
    for (const extra of [{ ctrlKey: true }, { metaKey: true }]) {
      assert.strictEqual(
        pressed(gitKeymap.commits, keyPress('c', extra), false),
        undefined,
        JSON.stringify(extra),
      );
    }
  });

  test('takes no key with Alt, nor one handled already or composing text', () => {
    for (const extra of [
      { altKey: true },
      { defaultPrevented: true },
      { isComposing: true },
      { keyCode: 229 },
    ]) {
      assert.strictEqual(
        pressed(gitKeymap.commits, keyPress('c', extra), false),
        undefined,
        JSON.stringify(extra),
      );
    }
  });

  test('takes Alt only for a key bound with it', () => {
    const down = keyPress('ArrowDown');
    const altDown = keyPress('ArrowDown', { altKey: true });
    assert.strictEqual(pressed(gitKeymap.peekStep, altDown, false), 'down');
    assert.strictEqual(pressed(gitKeymap.peekStep, down, false), undefined);
    assert.strictEqual(pressed(keymap.move, altDown, false), undefined);
  });

  test('repeats a step held down, but not an action', () => {
    assert.strictEqual(
      pressed(gitKeymap.change, keyPress('j', { repeat: true }), false),
      1,
    );
    assert.strictEqual(
      pressed(gitKeymap.commits, keyPress('c', { repeat: true }), false),
      undefined,
    );
    assert.strictEqual(
      pressed(
        gitKeymap.parent,
        keyPress('ArrowDown', { ctrlKey: true, repeat: true }),
        false,
      ),
      undefined,
    );
  });

  test('leaves the keys that type or move the caret to a text field, but for those of fields', () => {
    assert.strictEqual(pressed(gitKeymap.head, keyPress('h'), true), undefined);
    assert.strictEqual(
      pressed(shellKeymap.shortcuts, keyPress('?'), true),
      undefined,
    );
    assert.strictEqual(
      pressed(shellKeymap.shortcuts, keyPress('F1'), true),
      true,
    );
    assert.strictEqual(
      pressed(gitKeymap.column, keyPress('ArrowLeft'), true),
      undefined,
    );
    assert.strictEqual(
      pressed(
        gitKeymap.peekStep,
        keyPress('ArrowDown', { altKey: true }),
        true,
      ),
      undefined,
    );
    assert.strictEqual(
      pressed(gitKeymap.parent, keyPress('ArrowDown', { ctrlKey: true }), true),
      undefined,
    );
    assert.strictEqual(
      pressed(
        gitKeymap.worktree,
        keyPress('PageDown', { ctrlKey: true }),
        true,
      ),
      1,
    );
    assert.strictEqual(
      pressed(gitKeymap.column, keyPress('Tab'), true),
      'next',
    );
    assert.strictEqual(
      pressed(gitKeymap.find, keyPress('f', { ctrlKey: true }), true),
      true,
    );
    assert.strictEqual(pressed(keymap.result, keyPress('ArrowDown'), true), 1);
  });

  test('takes clicks of a button and the wheel with their modifiers', () => {
    const click = { button: 0, ...noModifiers };
    assert.strictEqual(clicked(gitKeymap.compare, click), undefined);
    assert.strictEqual(
      clicked(gitKeymap.compare, { ...click, ctrlKey: true }),
      true,
    );
    assert.strictEqual(
      clicked(gitKeymap.compare, { ...click, metaKey: true }),
      undefined,
    );
    assert.strictEqual(clicked(keymap.drag, click), true);
    assert.strictEqual(clicked(shellKeymap.moveTab, click), true);
    assert.strictEqual(
      clicked(shellKeymap.moveTab, { ...click, ctrlKey: true }),
      undefined,
    );
    assert.strictEqual(
      clicked(shellKeymap.moveTab, { ...click, button: 1 }),
      undefined,
    );
    assert.strictEqual(
      clicked(shellKeymap.closeTab, { ...click, button: 1 }),
      true,
    );
    assert.strictEqual(
      clicked(gitKeymap.navigate, { ...click, button: 3 }),
      'back',
    );
    assert.strictEqual(
      clicked(gitKeymap.navigate, { ...click, button: 4 }),
      'forward',
    );
    assert.strictEqual(
      wheeled(gitKeymap.wheelSideways, noModifiers),
      undefined,
    );
    assert.strictEqual(
      wheeled(gitKeymap.wheelSideways, { ...noModifiers, shiftKey: true }),
      true,
    );
  });

  test('tells the keys of a binding done with the pointer from those done on the keyboard, so a hint can name the ones at hand', () => {
    assert.strictEqual(shortcutOf(gitKeymap.pin, 'pointer'), 'Alt+Click');
    assert.strictEqual(shortcutOf(gitKeymap.pin, 'keyboard'), 'Alt+Enter');
    assert.strictEqual(shortcutOf(gitKeymap.message, 'pointer'), 'Alt+Hover');
    assert.strictEqual(shortcutOf(gitKeymap.head, 'pointer'), undefined);
  });

  test('tells a modifier pressed on its own from any other key', () => {
    for (const key of ['Alt', 'AltGraph', 'Control', 'Shift', 'Meta']) {
      assert.ok(modifierKey(keyPress(key)), key);
    }
    for (const key of ['f', 'F', 'ArrowDown', 'Tab', ' ']) {
      assert.ok(!modifierKey(keyPress(key, { altKey: true })), key);
    }
  });

  test('tells a menu opened from the keyboard from one opened by the right button or macOS Control+Click', () => {
    assert.ok(menuFromKeyboard({ button: 0 }));
    assert.ok(menuFromKeyboard({ button: 0, ctrlKey: false, pointerType: '' }));
    assert.ok(!menuFromKeyboard({ button: 2 }));
    assert.ok(!menuFromKeyboard({ button: 0, ctrlKey: true }));
    assert.ok(!menuFromKeyboard({ button: 0, pointerType: 'mouse' }));
  });

  test('tells a key pressed alone, or with Shift, from one pressed with Ctrl, Cmd or Alt', () => {
    assert.ok(pressedAlone(noModifiers));
    assert.ok(pressedAlone({ ...noModifiers, shiftKey: true }));
    for (const held of ['ctrlKey', 'metaKey', 'altKey']) {
      assert.ok(!pressedAlone({ ...noModifiers, [held]: true }), held);
    }
  });

  test('tells a wheel turned alone from one turned with Shift, Ctrl, Cmd or Alt held, so the wheel with Shift scrolls a list, a diff or the editor sideways alone, not down as well, as it scrolled a diff both ways at once', () => {
    assert.ok(wheeledAlone(noModifiers));
    for (const held of ['shiftKey', 'ctrlKey', 'metaKey', 'altKey']) {
      assert.ok(!wheeledAlone({ ...noModifiers, [held]: true }), held);
    }
  });

  test('takes the wheel Chromium makes of a pinch on a touchpad for a pinch, as it comes with Ctrl that no key holds, and a notch or the strokes of a touchpad with Ctrl held for the wheel, as each of its small moves came as a whole notch and a pinch of a tenth zoomed to 256%', () => {
    const pinch = { ctrlKey: true, deltaY: -0.8 };
    assert.strictEqual(pinches(pinch, false), true);
    assert.strictEqual(pinches(pinch, true), false);
    assert.strictEqual(pinches({ ctrlKey: false, deltaY: -0.8 }, false), false);
    assert.strictEqual(pinches({ ctrlKey: true, deltaY: -100 }, false), false);
  });

  test('ends a drag once no button is held', () => {
    assert.ok(released({ buttons: 0 }));
    assert.ok(!released({ buttons: 1 }));
  });

  test('reads the keys Electron reports before the page sees them, with Cmd for Mod on macOS', () => {
    const input = {
      key: 'I',
      code: 'KeyI',
      control: true,
      meta: false,
      alt: false,
      shift: true,
      isAutoRepeat: false,
    };
    assert.strictEqual(
      pressed(shellKeymap.devTools, pressOfInput(input), false),
      true,
    );
    assert.strictEqual(
      withMacKeys(() =>
        pressed(
          shellKeymap.devTools,
          pressOfInput({ ...input, control: false, meta: true }),
          false,
        ),
      ),
      true,
    );
    assert.strictEqual(
      pressed(
        shellKeymap.devTools,
        pressOfInput({ ...input, shift: false }),
        false,
      ),
      undefined,
    );
    assert.strictEqual(
      pressed(
        shellKeymap.devTools,
        pressOfInput({ ...input, isComposing: true }),
        false,
      ),
      undefined,
    );
    assert.strictEqual(
      pressed(
        shellKeymap.devTools,
        pressOfInput({ ...input, key: 'Process', code: 'KeyI' }),
        false,
      ),
      undefined,
    );
  });

  test('honors explicit Shift on digit and sign bindings while still accepting Shift when needed to type them', () => {
    const shifted = bind(undefined, 'shifted', {
      'Mod+Shift+0': 'resetAll',
      'Shift+Plus': 'bigPlus',
      'Mod+Shift+Minus': 'bigMinus',
    } as const);
    const plainDigit = bind(undefined, 'plain', { 'Mod+0': 'reset' } as const);
    assert.strictEqual(
      pressed(
        shifted,
        keyPress('0', { ctrlKey: true, shiftKey: false }),
        false,
      ),
      undefined,
    );
    assert.strictEqual(
      pressed(shifted, keyPress('0', { ctrlKey: true, shiftKey: true }), false),
      'resetAll',
    );
    assert.strictEqual(
      pressed(shifted, keyPress('+', { shiftKey: false }), false),
      undefined,
    );
    assert.strictEqual(
      pressed(shifted, keyPress('+', { shiftKey: true }), false),
      'bigPlus',
    );
    assert.strictEqual(
      pressed(
        shifted,
        keyPress('-', { ctrlKey: true, shiftKey: false }),
        false,
      ),
      undefined,
    );
    assert.strictEqual(
      pressed(shifted, keyPress('-', { ctrlKey: true, shiftKey: true }), false),
      'bigMinus',
    );
    assert.strictEqual(
      pressed(
        plainDigit,
        keyPress('0', { ctrlKey: true, shiftKey: true }),
        false,
      ),
      'reset',
    );
  });

  test('names the keys of a binding for the tooltip of its button as the shortcuts list them, every one it has, a button of the mouse among them, and only those for a way where it has keys for each', () => {
    const closeTab = bind('Tabs', 'Close', {
      MiddleClick: true,
      'Mod+W': true,
      'Mod+Shift+W': true,
    });
    const history = bind('Moving', 'Back or forward', {
      BackButton: -1,
      ForwardButton: 1,
      'Alt+ArrowLeft': -1,
      'Alt+ArrowRight': 1,
    });
    assert.deepStrictEqual(
      [
        keysOf(closeTab),
        keysOf(history, -1),
        keysOf(history, 1),
        keysOf(history, 2),
        keysOf(history),
      ],
      [
        'MiddleClick Mod+W Mod+Shift+W',
        'BackButton Alt+ArrowLeft',
        'ForwardButton Alt+ArrowRight',
        undefined,
        'BackButton ForwardButton Alt+ArrowLeft Alt+ArrowRight',
      ],
    );
  });

  test('normalizes configured global shortcuts and converts them to Windows hotkeys and Electron accelerators', () => {
    assert.strictEqual(normalizedShortcut('  ctrl + í  '), 'Ctrl+Í');
    assert.strictEqual(normalizedShortcut('Ctrl+Í'), 'Ctrl+Í');
    assert.strictEqual(
      normalizedShortcut('CommandOrControl+Shift+s'),
      'Mod+Shift+S',
    );
    assert.strictEqual(normalizedShortcut('Ctrl++'), 'Ctrl+Plus');
    assert.strictEqual(normalizedShortcut(''), undefined);
    assert.strictEqual(normalizedShortcut('Ctrl+'), undefined);
    assert.strictEqual(normalizedShortcut('Ctrl+Shift'), undefined);
    assert.strictEqual(normalizedShortcut('UnknownMod+A'), undefined);

    assert.deepStrictEqual(windowsHotkeyOf('Ctrl+Í'), {
      modifiers: winModControl,
      character: 'í'.charCodeAt(0),
    });
    assert.strictEqual(normalizedShortcut('Ctrl+ß'), 'Ctrl+ß');
    assert.deepStrictEqual(windowsHotkeyOf('Ctrl+ß'), {
      modifiers: winModControl,
      character: 'ß'.charCodeAt(0),
    });
    assert.deepStrictEqual(windowsHotkeyOf('Ctrl+-'), {
      modifiers: winModControl,
      character: '-'.charCodeAt(0),
      fallbackVk: 0xbd,
    });
    assert.deepStrictEqual(windowsHotkeyOf('Ctrl++'), {
      modifiers: winModControl,
      character: '+'.charCodeAt(0),
      fallbackVk: 0xbb,
    });
    assert.strictEqual(normalizedShortcut('Ctrl + Oem102'), 'Ctrl+Oem102');
    assert.deepStrictEqual(windowsHotkeyOf('Ctrl+Oem102'), {
      modifiers: winModControl,
      vk: 0xe2,
    });
    assert.deepStrictEqual(windowsHotkeyOf('Ctrl+IntlBackslash'), {
      modifiers: winModControl,
      vk: 0xe2,
    });
    assert.deepStrictEqual(windowsHotkeyOf('Mod+Alt+Shift+F12'), {
      modifiers: winModControl | winModAlt | winModShift,
      vk: 0x7b,
    });

    const metaBinding = bind(undefined, 'meta', {
      'Meta+Shift+S': 'snap',
    } as const);
    assert.deepStrictEqual(
      [
        pressed(metaBinding, keyPress('S', { shiftKey: true }), false),
        pressed(
          metaBinding,
          keyPress('S', { ctrlKey: true, shiftKey: true }),
          false,
        ),
        pressed(
          metaBinding,
          keyPress('S', { metaKey: true, shiftKey: true }),
          false,
        ),
        pressed(
          metaBinding,
          keyPress('S', { metaKey: true, shiftKey: true }),
          true,
        ),
      ],
      [undefined, undefined, 'snap', 'snap'],
    );

    assert.deepStrictEqual(
      [
        electronAcceleratorOf('Mod+Shift+5', 'darwin'),
        electronAcceleratorOf('Ctrl+ArrowUp', 'linux'),
        electronAcceleratorOf('Ctrl+IntlBackslash', 'linux'),
        electronAcceleratorOf('Ctrl+Í', 'darwin'),
        electronAcceleratorOf('Ctrl+Í', 'linux'),
      ],
      [
        'CommandOrControl+Shift+5',
        'Control+Up',
        undefined,
        undefined,
        undefined,
      ],
    );
  });

  test('matches a released bound key regardless of modifiers held while ignoring pointer bindings', () => {
    const holdSpace = bind('Moving', 'Pan', { Space: 'pan', Wheel: 'wheel' });
    const clickOnly = bind('Editing', 'Select', { Click: 'one' });
    assert.deepStrictEqual(
      [
        releasedKey(holdSpace, keyPress(' ', { code: 'Space' })),
        releasedKey(
          holdSpace,
          keyPress(' ', {
            code: 'Space',
            ctrlKey: true,
            shiftKey: true,
            altKey: true,
          }),
        ),
        releasedKey(holdSpace, keyPress('a', { code: 'KeyA' })),
        releasedKey(clickOnly, keyPress(' ', { code: 'Space' })),
      ],
      ['pan', 'pan', undefined, undefined],
    );
  });
});
