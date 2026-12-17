import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { noFilter, searchFilter } from '../../../../../lib/shared/filter';
import { plainSearch } from '../../../../../lib/shared/searchOptions';
import { UserSettings } from '../../../../../shell/main/userSettings';
import { listedSettings } from '../../../../../tools/settings/main/tool';
import { sectionsOf } from '../../../../../tools/settings/page/sections';
import { defaultSettings } from '../../../../helpers/fixtures';

const listed = (changes: readonly (readonly [string, unknown])[] = []) => {
  const user = new UserSettings(defaultSettings());
  assert.deepStrictEqual(
    user.change(
      changes.map(([path, value]) => ({ keys: path.split('.'), value })),
    ).problems,
    [],
  );
  return listedSettings(user).settings;
};

const drafted = () => false;

const pathsIn = (sections: ReturnType<typeof sectionsOf>) =>
  sections.flatMap(({ rows }) =>
    rows.flatMap(({ settings }) => settings.map(({ path }) => path)),
  );

const found = (query: string) =>
  pathsIn(
    sectionsOf(listed(), searchFilter(query, plainSearch), false, drafted),
  );

suite('Sections of the settings page', () => {
  test('list the settings in no section first, then those of the app, of the background tools and of the other tools, every setting once', () => {
    const settings = listed();
    const sections = sectionsOf(settings, noFilter, false, drafted);
    assert.deepStrictEqual(
      sections.slice(0, 4).map(({ id }) => id),
      ['general', 'tabs', 'windows', 'scrolling'],
    );
    assert.deepStrictEqual(
      sections
        .map(({ part }) => part)
        .filter((part, at, all) => part !== all[at - 1]),
      ['general', 'background', 'tools'],
    );
    assert.deepStrictEqual(
      pathsIn(sections).toSorted(),
      settings.map(({ path }) => path).toSorted(),
    );
  });

  test('find a setting by the words of its key, its section among them', () => {
    assert.deepStrictEqual(found('tabsize'), ['text.tabSize']);
    assert.ok(found('notices least').includes('notices.error.leastSeconds'));
    assert.ok(found('tools.git').includes('tools.git.solo'));
    assert.deepStrictEqual(found('nothing has these words'), []);
  });

  test('list only the settings changed when asked to, one being filled in too, marking the sections that have one whatever is searched', () => {
    const settings = listed([
      ['text.tabSize', 2],
      ['tools.canvas.showGrid', true],
    ]);
    const sections = sectionsOf(
      settings,
      noFilter,
      true,
      (path) => path === 'tools.commander.bookmarks',
    );
    assert.deepStrictEqual(pathsIn(sections), [
      'text.tabSize',
      'tools.commander.bookmarks',
      'tools.canvas.showGrid',
    ]);
    assert.ok(
      sections.every(({ matched }) => matched),
      'changedOnly should not mark sections unmatched in the nav',
    );
    const counts = sectionsOf(
      settings,
      searchFilter('zzz', plainSearch),
      false,
      drafted,
    );
    assert.deepStrictEqual(
      counts.filter(({ changed }) => changed).map(({ id }) => id),
      ['text', 'tools.canvas'],
    );
    assert.ok(counts.every(({ matched }) => !matched));
  });

  test('put the light and the dark side of a setting in one row, found and listed as changed together by either', () => {
    const settings = listed([['tools.terminal.colors.dark.icon', '#123']]);
    const rowsFound = (query: string) =>
      sectionsOf(
        settings,
        searchFilter(query, plainSearch),
        true,
        drafted,
      ).flatMap(({ rows }) =>
        rows.map(({ path, settings: own }) => [path, own.length]),
      );
    for (const query of [
      '',
      'tools.terminal.colors.light.icon',
      'tools.terminal.colors.dark.icon',
      '{light|dark}.icon',
    ]) {
      assert.deepStrictEqual(
        rowsFound(query),
        [['tools.terminal.colors.{light|dark}.icon', 2]],
        query,
      );
    }
    assert.strictEqual(
      sectionsOf(settings, noFilter, false, drafted).find(
        ({ id }) => id === 'tools.terminal',
      )?.changed,
      true,
    );
  });
});
