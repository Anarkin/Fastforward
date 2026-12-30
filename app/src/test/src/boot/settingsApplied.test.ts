import * as assert from 'node:assert';
import * as os from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, afterEach, beforeEach, suite, test, vi } from 'vitest';
import {
  AppliedSettings,
  needsReload,
  takenLive,
} from '../../../boot/settingsApplied';
import { blankOf } from '../../../lib/shared/shapes';
import { settingLeaves, type Settings } from '../../../shell/main/settings';
import { same, valueAt } from '../../../shell/main/settingsPaths';
import { themeCss } from '../../../shell/main/theme';
import { UserSettings } from '../../../shell/main/userSettings';
import { defaultSettings } from '../../helpers/fixtures';
import { closeViews, withView } from '../../helpers/harness';
import { recordingLog } from '../../helpers/stub';

const defaults = defaultSettings();

const otherTexts = new Map([
  ['saveFolder', '~/other'],
  ['tools.capture.shortcut', 'Ctrl+K'],
  ['tools.sizer.shortcut', 'Ctrl+Shift+K'],
]);

const changed = (path: string, value: unknown): Settings => {
  const user = new UserSettings(defaults);
  const { problems } = user.change([{ keys: path.split('.'), value }]);
  assert.deepStrictEqual(problems, [], path);
  return user.settings;
};

suite('Applying changed settings', () => {
  const noGit = join(os.tmpdir(), 'no-git');

  afterAll(closeViews);

  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  test('takes live only settings there are, none of which the stylesheet of the pages is made of, as a page reads that as it loads alone', () => {
    const leaves = new Map(
      settingLeaves(defaults).map((leaf) => [leaf.keys.join('.'), leaf]),
    );
    for (const path of takenLive) {
      const leaf = leaves.get(path);
      assert.ok(leaf, path);
      const { shape, keys } = leaf;
      const usual = valueAt(defaults, keys);
      const others =
        shape.kind === 'flag'
          ? [usual !== true]
          : shape.kind === 'choice'
            ? shape.choices
            : shape.kind === 'number'
              ? [shape.min ?? 1, shape.max ?? (shape.min ?? 1) + 1]
              : shape.kind === 'list'
                ? [shape.length === undefined ? [] : blankOf(shape)]
                : [otherTexts.get(path) ?? 'other'];
      for (const value of others) {
        const after = changed(path, value);
        assert.strictEqual(themeCss(after), themeCss(defaults), path);
        assert.strictEqual(needsReload(defaults, after), false, path);
      }
      assert.ok(
        shape.kind === 'list' || others.some((value) => !same(value, usual)),
        path,
      );
    }
  });

  test('reloads the pages for what they read as they load alone', () => {
    for (const [path, value] of [
      ['radius', '8px'],
      ['fonts.size', '14px'],
      ['colors.dark.focus', '#fff'],
      ['tools.git.colors.light.bubble', '#fff'],
      ['cursor.style', 'block'],
      ['text.tabSize', 2],
      ['tools.terminal.scrollback', 5],
      ['tools.commander.fileColors', []],
      ['tools.git.showAllFiles', true],
      ['tools.git.solo', true],
      ['windows.taskbarButtonPerWindow', false],
    ] as const) {
      assert.ok(needsReload(defaults, changed(path, value)), path);
    }
  });

  test('tells the pages of each change at once, and reloads them a single time once nothing changes or is typed for a while', () => {
    const told: boolean[] = [];
    let reloads = 0;
    const applied = new AppliedSettings(
      {
        tell: (_after, reloading) => told.push(reloading),
        reload: () => {
          reloads += 1;
        },
      },
      500,
    );
    applied.applied(defaults, changed('text.wordWrap', false));
    vi.advanceTimersByTime(5000);
    assert.deepStrictEqual([told, reloads], [[false], 0]);

    applied.typing();
    vi.advanceTimersByTime(5000);
    assert.strictEqual(reloads, 0);

    applied.applied(defaults, changed('fonts.size', '14px'));
    vi.advanceTimersByTime(400);
    applied.typing();
    vi.advanceTimersByTime(400);
    applied.applied(defaults, changed('text.wordWrap', false));
    vi.advanceTimersByTime(400);
    assert.deepStrictEqual([told, reloads], [[false, true, true], 0]);
    vi.advanceTimersByTime(100);
    assert.strictEqual(reloads, 1);
    vi.advanceTimersByTime(5000);
    assert.strictEqual(reloads, 1);
  });

  test('tells the pages open of every setting taken live, but for those the app reads anew each time it uses them', async () => {
    vi.useRealTimers();
    const readWhenUsed = new Set([
      'tabs.recentFolders',
      'windows.openingAnimation',
      'theme',
      'saveFolder',
      'tools.awake.enabled',
      'tools.sizer.showSizeOnResize',
      'tools.sizer.unit',
      'tools.sizer.sizes',
      'tools.terminal.shell',
      'tools.terminal.shellArgs',
      'tools.commander.thumbnailCacheMegabytes',
      'tools.git.keepGitRunning',
      'tools.http.followRedirects',
      'tools.http.verifyTls',
      'tools.http.timeoutSeconds',
    ]);
    const others: Readonly<Record<string, unknown>> = {
      dateFormat: 'DD',
      'tools.capture.shortcut': 'Ctrl+Shift+F9',
      'tools.sizer.shortcut': 'Ctrl+Shift+F10',
      'tools.commander.bookmarks': [resolve('work')],
      'tools.commander.renamePresets': [{ name: 'a', template: 'b' }],
      'tools.commander.imagePresets': [{ name: 'a' }],
    };
    const { log } = recordingLog();
    await withView(
      log,
      [],
      ({ page, settings, shell }) => {
        const told = () => {
          page.sent.length = 0;
          shell.reloadSettings(false);
          return JSON.stringify(page.sent);
        };
        const untold = settingLeaves(settings.defaults).flatMap(
          ({ keys, shape }) => {
            const name = keys.join('.');
            if (!takenLive.includes(name) || readWhenUsed.has(name)) {
              return [];
            }
            const usual = valueAt(settings.defaults, keys);
            const value =
              others[name] ??
              (shape.kind === 'choice'
                ? shape.choices.find((choice) => choice !== usual)
                : shape.kind === 'number'
                  ? Number(usual) + 1
                  : usual !== true);
            const before = told();
            assert.deepStrictEqual(
              settings.change([{ keys, value }]).problems,
              [],
              name,
            );
            const after = told();
            settings.change([{ keys, value: usual }]);
            return after === before ? [name] : [];
          },
        );
        assert.deepStrictEqual(untold, []);
        return Promise.resolve();
      },
      true,
      undefined,
      noGit,
    );
  });

  test('holds the reload while files are being changed, as it cut a running batch short, and reloads once that ends', () => {
    let held = true;
    let reloads = 0;
    const applied = new AppliedSettings({
      tell: () => undefined,
      reload: () => {
        reloads += 1;
      },
      held: () => held,
    });
    applied.applied(defaults, changed('fonts.size', '14px'));
    vi.advanceTimersByTime(5_000);
    applied.reload();
    vi.advanceTimersByTime(5_000);
    assert.strictEqual(reloads, 0);
    held = false;
    vi.advanceTimersByTime(500);
    assert.strictEqual(reloads, 1);
    vi.advanceTimersByTime(5_000);
    assert.strictEqual(reloads, 1);
    applied.reload();
    assert.strictEqual(reloads, 2);
  });

  test('cancels a pending reload timer on stop and ignores later applied, typing, or reload calls', () => {
    let reloads = 0;
    const applied = new AppliedSettings(
      {
        tell: () => undefined,
        reload: () => {
          reloads += 1;
        },
      },
      500,
    );
    applied.applied(defaults, changed('fonts.size', '14px'));
    applied.stop();
    vi.advanceTimersByTime(5_000);
    assert.strictEqual(reloads, 0);
    applied.applied(defaults, changed('fonts.size', '16px'));
    applied.typing();
    applied.reload();
    vi.advanceTimersByTime(5_000);
    assert.strictEqual(reloads, 0);
  });
});
