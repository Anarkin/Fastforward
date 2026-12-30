import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import {
  winModControl,
  winModShift,
  windowsHotkeyOf,
} from '../../../lib/shared/keymap';
import {
  orderedLayouts,
  resolveWindowsHotkey,
} from '../../../boot/hotkeyLayout';

const hungarianLayout = 0x040e0409n;
const englishLayout = 0x04090409n;
const iAcute = 'í'.charCodeAt(0);
const vkOem102 = 0xe2;
const altGrJScan = 0x064a;

suite('Windows hotkey layout resolution', () => {
  test('deduplicates foreground, thread, and installed keyboard layouts while ignoring zero handles', () => {
    assert.deepStrictEqual(
      orderedLayouts(0n, englishLayout, [
        englishLayout,
        hungarianLayout,
        0n,
        hungarianLayout,
      ]),
      [englishLayout, hungarianLayout],
    );
  });

  test('resolves Hungarian Ctrl+Í and Ctrl+Shift+Í to physical VK_OEM_102 (0xE2)', () => {
    for (const [shortcut, expectedMod] of [
      ['Ctrl+Í', winModControl],
      ['Ctrl+Shift+Í', winModControl | winModShift],
    ] as const) {
      const parsed = windowsHotkeyOf(shortcut);
      assert.ok(parsed);
      const resolved = resolveWindowsHotkey(parsed, {
        layouts: [hungarianLayout],
        unshiftedCharOf: (vk, layout) =>
          layout === hungarianLayout && vk === vkOem102 ? iAcute : undefined,
        scanCharInLayout: (ch, layout) =>
          layout === hungarianLayout && ch === iAcute ? altGrJScan : -1,
      });
      assert.deepStrictEqual(resolved, {
        modifiers: expectedMod,
        vk: vkOem102,
      });
    }
  });

  test('falls back to installed keyboard layouts when the active foreground layout is US English', () => {
    const parsed = windowsHotkeyOf('Ctrl+Í');
    assert.ok(parsed);
    const resolved = resolveWindowsHotkey(parsed, {
      layouts: [englishLayout, hungarianLayout],
      unshiftedCharOf: (vk, layout) =>
        layout === hungarianLayout && vk === vkOem102 ? iAcute : undefined,
      scanCharInLayout: () => -1,
    });
    assert.deepStrictEqual(resolved, {
      modifiers: winModControl,
      vk: vkOem102,
    });
  });

  test('falls back to VkKeyScanExW for shifted non-AltGr symbols and returns undefined when unmapped', () => {
    const bang = '!'.charCodeAt(0);
    assert.deepStrictEqual(
      resolveWindowsHotkey(
        { modifiers: winModControl, character: bang },
        {
          layouts: [englishLayout],
          unshiftedCharOf: () => undefined,
          scanCharInLayout: (ch) => (ch === bang ? 0x0131 : -1),
        },
      ),
      {
        modifiers: winModControl | winModShift,
        vk: 0x31,
      },
    );
    assert.strictEqual(
      resolveWindowsHotkey(
        { modifiers: winModControl, character: iAcute },
        {
          layouts: [englishLayout],
          unshiftedCharOf: () => undefined,
          scanCharInLayout: () => -1,
        },
      ),
      undefined,
    );
  });

  test('resolves punctuation through the active layout before background layouts and uses fallbackVk only when unmapped', () => {
    const minus = '-'.charCodeAt(0);
    const slash = '/'.charCodeAt(0);
    const parsedMinus = windowsHotkeyOf('Ctrl+-');
    assert.ok(parsedMinus);
    assert.deepStrictEqual(
      resolveWindowsHotkey(parsedMinus, {
        layouts: [hungarianLayout, englishLayout],
        unshiftedCharOf: (vk, layout) =>
          layout === hungarianLayout && vk === 0xbf
            ? minus
            : layout === englishLayout && vk === 0xbd
              ? minus
              : undefined,
        scanCharInLayout: () => -1,
      }),
      { modifiers: winModControl, vk: 0xbf },
    );

    const parsedSlash = windowsHotkeyOf('Ctrl+/');
    assert.ok(parsedSlash);
    assert.deepStrictEqual(
      resolveWindowsHotkey(parsedSlash, {
        layouts: [hungarianLayout, englishLayout],
        unshiftedCharOf: (vk, layout) =>
          layout === englishLayout && vk === 0xbf ? slash : undefined,
        scanCharInLayout: (ch, layout) =>
          layout === hungarianLayout && ch === slash ? 0x0136 : -1,
      }),
      { modifiers: winModControl | winModShift, vk: 0x36 },
    );

    assert.deepStrictEqual(
      resolveWindowsHotkey(parsedMinus, {
        layouts: [englishLayout],
        unshiftedCharOf: () => undefined,
        scanCharInLayout: () => -1,
      }),
      { modifiers: winModControl, vk: 0xbd },
    );
  });

  test('prefers main keyboard keys over numpad operator virtual keys for punctuation shortcuts', () => {
    const minus = '-'.charCodeAt(0);
    const slash = '/'.charCodeAt(0);
    const star = '*'.charCodeAt(0);
    const parsedMinus = windowsHotkeyOf('Ctrl+-');
    assert.ok(parsedMinus);
    assert.deepStrictEqual(
      resolveWindowsHotkey(parsedMinus, {
        layouts: [englishLayout],
        unshiftedCharOf: (vk) =>
          vk === 0x6d || vk === 0xbd ? minus : undefined,
        scanCharInLayout: () => -1,
      }),
      { modifiers: winModControl, vk: 0xbd },
    );

    const parsedSlash = windowsHotkeyOf('Ctrl+/');
    assert.ok(parsedSlash);
    assert.deepStrictEqual(
      resolveWindowsHotkey(parsedSlash, {
        layouts: [hungarianLayout],
        unshiftedCharOf: (vk) => (vk === 0x6f ? slash : undefined),
        scanCharInLayout: (ch) => (ch === slash ? 0x0136 : -1),
      }),
      { modifiers: winModControl | winModShift, vk: 0x36 },
    );

    assert.deepStrictEqual(
      resolveWindowsHotkey(
        { modifiers: winModControl, character: star },
        {
          layouts: [hungarianLayout],
          unshiftedCharOf: (vk) => (vk === 0x6a ? star : undefined),
          scanCharInLayout: () => 0x06bf,
        },
      ),
      { modifiers: winModControl, vk: 0x6a },
    );
  });
});
