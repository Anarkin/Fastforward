import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { createSettingsStore } from '../../../../../tools/settings/page/store';
import { shownView } from '../../../../../tools/settings/page/state';
import type {
  Setting,
  SettingsToHost,
} from '../../../../../tools/settings/shared/protocol';
import type { ToolViews } from '../../../../../shell/page/toolViews';

const width = (value: unknown, problems?: readonly string[]): Setting => ({
  path: 'cursor.width',
  shape: { kind: 'number', min: 1, max: 16 },
  value,
  usual: 2,
  ...(problems !== undefined && { problems }),
});

const bookmarks = (value: readonly string[]): Setting => ({
  path: 'tools.commander.bookmarks',
  shape: { kind: 'list', item: { kind: 'text' } },
  value,
  usual: [],
});

const presets = (value: unknown): Setting => ({
  ...bookmarks([]),
  path: 'tools.commander.imagePresets',
  value,
});

const listed = (...settings: readonly Setting[]) =>
  ({ type: 'listed', settings, problems: [], changeable: true }) as const;

function opened(
  settings: readonly Setting[] = [width(2), bookmarks([])],
  views?: ToolViews,
) {
  const posted: SettingsToHost[] = [];
  const store = createSettingsStore(
    (message) => posted.push(message),
    {},
    views,
  );
  const state = () => store.getState();
  state().receive({ type: 'show', tab: '1' });
  state().receive(listed(...settings));
  return { posted, state, view: () => shownView(state()) };
}

const presetSetting = (value: readonly Record<string, unknown>[]) => ({
  path: 'tools.commander.renamePresets',
  shape: {
    kind: 'list' as const,
    item: {
      kind: 'record' as const,
      fields: {
        name: { kind: 'text' as const },
        template: { kind: 'text' as const },
      },
      optional: [],
    },
  },
  value,
  usual: [{ name: 'Photos', template: '[name]' }],
});

suite('Settings store', () => {
  test('shows a value as it is sent, until the settings listed next hold it', () => {
    const { posted, state, view } = opened();
    state().change('cursor.width', 3);
    assert.deepStrictEqual(posted, [
      { type: 'change', path: 'cursor.width', value: 3 },
    ]);
    assert.strictEqual(view().drafts['cursor.width']?.value, 3);
    state().receive(listed(width(3), bookmarks([])));
    assert.deepStrictEqual(view().drafts, {});
  });

  test('keeps a value refused, with why, through other changes, until it is changed again or set back', () => {
    const { state, view } = opened();
    state().change('cursor.width', 99);
    state().receive({
      type: 'refused',
      path: 'cursor.width',
      problems: ['too wide'],
    });
    state().receive(listed(width(2), bookmarks(['/a'])));
    assert.deepStrictEqual(view().drafts, {
      'cursor.width': { value: 99, from: 2, refused: ['too wide'] },
    });
    state().change('cursor.width', 2);
    assert.deepStrictEqual(view().drafts, {});

    state().change('cursor.width', 99);
    state().receive({
      type: 'refused',
      path: 'cursor.width',
      problems: ['too wide'],
    });
    state().reset('cursor.width');
    assert.deepStrictEqual(view().drafts, {});
  });

  test('sends nothing for the value a setting has already, but for one the file has wrong', () => {
    const { posted, state } = opened([width(2), bookmarks([])]);
    state().change('cursor.width', 2);
    assert.deepStrictEqual(posted, []);
    state().receive(listed(width(2, ['not a number']), bookmarks([])));
    state().change('cursor.width', 2);
    assert.deepStrictEqual(posted, [
      { type: 'change', path: 'cursor.width', value: 2 },
    ]);
  });

  test('holds a row added to a list unsent until it is filled in, sending the list without it', () => {
    const { posted, state, view } = opened([bookmarks(['/a'])]);
    const path = 'tools.commander.bookmarks';
    state().draft(path, ['/a', null]);
    assert.deepStrictEqual(view().drafts[path]?.value, ['/a', null]);
    state().change(path, ['/a', null]);
    assert.deepStrictEqual(posted, []);
    assert.deepStrictEqual(view().drafts, {});
    state().draft(path, ['/a', null, null]);
    state().change(path, ['/a', '/b', null]);
    assert.deepStrictEqual(posted, [
      { type: 'change', path, value: ['/a', '/b'] },
    ]);
  });

  test('tells the main process of each key typed, so it reloads no page meanwhile', () => {
    const { posted, state, view } = opened();
    state().type('cursor.width', '1');
    state().type('cursor.width', '12');
    assert.deepStrictEqual(view().typed, {
      field: 'cursor.width',
      text: '12',
      from: 2,
    });
    state().type('cursor.width', undefined);
    assert.strictEqual(view().typed, undefined);
    assert.deepStrictEqual(posted, [{ type: 'typing' }, { type: 'typing' }]);
  });

  test('keeps the settings that did not change as they were, so only the rows of the others are drawn again', () => {
    const { state } = opened();
    const before = state().listed?.settings;
    state().receive(listed(width(3), bookmarks([])));
    const after = state().listed?.settings;
    assert.notStrictEqual(after?.[0], before?.[0]);
    assert.strictEqual(after?.[1], before?.[1]);
  });

  test('gives back what was searched, typed, expanded and refused once the page loads again', () => {
    const kept = new Map<string, string>();
    const views: ToolViews = {
      of: (tab) => kept.get(tab),
      keep: (tab, view) => kept.set(tab, view),
      onRelease: () => () => undefined,
    };
    const first = opened(undefined, views);
    first.state().updateView({
      query: 'width',
      changedOnly: true,
      scroll: 120,
      focus: { name: 'cursor.width', selection: [1, 2, 'none'] },
    });
    first.state().expand('tools.commander.fileColors[0]', true);
    first.state().draft('tools.commander.bookmarks', ['/a', null]);
    first.state().change('cursor.width', 99);
    first.state().receive({
      type: 'refused',
      path: 'cursor.width',
      problems: ['too wide', [{ name: 'cursor.width' }, ' is too wide']],
    });
    first.state().type('cursor.width', '1.');
    const before = first.view();
    first.state().keepTabs();
    const second = opened(undefined, views);
    assert.deepStrictEqual(second.view(), before);
  });

  test('goes to a setting another tool asks for, whatever was searched before', () => {
    const { state, view } = opened();
    state().updateView({ query: 'zzz', changedOnly: true, scroll: 40 });
    state().receive({ type: 'reveal', path: 'cursor.width' });
    assert.deepStrictEqual(state().wanted, { field: 'cursor.width' });
    assert.deepStrictEqual(
      [view().query, view().changedOnly, view().scroll],
      ['', false, undefined],
    );
  });

  test('lets go of a row being added once the list it was added to changes elsewhere, as sending it would take back what was added there, after a restart too', () => {
    const kept = new Map<string, string>();
    const views: ToolViews = {
      of: (tab) => kept.get(tab),
      keep: (tab, view) => kept.set(tab, view),
      onRelease: () => () => undefined,
    };
    const path = 'tools.commander.bookmarks';
    const first = opened([bookmarks(['/a'])], views);
    first.state().draft(path, ['/a', null]);
    first.state().receive(listed(bookmarks(['/a'])));
    assert.deepStrictEqual(first.view().drafts[path]?.value, ['/a', null]);
    first.state().keepTabs();
    first.state().receive(listed(bookmarks(['/a', '/b'])));
    assert.deepStrictEqual(first.view().drafts, {});
    assert.deepStrictEqual(
      opened([bookmarks(['/a', '/b'])], views).view().drafts,
      {},
    );
    assert.deepStrictEqual(
      opened([bookmarks(['/a'])], views).view().drafts[path]?.value,
      ['/a', null],
    );
  });

  test('lets go of what is typed into an item of a list once the list changes elsewhere, as it would be saved over whatever stands there now, but not of what is typed into another setting', () => {
    const { state, view } = opened([width(2), bookmarks(['/a'])]);
    const path = 'tools.commander.bookmarks';
    state().draft(path, ['/a', null]);
    state().type(`${path}[1]`, '/ty');
    state().receive(listed(width(3), bookmarks(['/a'])));
    assert.strictEqual(view().typed?.text, '/ty');
    state().receive(listed(width(3), bookmarks(['/a', '/b'])));
    assert.strictEqual(view().typed, undefined);

    state().type('cursor.width', '1');
    state().receive(listed(width(3), bookmarks([])));
    assert.strictEqual(view().typed?.text, '1');
  });

  test('keeps what is typed into an item of a list while the change just sent to that list is saved, though it is saved with more filled in than was sent', () => {
    const { state, view } = opened([bookmarks(['/a', '/b'])]);
    const path = 'tools.commander.bookmarks';
    state().change(path, ['/c', '/b']);
    state().type(`${path}[1]`, '/d');
    state().receive(listed(bookmarks(['/c', '/b', '/filled in'])));
    assert.strictEqual(view().typed?.text, '/d');
    state().receive(listed(bookmarks(['/c', '/b', '/filled in'])));
    assert.strictEqual(view().typed?.text, '/d');
    state().receive(listed(bookmarks([])));
    assert.strictEqual(view().typed, undefined);
  });

  test('sends a list whose items leave fields out, without those fields', () => {
    const { posted, state, view } = opened([
      presets([{ name: 'tall', width: undefined, height: 4 }]),
    ]);
    state().change('tools.commander.imagePresets', [
      { name: 'taller', width: undefined, height: 4 },
    ]);
    assert.deepStrictEqual(posted, [
      {
        type: 'change',
        path: 'tools.commander.imagePresets',
        value: [{ name: 'taller', height: 4 }],
      },
    ]);
    state().draft('tools.commander.imagePresets', [
      { name: 'tall', width: undefined, height: 4 },
      { name: '' },
    ]);
    assert.deepStrictEqual(
      view().drafts['tools.commander.imagePresets']?.value,
      [{ name: 'tall', height: 4 }, { name: '' }],
    );
  });

  test('tells the main process of what is typed into the search too', () => {
    const { posted, state } = opened();
    state().updateView({ query: 'wid' });
    state().updateView({ scroll: 4 });
    assert.deepStrictEqual(posted, [{ type: 'typing' }]);
  });

  test('keeps refused values, newly added list items, and list typing across unrelated and concurrent listed updates', () => {
    const { state, view } = opened([width(2), bookmarks(['/a', '/b'])]);
    const path = 'tools.commander.bookmarks';

    state().change('cursor.width', 99);
    state().receive(listed(width(2), bookmarks(['/a', '/b', '/c'])));
    assert.strictEqual(view().drafts['cursor.width']?.value, 99);
    state().receive({
      type: 'refused',
      path: 'cursor.width',
      problems: ['too wide'],
    });
    assert.deepStrictEqual(view().drafts['cursor.width'], {
      value: 99,
      from: 2,
      refused: ['too wide'],
    });
    state().reset('cursor.width');

    state().change(path, ['/x', '/b']);
    state().draft(path, ['/x', '/b', null]);
    state().receive(listed(width(2), bookmarks(['/x', '/b'])));
    assert.deepStrictEqual(view().drafts[path], {
      value: ['/x', '/b', null],
      from: ['/x', '/b'],
    });

    state().change(path, ['/y', '/b']);
    state().type(`${path}[1]`, '/editing');
    state().receive(listed(width(3), bookmarks(['/x', '/b'])));
    assert.strictEqual(view().typed?.text, '/editing');
    state().receive(listed(width(3), bookmarks(['/y', '/b'])));
    assert.strictEqual(view().typed?.text, '/editing');

    state().change('cursor.width', 4);
    state().change('cursor.width', 99);
    state().receive(listed(width(4), bookmarks(['/y', '/b'])));
    state().receive(listed(width(4), bookmarks(['/y', '/b', '/unrelated'])));
    assert.strictEqual(view().drafts['cursor.width']?.value, 99);
    state().receive({
      type: 'refused',
      path: 'cursor.width',
      problems: ['still too wide'],
    });
    assert.deepStrictEqual(view().drafts['cursor.width'], {
      value: 99,
      from: 4,
      refused: ['still too wide'],
    });
    state().reset('cursor.width');
    state().receive({
      ...listed(width(2), bookmarks(['/y', '/b', '/unrelated'])),
      applied: 'cursor.width',
    });
    state().receive(listed(width(4), bookmarks(['/y', '/b', '/unrelated'])));

    state().change(path, ['/p', '/q']);
    state().change(path, ['/p']);
    state().change(path, ['/p', '/q']);
    state().type(`${path}[0]`, '/still-typing');
    state().receive(listed(width(4), bookmarks(['/p', '/q'])));
    state().receive(listed(width(4), bookmarks(['/p'])));
    assert.strictEqual(view().typed?.text, '/still-typing');
    state().receive(listed(width(4), bookmarks(['/p', '/q'])));
    assert.strictEqual(view().typed?.text, '/still-typing');
    assert.deepStrictEqual(view().drafts, {});

    state().change('cursor.width', 6);
    state().change('cursor.width', 4);
    state().change('cursor.width', 99);
    state().receive(listed(width(4), bookmarks(['/z'])));
    state().receive(listed(width(6), bookmarks(['/z'])));
    state().receive(listed(width(4), bookmarks(['/z'])));
    state().receive({
      type: 'refused',
      path: 'cursor.width',
      problems: ['too wide again'],
    });
    assert.deepStrictEqual(view().drafts['cursor.width'], {
      value: 99,
      from: 4,
      refused: ['too wide again'],
    });

    state().change('cursor.width', 99);
    state().reset('cursor.width');
    state().change('cursor.width', 5);
    state().receive({
      type: 'refused',
      path: 'cursor.width',
      problems: ['stale refusal'],
    });
    assert.deepStrictEqual(view().drafts['cursor.width'], {
      value: 5,
      from: 4,
    });
  });

  test('settles normalized changes when listed carries applied so subsequent refusals still display, and treats reordered object keys as unchanged', () => {
    const { state, view } = opened([
      presetSetting([{ template: '[name]', name: 'Photos' }]),
    ]);
    const path = 'tools.commander.renamePresets';

    state().change(path, [{ name: '  Photos  ', template: '[name]' }]);
    assert.strictEqual(state().sent.get(path)?.length, 1);
    state().receive({
      ...listed(presetSetting([{ name: 'Photos', template: '[name]' }])),
      applied: path,
    });
    assert.strictEqual(state().sent.has(path), false);
    assert.strictEqual(view().drafts[path], undefined);

    state().change(path, [{ name: '', template: '[name]' }]);
    state().receive({
      type: 'refused',
      path,
      problems: ['invalid preset'],
    });
    assert.deepStrictEqual(view().drafts[path]?.refused, ['invalid preset']);

    const bookmarksPath = 'tools.commander.bookmarks';
    const withBlank = opened([bookmarks(['/a'])]);
    withBlank.state().change(bookmarksPath, ['/a', '/b', null]);
    withBlank.state().receive({
      ...listed(bookmarks(['/a', '/b'])),
      applied: bookmarksPath,
    });
    assert.deepStrictEqual(withBlank.view().drafts[bookmarksPath], {
      value: ['/a', '/b', null],
      from: ['/a', '/b'],
    });
  });

  test('clears in-flight sent queue on hide and closed so later refusals are not swallowed', () => {
    const { state, view } = opened();
    state().change('cursor.width', 99);
    assert.strictEqual(state().sent.get('cursor.width')?.length, 1);

    state().receive({ type: 'hide' });
    assert.strictEqual(state().sent.size, 0);

    state().receive({ type: 'show', tab: '1' });
    state().receive(listed(width(2), bookmarks([])));
    state().change('cursor.width', 99);
    state().receive({
      type: 'refused',
      path: 'cursor.width',
      problems: ['too wide'],
    });
    assert.deepStrictEqual(view().drafts['cursor.width']?.refused, [
      'too wide',
    ]);

    state().change('cursor.width', 88);
    state().receive({ type: 'closed', tab: '1' });
    assert.strictEqual(state().sent.size, 0);
  });

  test('tracks in-flight resets so subsequent refused changes and typing are not dropped when reset lands', () => {
    const { state, view } = opened([width(4), bookmarks([])]);
    state().reset('cursor.width');
    state().change('cursor.width', 99);
    state().receive({
      ...listed(width(2), bookmarks([])),
      applied: 'cursor.width',
    });
    assert.deepStrictEqual(view().drafts['cursor.width'], {
      value: 99,
      from: 2,
    });
    state().receive({
      type: 'refused',
      path: 'cursor.width',
      problems: ['too wide'],
    });
    assert.deepStrictEqual(view().drafts['cursor.width'], {
      value: 99,
      from: 2,
      refused: ['too wide'],
    });

    const typing = opened([width(4), bookmarks([])]);
    typing.state().reset('cursor.width');
    typing.state().type('cursor.width', '7');
    typing.state().receive({
      ...listed(width(2), bookmarks([])),
      applied: 'cursor.width',
    });
    assert.deepStrictEqual(typing.view().typed, {
      field: 'cursor.width',
      text: '7',
      from: 2,
    });
  });

  test('drops a local draft when draft() reverts back to the saved setting value, even when the setting has schema problems, while change() still posts', () => {
    const { state, view } = opened([bookmarks(['/a'])]);
    const path = 'tools.commander.bookmarks';
    state().draft(path, ['/a', null]);
    assert.deepStrictEqual(view().drafts[path]?.value, ['/a', null]);
    state().draft(path, ['/a']);
    assert.strictEqual(view().drafts[path], undefined);

    const broken = opened([
      { ...bookmarks(['/a']), problems: ['invalid item'] },
    ]);
    broken.state().draft(path, ['/a', null]);
    assert.deepStrictEqual(broken.view().drafts[path]?.value, ['/a', null]);
    broken.state().draft(path, ['/a']);
    assert.strictEqual(broken.view().drafts[path], undefined);

    broken.state().change(path, ['/a']);
    assert.deepStrictEqual(broken.posted, [
      { type: 'change', path, value: ['/a'] },
    ]);
  });
});
