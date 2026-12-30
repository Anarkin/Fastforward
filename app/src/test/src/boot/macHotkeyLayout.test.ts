import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import {
  macAnsiGraveKeyCode,
  macHotkeyOf,
  macIsoSectionKeyCode,
  macModCmd,
  macModControl,
  macModOption,
  macModShift,
} from '../../../lib/shared/keymap';
import { resolveMacHotkey } from '../../../boot/macHotkeyLayout';

const iAcute = 'í'.charCodeAt(0);
const hungarianPc = 'hu-pc';
const englishUs = 'en-us';

suite('macOS hotkey layout resolution', () => {
  test('parses macOS modifiers, named keys, ISO section, and non-ASCII shortcuts', () => {
    assert.deepStrictEqual(macHotkeyOf('Ctrl+Í'), {
      modifiers: macModControl,
      character: 'í'.charCodeAt(0),
    });
    assert.deepStrictEqual(macHotkeyOf('Ctrl+Shift+Í'), {
      modifiers: macModControl | macModShift,
      character: 'í'.charCodeAt(0),
    });
    assert.deepStrictEqual(macHotkeyOf('Ctrl+IntlBackslash'), {
      modifiers: macModControl,
      isoSection: true,
    });
    assert.deepStrictEqual(macHotkeyOf('Mod+Alt+F5'), {
      modifiers: macModCmd | macModOption,
      virtualKey: 0x60,
    });
    assert.deepStrictEqual(macHotkeyOf('Meta+Z'), {
      modifiers: macModCmd,
      character: 'z'.charCodeAt(0),
      fallbackVirtualKey: 0x06,
    });
    assert.strictEqual(macHotkeyOf(''), undefined);
  });

  test('resolves Ctrl+Í and Ctrl+Shift+Í across active and enabled input sources', () => {
    for (const [shortcut, modifiers] of [
      ['Ctrl+Í', macModControl],
      ['Ctrl+Shift+Í', macModControl | macModShift],
    ] as const) {
      const parsed = macHotkeyOf(shortcut);
      assert.ok(parsed);
      assert.deepStrictEqual(
        resolveMacHotkey(parsed, {
          layouts: [englishUs, hungarianPc],
          isIsoKeyboard: () => true,
          charOf: (keyCode, shifted, layout) =>
            layout === hungarianPc &&
            !shifted &&
            keyCode === macAnsiGraveKeyCode
              ? iAcute
              : undefined,
        }),
        { modifiers, virtualKey: macAnsiGraveKeyCode },
      );
    }
  });

  test('resolves IntlBackslash to 0x32 on ISO keyboards and 0x0A otherwise', () => {
    const parsed = macHotkeyOf('Ctrl+Shift+IntlBackslash');
    assert.ok(parsed);
    assert.deepStrictEqual(
      resolveMacHotkey(parsed, {
        layouts: [],
        isIsoKeyboard: () => true,
        charOf: () => undefined,
      }),
      {
        modifiers: macModControl | macModShift,
        virtualKey: macAnsiGraveKeyCode,
      },
    );
    assert.deepStrictEqual(
      resolveMacHotkey(parsed, {
        layouts: [],
        isIsoKeyboard: () => false,
        charOf: () => undefined,
      }),
      {
        modifiers: macModControl | macModShift,
        virtualKey: macIsoSectionKeyCode,
      },
    );
  });

  test('prefers main keys over keypad keys, handles shifted layout chars, and uses ANSI fallback for ASCII keys', () => {
    const parsedMinus = macHotkeyOf('Ctrl+-');
    assert.ok(parsedMinus);
    assert.deepStrictEqual(
      resolveMacHotkey(parsedMinus, {
        layouts: [englishUs],
        isIsoKeyboard: () => false,
        charOf: (keyCode, shifted) =>
          !shifted && (keyCode === 0x4e || keyCode === 0x1b)
            ? '-'.charCodeAt(0)
            : undefined,
      }),
      { modifiers: macModControl, virtualKey: 0x1b },
    );

    const parsedZ = macHotkeyOf('Ctrl+Z');
    assert.ok(parsedZ);
    assert.deepStrictEqual(
      resolveMacHotkey(parsedZ, {
        layouts: [hungarianPc],
        isIsoKeyboard: () => true,
        charOf: (keyCode, shifted) =>
          !shifted && keyCode === 0x10 ? 'z'.charCodeAt(0) : undefined,
      }),
      { modifiers: macModControl, virtualKey: 0x10 },
    );

    assert.deepStrictEqual(
      resolveMacHotkey(parsedZ, {
        layouts: [],
        isIsoKeyboard: () => false,
        charOf: () => undefined,
      }),
      { modifiers: macModControl, virtualKey: 0x06 },
    );

    const parsedBang = macHotkeyOf('Ctrl+!');
    assert.ok(parsedBang);
    assert.deepStrictEqual(
      resolveMacHotkey(parsedBang, {
        layouts: [englishUs],
        isIsoKeyboard: () => false,
        charOf: (keyCode, shifted) =>
          shifted && keyCode === 0x12 ? '!'.charCodeAt(0) : undefined,
      }),
      { modifiers: macModControl | macModShift, virtualKey: 0x12 },
    );

    const parsedMissing = macHotkeyOf('Ctrl+Í');
    assert.ok(parsedMissing);
    assert.strictEqual(
      resolveMacHotkey(parsedMissing, {
        layouts: [englishUs],
        isIsoKeyboard: () => false,
        charOf: () => undefined,
      }),
      undefined,
    );
  });
});
