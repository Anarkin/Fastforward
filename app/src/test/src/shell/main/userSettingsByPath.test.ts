import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterEach, beforeEach, suite, test } from 'vitest';
import { UserSettings } from '../../../../shell/main/userSettings';
import { plainOf } from '../../../../lib/shared/sentences';
import { defaultSettings } from '../../../helpers/fixtures';
import { removeFolder, tempFolder } from '../../../helpers/tempFolders';

const defaults = defaultSettings();

suite('User settings by path', () => {
  let folder: string;
  let file: string;

  beforeEach(() => {
    folder = tempFolder('settings-by-path');
    file = path.join(folder, 'settings.user.json');
  });

  afterEach(() => removeFolder(folder));

  const written = (): unknown => JSON.parse(fs.readFileSync(file, 'utf8'));
  const write = (content: unknown) =>
    fs.writeFileSync(file, JSON.stringify(content));

  test('changes a setting at any depth, saving it alone', async () => {
    const user = new UserSettings(defaults, file);
    const change = user.change([
      { keys: ['notices', 'info', 'leastSeconds'], value: 9 },
    ]);
    assert.deepStrictEqual(change.problems, []);
    assert.strictEqual(user.settings.notices.info.leastSeconds, 9);
    await change.saving;
    assert.deepStrictEqual(written(), {
      notices: { info: { leastSeconds: 9 } },
    });
    assert.strictEqual(user.reload(), false);
  });

  test('says why it refuses a value, neither taking nor saving any of the changes asked with it', async () => {
    const user = new UserSettings(defaults, file);
    const change = user.change([
      { keys: ['theme'], value: 'dark' },
      { keys: ['cursor', 'width'], value: 99 },
    ]);
    assert.deepStrictEqual(change.problems.map(plainOf), [
      '"cursor.width" should be between 1 and 10',
    ]);
    await change.saving;
    assert.deepStrictEqual(
      user.change([{ keys: ['theme'], value: {} }]).problems.map(plainOf),
      ['"theme" should be a string'],
    );
    assert.deepStrictEqual(user.settings, defaults);
    assert.strictEqual(fs.existsSync(file), false);
  });

  test('saves several changes in one write, dropping each set back to its default and keeping what it does not know', async () => {
    write({ sollo: true, theme: 'dark', fonts: { size: '14px' } });
    const user = new UserSettings(defaults, file);
    let saves = 0;
    const watcher = fs.watch(folder, (_event, name) => {
      saves += name === path.basename(file) ? 1 : 0;
    });
    await user.change([
      { keys: ['theme'], value: defaults.theme },
      { keys: ['fonts', 'size'], value: defaults.fonts.size },
      { keys: ['cursor', 'blink'], value: false },
    ]).saving;
    watcher.close();
    assert.ok(saves <= 3, `${saves} events`);
    assert.deepStrictEqual(written(), {
      sollo: true,
      cursor: { blink: false },
    });
  });

  test('tells the problems of a setting written wrong by hand, until it is changed or set back, telling no change from outside then', async () => {
    write({ text: { tabSize: 'wide' }, cursor: { width: 99 }, theme: {} });
    const user = new UserSettings(defaults, file);
    const said = (keys: readonly string[]) =>
      user
        .known()
        .find((each) => each.keys.join() === keys.join())
        ?.problems.map(plainOf);
    assert.deepStrictEqual(said(['text', 'tabSize']), [
      '"text.tabSize" should be a number',
    ]);
    assert.deepStrictEqual(said(['theme']), ['"theme" should be a string']);
    assert.deepStrictEqual(said(['cursor', 'blink']), []);
    assert.strictEqual(user.problems.length, 3);
    await user.change([{ keys: ['text', 'tabSize'], value: 2 }]).saving;
    await user.change([
      { keys: ['cursor', 'width'], value: defaults.cursor.width },
    ]).saving;
    assert.deepStrictEqual(said(['text', 'tabSize']), []);
    assert.deepStrictEqual(user.problems.map(plainOf), [
      '"theme" should be a string',
    ]);
    assert.deepStrictEqual(written(), { text: { tabSize: 2 }, theme: {} });
    assert.strictEqual(user.reload(), false);
  });

  test('tells whether the file can be changed, leaving one that cannot alone', async () => {
    fs.writeFileSync(file, '{ broken');
    const user = new UserSettings(defaults, file);
    assert.strictEqual(user.changeable, false);
    await user.change([{ keys: ['theme'], value: 'dark' }]).saving;
    assert.strictEqual(fs.readFileSync(file, 'utf8'), '{ broken');
    write({});
    user.reload();
    assert.strictEqual(user.changeable, true);
  });

  test('tells who listens of each change, its own or from outside, and of none once they stop', async () => {
    const user = new UserSettings(defaults, file);
    let told = 0;
    const stop = user.listen(() => {
      told += 1;
    });
    await user.change([{ keys: ['theme'], value: 'dark' }]).saving;
    assert.strictEqual(told, 1);
    await user.setText('wordWrap', !defaults.text.wordWrap);
    assert.strictEqual(told, 2);
    user.reload();
    assert.strictEqual(told, 2);
    write({});
    user.reload();
    assert.strictEqual(told, 3);
    stop();
    await user.change([{ keys: ['theme'], value: 'light' }]).saving;
    assert.strictEqual(told, 3);
  });

  test('holds each change to the defaults, as reading the file does, not to the list in use, whose first item may be of another kind or gone', async () => {
    const user = new UserSettings(defaults, file);
    const keys = ['tools', 'commander', 'fileColors'];
    const colors = { light: '#000', dark: '#fff' };
    const changed = (value: unknown) => {
      const change = user.change([{ keys, value }]);
      return change.saving.then(() => change.problems.map(plainOf));
    };
    const words = { extensions: 'languages', colors };
    const list = { extensions: ['log'], colors };
    assert.deepStrictEqual(await changed([words]), []);
    assert.deepStrictEqual(await changed([words, list]), []);
    assert.deepStrictEqual(user.settings.tools.commander.fileColors, [
      words,
      list,
    ]);
    assert.deepStrictEqual(
      await changed(defaults.tools.commander.fileColors),
      [],
    );
    assert.deepStrictEqual(written(), {});

    assert.deepStrictEqual(await changed([]), []);
    const [problem] = await changed([
      { ...list, colors: { ...colors, dark: 'a;b' } },
    ]);
    assert.match(problem ?? '', /fileColors\[0\]\.colors\.dark/);
    assert.deepStrictEqual(written(), {
      tools: { commander: { fileColors: [] } },
    });
    assert.strictEqual(user.reload(), false);
  });
});
