import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { suite, test, vi } from 'vitest';
import * as textFiles from '../../../../../lib/main/textFiles';
import { plainOf } from '../../../../../lib/shared/sentences';
import { valueAt } from '../../../../../shell/main/settingsPaths';
import {
  unattachedShell,
  type Page,
} from '../../../../../shell/main/toolContract';
import { UserSettings } from '../../../../../shell/main/userSettings';
import type { ToWebview } from '../../../../../shell/shared/protocol';
import { SettingsTool } from '../../../../../tools/settings/main/tool';
import type { SettingsToWebview } from '../../../../../tools/settings/shared/protocol';
import { defaultSettings } from '../../../../helpers/fixtures';
import { removeFolder, tempFolder } from '../../../../helpers/tempFolders';

class SettingsPage implements Page {
  readonly disposed = false;
  readonly messages: SettingsToWebview[] = [];

  post(message: ToWebview): void {
    if (message.type === 'tool' && message.tool === 'settings') {
      this.messages.push(message.message);
    }
  }

  types(): readonly string[] {
    return this.messages.splice(0).map(({ type }) => type);
  }

  valueOf(setting: string): unknown {
    const listed = this.messages.findLast((each) => each.type === 'listed');
    return listed?.settings.find((each) => each.path === setting)?.value;
  }
}

function settingsTool() {
  const user = new UserSettings(defaultSettings());
  const applied: (readonly [unknown, unknown])[] = [];
  let typing = 0;
  const tool = new SettingsTool({
    userSettings: user,
    applied: (before, after) =>
      applied.push([before.cursor.width, after.cursor.width]),
    typing: () => {
      typing += 1;
    },
  });
  return { tool, user, applied, typing: () => typing };
}

const tab = { id: '1', tool: 'settings' } as const;

suite('Settings tool', () => {
  test('lists every setting as it is shown, and anew as any of them changes, whoever changes it, until it hides', async () => {
    const { tool, user } = settingsTool();
    const page = new SettingsPage();
    await tool.show(page, tab);
    assert.deepStrictEqual(page.types(), ['show', 'listed']);
    await user.setText('wordWrap', false);
    assert.strictEqual(page.valueOf('text.wordWrap'), false);
    page.types();
    tool.hide(page);
    await user.setText('wordWrap', true);
    assert.deepStrictEqual(page.types(), ['hide']);
  });

  test('takes a change and applies it, telling why when it refuses one, and nothing when the page asks for what is no setting', async () => {
    const { tool, user, applied } = settingsTool();
    const page = new SettingsPage();
    await tool.show(page, tab);
    await tool.receive(page, {
      type: 'change',
      path: 'cursor.width',
      value: 5,
    });
    assert.strictEqual(user.settings.cursor.width, 5);
    assert.deepStrictEqual(applied, [[2, 5]]);
    page.types();
    await tool.receive(page, {
      type: 'change',
      path: 'cursor.width',
      value: 99,
    });
    const [refused] = page.messages.splice(0);
    assert.ok(refused?.type === 'refused');
    assert.deepStrictEqual(refused.problems.map(plainOf), [
      '"cursor.width" should be between 1 and 10',
    ]);
    for (const forged of [
      { type: 'change', path: 'cursor', value: { width: 6 } },
      { type: 'change', path: '__proto__.polluted', value: true },
      { type: 'change', path: 'tools', value: {} },
      { type: 'change', path: 'cursor.width' },
      { type: 'reset' },
      'reset',
    ]) {
      await tool.receive(page, forged);
    }
    assert.strictEqual(user.settings.cursor.width, 5);
    assert.deepStrictEqual(page.types(), []);
    assert.deepStrictEqual(applied, [[2, 5]]);
  });

  test('sets one setting back to its default and ignores messages from pages not showing Settings', async () => {
    const { tool, user, applied, typing } = settingsTool();
    const page = new SettingsPage();
    const other = new SettingsPage();
    const { defaults } = user;
    await user.change([
      { keys: ['cursor', 'width'], value: 5 },
      { keys: ['theme'], value: 'dark' },
      { keys: ['tools', 'commander', 'bookmarks'], value: ['/a'] },
    ]).saving;
    await tool.receive(other, {
      type: 'change',
      path: 'tools.terminal.shell',
      value: '/bin/evil',
    });
    await tool.receive(other, { type: 'reset', path: 'cursor.width' });
    await tool.receive(other, { type: 'typing' });
    assert.strictEqual(
      user.settings.tools.terminal.shell,
      defaults.tools.terminal.shell,
    );
    assert.strictEqual(user.settings.cursor.width, 5);
    assert.strictEqual(typing(), 0);

    await tool.show(page, tab);
    await tool.receive(page, { type: 'reset', path: 'cursor.width' });
    assert.strictEqual(user.settings.cursor.width, 2);
    assert.strictEqual(user.settings.theme, 'dark');
    assert.strictEqual(applied.length, 1);
    await tool.receive(page, {
      type: 'reset',
      path: 'tools.commander.bookmarks',
    });
    assert.strictEqual(
      valueAt(user.settings, ['tools', 'commander', 'bookmarks']),
      defaults.tools.commander.bookmarks,
    );
  });

  test('shows the tab in one page alone, and goes to the setting another tool asks for once it is shown', async () => {
    const { tool, typing } = settingsTool();
    const [page, other] = [new SettingsPage(), new SettingsPage()];
    const opened: unknown[] = [];
    tool.attach({
      ...unattachedShell,
      open: async (from, kind, roots, reuse) => {
        opened.push([kind, roots, reuse]);
        await tool.show(from, tab);
      },
    });
    await tool.newTab(page);
    assert.deepStrictEqual(opened, [['settings', [undefined], true]]);
    assert.deepStrictEqual(page.types(), ['show', 'listed']);
    await tool.open(other, ['text.tabSize']);
    assert.deepStrictEqual(page.types(), ['hide']);
    assert.deepStrictEqual(other.messages.at(-1), {
      type: 'reveal',
      path: 'text.tabSize',
    });
    other.types();
    await tool.show(other, tab);
    assert.deepStrictEqual(other.types(), ['show', 'listed']);
    await tool.receive(other, { type: 'typing' });
    assert.strictEqual(typing(), 1);

    let finishFirst: (() => void) | undefined;
    tool.attach({
      ...unattachedShell,
      open: (from) =>
        from === page
          ? new Promise<void>((resolve) => {
              finishFirst = resolve;
            })
          : Promise.resolve(),
    });
    const openingFirst = tool.open(page, ['fonts.size']);
    await tool.open(other, ['theme']);
    finishFirst?.();
    await openingFirst;
    other.types();
    await tool.show(other, tab);
    assert.deepStrictEqual(other.messages.at(-1), {
      type: 'reveal',
      path: 'theme',
    });
  });

  test('attaches tool setting warnings to their own row and sends applied path when a change normalizes back to current', async () => {
    const { tool, user } = settingsTool();
    const page = new SettingsPage();
    await user.change([
      {
        keys: ['tools', 'commander', 'fileColors'],
        value: [
          { extensions: ['ts'], colors: { light: '#111', dark: '#eee' } },
          { extensions: ['ts'], colors: { light: '#222', dark: '#ddd' } },
        ],
      },
      {
        keys: ['tools', 'commander', 'renamePresets'],
        value: [{ name: 'Photos', template: '[name]' }],
      },
    ]).saving;
    await tool.show(page, tab);
    const listed = page.messages.find((each) => each.type === 'listed');
    assert.ok(listed?.type === 'listed');
    assert.deepStrictEqual(listed.problems, []);
    const row = listed.settings.find(
      (each) => each.path === 'tools.commander.fileColors',
    );
    assert.strictEqual(row?.problems, undefined);
    assert.ok((row?.warnings?.length ?? 0) > 0);

    page.messages.length = 0;
    await tool.receive(page, {
      type: 'change',
      path: 'tools.commander.renamePresets',
      value: [{ name: '  Photos  ', template: '[name]' }],
    });
    const after = page.messages.find((each) => each.type === 'listed');
    assert.ok(after?.type === 'listed');
    assert.strictEqual(after.applied, 'tools.commander.renamePresets');
  });

  test('takes a change back everywhere when it could not be saved, saying so, and tells the page again of a file that cannot be changed', async () => {
    const folder = tempFolder('settings-tool');
    try {
      const file = path.join(folder, 'settings.user.json');
      const user = new UserSettings(defaultSettings(), file);
      const applied: (readonly [number, number])[] = [];
      const tool = new SettingsTool({
        userSettings: user,
        applied: (before, after) =>
          applied.push([before.cursor.width, after.cursor.width]),
        typing: () => undefined,
      });
      const page = new SettingsPage();
      await tool.show(page, tab);
      const failing = vi
        .spyOn(textFiles, 'writeAtomically')
        .mockRejectedValue(new Error('the disk is full'));
      await assert.rejects(
        tool.receive(page, { type: 'change', path: 'cursor.width', value: 5 }),
        /the disk is full/,
      );
      failing.mockRestore();
      assert.deepStrictEqual(applied, [
        [2, 5],
        [5, 2],
      ]);
      assert.strictEqual(page.valueOf('cursor.width'), 2);

      fs.writeFileSync(file, '{ broken');
      user.reload();
      page.types();
      await tool.receive(page, {
        type: 'change',
        path: 'cursor.width',
        value: 5,
      });
      const [listed] = page.messages;
      assert.ok(listed?.type === 'listed');
      assert.strictEqual(listed.changeable, false);
      assert.strictEqual(listed.problems.length, 1);
      assert.strictEqual(applied.length, 2);
    } finally {
      removeFolder(folder);
    }
  });

  test('re-applies rolled-back settings when UserSettings.save skips writing a non-object file without throwing, preserves wire order for refused and valid changes, and avoids spurious apply from external writes', async () => {
    const folder = tempFolder('settings-tool-rollback');
    try {
      const file = path.join(folder, 'settings.user.json');
      const user = new UserSettings(defaultSettings(), file);
      const applied: (readonly [number, number])[] = [];
      const tool = new SettingsTool({
        userSettings: user,
        applied: (before, after) =>
          applied.push([before.cursor.width, after.cursor.width]),
        typing: () => undefined,
      });
      const page = new SettingsPage();
      await tool.show(page, tab);
      page.types();

      await Promise.all([
        tool.receive(page, { type: 'change', path: 'cursor.width', value: 99 }),
        tool.receive(page, { type: 'change', path: 'cursor.width', value: 4 }),
      ]);
      assert.deepStrictEqual(page.types(), ['refused', 'listed']);
      assert.deepStrictEqual(applied, [[2, 4]]);

      applied.length = 0;
      const changeOne = tool.receive(page, {
        type: 'change',
        path: 'cursor.width',
        value: 6,
      });
      const external = user.setIn('git', 'showAllFiles', true);
      await Promise.all([changeOne, external]);
      assert.deepStrictEqual(applied, [[4, 6]]);

      applied.length = 0;
      fs.writeFileSync(file, '[]');
      await tool.receive(page, {
        type: 'change',
        path: 'cursor.width',
        value: 8,
      });
      assert.strictEqual(user.settings.cursor.width, 2);
      assert.deepStrictEqual(applied, [
        [6, 8],
        [8, 2],
      ]);
    } finally {
      removeFolder(folder);
    }
  });

  test('tags listed replies with applied when resetting a changed or already-usual setting', async () => {
    const { tool, user } = settingsTool();
    const page = new SettingsPage();
    await user.change([{ keys: ['cursor', 'width'], value: 6 }]).saving;
    await tool.show(page, tab);
    page.messages.length = 0;

    await tool.receive(page, { type: 'reset', path: 'cursor.width' });
    const afterChanged = page.messages.find((each) => each.type === 'listed');
    assert.ok(afterChanged?.type === 'listed');
    assert.strictEqual(afterChanged.applied, 'cursor.width');

    page.messages.length = 0;
    await tool.receive(page, { type: 'reset', path: 'cursor.width' });
    const afterSame = page.messages.find((each) => each.type === 'listed');
    assert.ok(afterSame?.type === 'listed');
    assert.strictEqual(afterSame.applied, 'cursor.width');
  });
});
