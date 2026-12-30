import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterEach, beforeEach, suite, test, vi } from 'vitest';
import { UserSettings } from '../../../../shell/main/userSettings';
import * as readTextModule from '../../../../shell/main/readText';
import { plainOf } from '../../../../lib/shared/sentences';
import { strings } from '../../../../lib/shared/strings';
import { defaultSettings } from '../../../helpers/fixtures';
import { removeFolder, tempFolder } from '../../../helpers/tempFolders';
import { symlinkOrSkip } from '../../../helpers/links';

const defaults = defaultSettings();

const group = (extension: string) => ({
  extensions: [extension],
  colors: { light: '#111111', dark: '#eeeeee' },
});

suite('User settings file', () => {
  let folder: string;
  let file: string;

  beforeEach(() => {
    folder = tempFolder('settings');
    file = path.join(folder, 'settings.user.json');
  });

  afterEach(() => {
    vi.restoreAllMocks();
    removeFolder(folder);
  });

  const written = (): unknown => JSON.parse(fs.readFileSync(file, 'utf8'));

  test('starts from the defaults without a file', () => {
    const user = new UserSettings(defaults, file);
    assert.deepStrictEqual(user.settings, defaults);
    assert.deepStrictEqual(user.problems, []);
  });

  test('saves only the settings changed, dropping one set back to its default', async () => {
    const user = new UserSettings(defaults, file);
    await user.setIn('diff', 'ignoreWhitespace', false);
    await user.setIn('git', 'showAllFiles', true);
    await user.setIn('viewer', 'realSize', true);
    assert.deepStrictEqual(written(), {
      tools: {
        diff: { ignoreWhitespace: false },
        git: { showAllFiles: true },
        viewer: { realSize: true },
      },
    });
    await user.setIn('diff', 'ignoreWhitespace', true);
    assert.deepStrictEqual(written(), {
      tools: { git: { showAllFiles: true }, viewer: { realSize: true } },
    });
    assert.strictEqual(
      new UserSettings(defaults, file).settings.tools.git.showAllFiles,
      true,
    );
    await user.setIn('git', 'showAllFiles', false);
    await user.setIn('viewer', 'realSize', false);
    assert.deepStrictEqual(written(), {});
  });

  test('neither saves nor takes a value the settings would not take as written, nor none at all, keeping the one in use, as the page asking for it is not trusted', async () => {
    const user = new UserSettings(defaults, file);
    await user.setIn('viewer', 'realSize', true);
    await user.setIn('viewer', 'realSize', JSON.parse('{ "evil": "x" }'));
    await user.setIn('viewer', 'realSize', JSON.parse('{}').on);
    await user.setIn('diff', 'diffLayout', JSON.parse('"grid"'));
    await user.setIn('git', 'columnWidths', JSON.parse('["a", null]'));
    await user.setIn('git', 'columnWidths', [Number.NaN, 200]);
    await user.setIn('git', 'autoFetch', JSON.parse('"yes"'));
    assert.deepStrictEqual(written(), {
      tools: { viewer: { realSize: true } },
    });
    assert.strictEqual(user.settings.tools.viewer.realSize, true);
    assert.deepStrictEqual(user.settings.tools, {
      ...defaults.tools,
      viewer: { ...defaults.tools.viewer, realSize: true },
    });
    assert.strictEqual(user.reload(), false);
    assert.deepStrictEqual(user.problems, []);
  });

  test('keeps what was written by hand when saving a change, even what it does not know', async () => {
    fs.writeFileSync(file, JSON.stringify({ sollo: true, theme: 'blue' }));
    const user = new UserSettings(defaults, file);
    await user.setIn('git', 'collapseMerges', false);
    assert.deepStrictEqual(written(), {
      sollo: true,
      theme: 'blue',
      tools: { git: { collapseMerges: false } },
    });
  });

  test('reads and saves a file an editor wrote with a byte order mark', async () => {
    fs.writeFileSync(
      file,
      `\uFEFF${JSON.stringify({ tools: { viewer: { realSize: true } } })}`,
    );
    const user = new UserSettings(defaults, file);
    assert.strictEqual(user.settings.tools.viewer.realSize, true);
    assert.deepStrictEqual(user.problems, []);
    await user.setIn('git', 'collapseMerges', false);
    assert.deepStrictEqual(written(), {
      tools: { git: { collapseMerges: false }, viewer: { realSize: true } },
    });
  });

  test('says when a color group of the commander lists an extension an earlier one does, keeping the colors as written', () => {
    const colors = { light: '#000', dark: '#fff' };
    const fileColors = [
      { extensions: ['exe'], colors },
      { extensions: ['EXE', 'md'], colors },
    ];
    fs.writeFileSync(
      file,
      JSON.stringify({ tools: { commander: { fileColors } } }),
    );
    const user = new UserSettings(defaults, file);
    assert.deepStrictEqual(
      user.settings.tools.commander.fileColors,
      fileColors,
    );
    assert.deepStrictEqual(user.problems, [
      strings.settings.fileColorTwice('exe', 0, 1),
    ]);
  });

  test('neither reads nor overwrites a file that is no valid JSON', async () => {
    fs.writeFileSync(file, '{ "solo": tru');
    const user = new UserSettings(defaults, file);
    assert.deepStrictEqual(user.settings, defaults);
    assert.match(plainOf(user.problems[0] ?? ''), /not valid JSON/);
    await user.setIn('viewer', 'realSize', true);
    assert.strictEqual(user.settings.tools.viewer.realSize, true);
    assert.strictEqual(fs.readFileSync(file, 'utf8'), '{ "solo": tru');
  });

  test('neither reads nor overwrites a file that is no JSON object', async () => {
    fs.writeFileSync(file, '[{ "solo": true }]');
    const user = new UserSettings(defaults, file);
    assert.deepStrictEqual(user.settings, defaults);
    assert.deepStrictEqual(user.problems, [
      'The user settings are not a JSON object',
    ]);
    await user.setIn('viewer', 'realSize', true);
    assert.strictEqual(user.settings.tools.viewer.realSize, true);
    assert.strictEqual(fs.readFileSync(file, 'utf8'), '[{ "solo": true }]');
  });

  test('neither reads nor overwrites a file that cannot be read, and says so', async () => {
    fs.mkdirSync(file);
    const user = new UserSettings(defaults, file);
    assert.deepStrictEqual(user.settings, defaults);
    assert.match(plainOf(user.problems[0] ?? ''), /could not be read/);
    await user.setIn('viewer', 'realSize', true);
    assert.strictEqual(user.settings.tools.viewer.realSize, true);
    assert.ok(fs.statSync(file).isDirectory());
    assert.deepStrictEqual(
      fs
        .readdirSync(path.dirname(file))
        .filter((name) => name.endsWith('.tmp')),
      [],
    );
  });

  test('saves to the file a symlink points to, keeping the symlink', async (context) => {
    const target = path.join(folder, 'dotfiles.json');
    fs.writeFileSync(target, '{}');
    symlinkOrSkip(context, target, file);
    const user = new UserSettings(defaults, file);
    await user.setIn('viewer', 'realSize', true);
    assert.ok(fs.lstatSync(file).isSymbolicLink());
    assert.deepStrictEqual(JSON.parse(fs.readFileSync(target, 'utf8')), {
      tools: { viewer: { realSize: true } },
    });
  });

  test('saves to the file a symlink points to while that file is missing, keeping the symlink', async (context) => {
    const target = path.join(folder, 'dotfiles', 'settings.json');
    fs.mkdirSync(path.dirname(target));
    symlinkOrSkip(context, path.join('dotfiles', 'settings.json'), file);
    const user = new UserSettings(defaults, file);
    assert.deepStrictEqual(user.problems, []);
    await user.setIn('viewer', 'realSize', true);
    assert.ok(fs.lstatSync(file).isSymbolicLink());
    assert.deepStrictEqual(JSON.parse(fs.readFileSync(target, 'utf8')), {
      tools: { viewer: { realSize: true } },
    });
  });

  test('keeps a change still being saved when reading the file its earlier save wrote', async () => {
    const user = new UserSettings(defaults, file);
    await user.setIn('git', 'collapseMerges', false);
    const saving = user.setIn('viewer', 'realSize', true);
    assert.strictEqual(user.reload(), false);
    assert.strictEqual(user.settings.tools.viewer.realSize, true);
    await saving;
    assert.strictEqual(user.reload(), false);
    assert.strictEqual(user.settings.tools.viewer.realSize, true);
  });

  test('takes a change made to the file while its own change is still being saved', async () => {
    const user = new UserSettings(defaults, file);
    await user.setIn('git', 'collapseMerges', false);
    const saving = user.setIn('viewer', 'realSize', true);
    fs.writeFileSync(
      file,
      JSON.stringify({
        tools: { git: { showAllFiles: !defaults.tools.git.showAllFiles } },
      }),
    );
    assert.strictEqual(user.reload(), true);
    assert.strictEqual(
      user.settings.tools.git.showAllFiles,
      !defaults.tools.git.showAllFiles,
    );
    assert.strictEqual(user.settings.tools.viewer.realSize, true);
    await saving;
    assert.strictEqual(user.reload(), false);
    assert.strictEqual(
      user.settings.tools.git.showAllFiles,
      !defaults.tools.git.showAllFiles,
    );
    assert.strictEqual(user.settings.tools.viewer.realSize, true);
  });

  test('keeps a change made to the file since it was read when saving its own', async () => {
    const user = new UserSettings(defaults, file);
    fs.writeFileSync(
      file,
      JSON.stringify({ tools: { viewer: { realSize: true } } }),
    );
    await user.setIn('git', 'collapseMerges', false);
    assert.deepStrictEqual(JSON.parse(fs.readFileSync(file, 'utf8')), {
      tools: { git: { collapseMerges: false }, viewer: { realSize: true } },
    });
    assert.strictEqual(user.reload(), true);
    assert.strictEqual(user.settings.tools.viewer.realSize, true);
    assert.strictEqual(user.settings.tools.git.collapseMerges, false);
  });

  test('keeps a change made to the file while its own save waits for the file to be free, rather than writing over it what it read before', async () => {
    const user = new UserSettings(defaults, file);
    const { rename } = fs.promises;
    let held = true;
    Reflect.set(fs.promises, 'rename', (...args: Parameters<typeof rename>) => {
      if (!held) {
        return rename(...args);
      }
      held = false;
      fs.writeFileSync(
        file,
        JSON.stringify({ tools: { viewer: { realSize: true } } }),
      );
      return Promise.reject(
        Object.assign(new Error('EBUSY'), { code: 'EBUSY' }),
      );
    });
    try {
      await user.setIn('git', 'collapseMerges', false);
    } finally {
      Reflect.set(fs.promises, 'rename', rename);
    }
    assert.deepStrictEqual(written(), {
      tools: { git: { collapseMerges: false }, viewer: { realSize: true } },
    });
  });

  test('keeps a change made to the file while its own save writes its text beside it, rather than putting that text in its place', async () => {
    fs.writeFileSync(file, '{}\n');
    const user = new UserSettings(defaults, file);
    const { open } = fs.promises;
    let changed = false;
    Reflect.set(
      fs.promises,
      'open',
      async (...args: Parameters<typeof open>) => {
        const handle = await open(...args);
        if (!changed && String(args[0]) !== file) {
          changed = true;
          fs.writeFileSync(
            file,
            JSON.stringify({ tools: { viewer: { realSize: true } } }),
          );
        }
        return handle;
      },
    );
    try {
      await user.setIn('git', 'collapseMerges', false);
    } finally {
      Reflect.set(fs.promises, 'open', open);
    }
    assert.ok(changed);
    assert.deepStrictEqual(written(), {
      tools: { git: { collapseMerges: false }, viewer: { realSize: true } },
    });
  });

  test('keeps a same-size change made to the file while saving when its 64-bit inode changes by one above 2^53, where float64 loses precision', async () => {
    fs.writeFileSync(file, '{"a":1}\n');
    const realFile = fs.realpathSync.native(file);
    const user = new UserSettings(defaults, file);
    let ino = 17_451_448_559_236_875n;
    const stat = fs.promises.stat.bind(fs.promises);
    vi.spyOn(fs.promises, 'stat').mockImplementation(
      async (target, options) => {
        const stats = await stat(target, options);
        if (String(target) === file || String(target) === realFile) {
          Object.assign(
            stats,
            options?.bigint
              ? { ino, mtimeNs: 1_000_000_000n }
              : { ino: Number(ino), mtimeMs: 1_000 },
          );
        }
        return stats;
      },
    );
    const { open } = fs.promises;
    let changed = false;
    Reflect.set(
      fs.promises,
      'open',
      async (...args: Parameters<typeof open>) => {
        const handle = await open(...args);
        if (
          !changed &&
          String(args[0]) !== file &&
          String(args[0]) !== realFile
        ) {
          changed = true;
          fs.writeFileSync(file, '{"b":2}\n');
          ino = 17_451_448_559_236_876n;
        }
        return handle;
      },
    );
    try {
      await user.setIn('git', 'collapseMerges', false);
    } finally {
      Reflect.set(fs.promises, 'open', open);
    }
    assert.ok(changed);
    assert.deepStrictEqual(written(), {
      b: 2,
      tools: { git: { collapseMerges: false } },
    });
  });

  test('leaves a file broken since it was read alone when saving', async () => {
    const user = new UserSettings(defaults, file);
    fs.writeFileSync(file, '{ "solo": ');
    await user.setIn('git', 'collapseMerges', false);
    assert.strictEqual(fs.readFileSync(file, 'utf8'), '{ "solo": ');
  });

  test('leaves a file that became no JSON object since it was read alone when saving', async () => {
    const user = new UserSettings(defaults, file);
    fs.writeFileSync(file, '[]');
    await user.setIn('git', 'collapseMerges', false);
    assert.strictEqual(fs.readFileSync(file, 'utf8'), '[]');
  });

  test('reads the file again once it changes, telling a change from its own saves', async () => {
    const user = new UserSettings(defaults, file);
    await user.setIn('git', 'collapseMerges', false);
    assert.strictEqual(user.reload(), false);
    fs.writeFileSync(
      file,
      JSON.stringify({ tools: { viewer: { realSize: true } } }),
    );
    assert.strictEqual(user.reload(), true);
    assert.strictEqual(user.settings.tools.viewer.realSize, true);
    assert.strictEqual(user.settings.tools.git.collapseMerges, true);
    assert.strictEqual(user.reload(), false);
  });

  test('takes new defaults, keeping the changes in the file over them', async () => {
    const user = new UserSettings(defaults, file);
    await user.setIn('viewer', 'realSize', true);
    const changed = user.replaceDefaults({
      ...defaults,
      tools: {
        ...defaults.tools,
        viewer: { ...defaults.tools.viewer, realSize: false },
        git: { ...defaults.tools.git, collapseMerges: false },
      },
    });
    assert.strictEqual(changed, true);
    assert.strictEqual(user.settings.tools.git.collapseMerges, false);
    assert.strictEqual(user.settings.tools.viewer.realSize, true);
    assert.strictEqual(user.replaceDefaults(user.defaults), false);
  });

  test('merges a settings file created concurrently during the first save instead of overwriting it', async () => {
    const user = new UserSettings(defaults, file);
    const { open } = fs.promises;
    let createdMeanwhile = false;
    Reflect.set(
      fs.promises,
      'open',
      async (...args: Parameters<typeof open>) => {
        const handle = await open(...args);
        if (!createdMeanwhile && String(args[0]) !== file) {
          createdMeanwhile = true;
          fs.writeFileSync(
            file,
            JSON.stringify({ tools: { viewer: { realSize: true } } }),
          );
        }
        return handle;
      },
    );
    try {
      await user.setIn('git', 'collapseMerges', false);
    } finally {
      Reflect.set(fs.promises, 'open', open);
    }
    assert.strictEqual(createdMeanwhile, true);
    assert.deepStrictEqual(written(), {
      tools: { git: { collapseMerges: false }, viewer: { realSize: true } },
    });
  });

  test('retries transient EBUSY reads in read(), reconciles failed or skipped writes cleanly, and detects same-size same-tick edits via content hash', async () => {
    fs.writeFileSync(file, '{"text":{"tabSize":2}}\n');
    const realFile = fs.realpathSync.native(file);
    const originalReadText = readTextModule.readText;
    let busyCount = 0;
    const readSpy = vi
      .spyOn(readTextModule, 'readText')
      .mockImplementation((target) => {
        if (target === file && busyCount < 2) {
          busyCount += 1;
          return Object.assign(new Error('resource busy'), { code: 'EBUSY' });
        }
        return originalReadText(target);
      });
    const user = new UserSettings(defaults, file);
    readSpy.mockRestore();
    assert.strictEqual(busyCount, 2);
    assert.deepStrictEqual(user.problems, []);
    assert.strictEqual(user.settings.text.tabSize, 2);

    const stat = fs.promises.stat.bind(fs.promises);
    const statSpy = vi
      .spyOn(fs.promises, 'stat')
      .mockImplementation(async (target, options) => {
        const stats = await stat(target, options);
        if (String(target) === file || String(target) === realFile) {
          Object.assign(
            stats,
            options?.bigint
              ? { ino: 100n, mtimeNs: 1_000_000_000n }
              : { ino: 100, mtimeMs: 1_000 },
          );
        }
        return stats;
      });
    const { open } = fs.promises;
    let swapped = false;
    Reflect.set(
      fs.promises,
      'open',
      async (...args: Parameters<typeof open>) => {
        const handle = await open(...args);
        if (
          !swapped &&
          String(args[0]) !== file &&
          String(args[0]) !== realFile
        ) {
          swapped = true;
          fs.writeFileSync(file, '{"text":{"tabSize":8}}\n');
        }
        return handle;
      },
    );
    try {
      await user.setIn('git', 'collapseMerges', false);
    } finally {
      Reflect.set(fs.promises, 'open', open);
      statSpy.mockRestore();
    }
    assert.strictEqual(swapped, true);
    assert.deepStrictEqual(written(), {
      text: { tabSize: 8 },
      tools: { git: { collapseMerges: false } },
    });

    const renameSpy = vi
      .spyOn(fs.promises, 'rename')
      .mockRejectedValueOnce(
        Object.assign(new Error('disk full'), { code: 'ENOSPC' }),
      );
    await assert.rejects(user.setIn('viewer', 'realSize', true), {
      code: 'ENOSPC',
    });
    renameSpy.mockRestore();
    assert.strictEqual(user.settings.tools.viewer.realSize, false);
    fs.writeFileSync(
      file,
      JSON.stringify({ tools: { viewer: { realSize: true } } }),
    );
    assert.strictEqual(user.reload(), true);
    assert.strictEqual(user.settings.tools.viewer.realSize, true);

    const renameFailFirst = vi
      .spyOn(fs.promises, 'rename')
      .mockRejectedValueOnce(
        Object.assign(new Error('disk full'), { code: 'ENOSPC' }),
      );
    const firstWrite = user.setIn('viewer', 'realSize', false);
    const secondWrite = user.setIn('viewer', 'realSize', true);
    await assert.rejects(firstWrite, { code: 'ENOSPC' });
    await secondWrite;
    renameFailFirst.mockRestore();
    assert.strictEqual(user.settings.tools.viewer.realSize, true);

    fs.writeFileSync(file, '{ broken');
    await user.setIn('viewer', 'realSize', false);
    fs.writeFileSync(
      file,
      JSON.stringify({ tools: { viewer: { realSize: true } } }),
    );
    assert.strictEqual(user.reload(), true);
    assert.strictEqual(user.settings.tools.viewer.realSize, true);
  });

  test('drops no list that has a wrong item as one of it is changed, saying so, until the list is set back to its default, as the defaults shown in its place were saved over all of it', async () => {
    const wrong = {
      tools: {
        commander: {
          fileColors: [
            group('a'),
            { extensions: ['b'], colors: { light: '#111111' } },
          ],
          renamePresets: [{ name: 'Mine', wrong: true }],
        },
      },
    };
    fs.writeFileSync(file, JSON.stringify(wrong));
    const user = new UserSettings(defaults, file);
    const keys = ['tools', 'commander', 'fileColors'];
    const { problems, saving } = user.change([{ keys, value: [group('c')] }]);
    await saving;
    assert.deepStrictEqual(problems.map(plainOf), [
      plainOf(strings.settings.wrongListKept(keys.join('.'))),
    ]);
    await assert.rejects(
      user.setIn('commander', 'renamePresets', []).then(() =>
        user.setIn('commander', 'bookmarks', ['/a']).then(() => {
          fs.writeFileSync(
            file,
            JSON.stringify({ tools: { commander: { bookmarks: [1] } } }),
          );
          user.reload();
          return user.setIn('commander', 'bookmarks', ['/b']);
        }),
      ),
      /bookmarks/,
    );
    assert.deepStrictEqual(written(), {
      tools: { commander: { bookmarks: [1] } },
    });
  });

  test('sets a list with a wrong item back to its default, and then takes another', async () => {
    fs.writeFileSync(
      file,
      JSON.stringify({ tools: { commander: { bookmarks: ['/a', 1] } } }),
    );
    const user = new UserSettings(defaults, file);
    await user.setIn('commander', 'bookmarks', []);
    assert.deepStrictEqual(written(), {});
    await user.setIn('commander', 'bookmarks', ['/b']);
    assert.deepStrictEqual(written(), {
      tools: { commander: { bookmarks: ['/b'] } },
    });
  });

  test('serializes afterSaved actions with in-flight and subsequent saves', async () => {
    const user = new UserSettings(defaults, file);
    const { open } = fs.promises;
    const reachedOpen = Promise.withResolvers<void>();
    const releaseSave = Promise.withResolvers<void>();
    const actionStarted = Promise.withResolvers<void>();
    const releaseAction = Promise.withResolvers<void>();
    let held = false;
    const order: string[] = [];
    Reflect.set(
      fs.promises,
      'open',
      async (...args: Parameters<typeof open>) => {
        if (!held && String(args[0]) !== file) {
          held = true;
          reachedOpen.resolve();
          await releaseSave.promise;
        }
        return open(...args);
      },
    );
    try {
      const firstSave = user.setIn('viewer', 'realSize', true).then(() => {
        order.push('first-save');
      });
      await reachedOpen.promise;
      const ensured = user.afterSaved(async () => {
        order.push('after-saved-start');
        assert.strictEqual(fs.existsSync(file), true);
        actionStarted.resolve();
        await releaseAction.promise;
        order.push('after-saved-end');
      });
      releaseSave.resolve();
      await actionStarted.promise;
      const secondSave = user.setIn('git', 'collapseMerges', false).then(() => {
        order.push('second-save');
      });
      assert.deepStrictEqual(order, ['first-save', 'after-saved-start']);
      releaseAction.resolve();
      await Promise.all([firstSave, ensured, secondSave]);
    } finally {
      releaseSave.resolve();
      releaseAction.resolve();
      Reflect.set(fs.promises, 'open', open);
    }
    assert.deepStrictEqual(order, [
      'first-save',
      'after-saved-start',
      'after-saved-end',
      'second-save',
    ]);
    assert.deepStrictEqual(written(), {
      tools: { viewer: { realSize: true }, git: { collapseMerges: false } },
    });
  });
});

suite('Default settings', () => {
  test('takes new defaults, keeping the user changes over them', async () => {
    const user = new UserSettings(defaults);
    await user.setIn('viewer', 'realSize', true);
    const changed = user.replaceDefaults({
      ...defaults,
      tools: {
        ...defaults.tools,
        viewer: { ...defaults.tools.viewer, realSize: false },
        git: { ...defaults.tools.git, collapseMerges: false },
      },
    });
    assert.strictEqual(changed, true);
    assert.strictEqual(user.settings.tools.git.collapseMerges, false);
    assert.strictEqual(user.settings.tools.viewer.realSize, true);
    assert.strictEqual(user.defaults.tools.git.collapseMerges, false);
    assert.strictEqual(user.replaceDefaults(user.defaults), false);
  });

  test('takes no value the settings would not, keeping the one in use', async () => {
    const user = new UserSettings(defaults);
    await user.setIn('diff', 'diffLayout', JSON.parse('"grid"'));
    assert.strictEqual(user.replaceDefaults(user.defaults), false);
    assert.deepStrictEqual(user.problems, []);
    assert.deepStrictEqual(user.settings, defaults);
  });

  test('normalizes valid tools.sizer.sizes entries and refuses invalid or out-of-bounds sizes', async () => {
    const user = new UserSettings(defaults);
    const ok = user.change([
      {
        keys: ['tools', 'sizer', 'sizes'],
        value: [' 1280 × 720 ', '1920X1080'],
      },
    ]);
    await ok.saving;
    assert.deepStrictEqual(ok.problems, []);
    assert.deepStrictEqual(user.settings.tools.sizer.sizes, [
      '1280x720',
      '1920x1080',
    ]);

    const bad = user.change([
      {
        keys: ['tools', 'sizer', 'sizes'],
        value: ['1280x720', '50x50', 'wide'],
      },
    ]);
    await bad.saving;
    assert.strictEqual(bad.problems.length, 2);
    assert.deepStrictEqual(user.settings.tools.sizer.sizes, [
      '1280x720',
      '1920x1080',
    ]);
  });
});
