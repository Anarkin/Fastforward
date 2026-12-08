import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { plainSearch } from '../../../../../lib/shared/searchOptions';
import { strings } from '../../../../../lib/shared/strings';
import { rowsOf } from '../../../../../tools/commander/page/listing';
import { MarkPopup } from '../../../../../tools/commander/page/markPopup';
import {
  CommanderStore,
  createCommanderStore,
} from '../../../../../tools/commander/page/store';
import { emptyView } from '../../../../../tools/commander/page/view';
import type { PaneView } from '../../../../../tools/commander/page/paneView';
import { clicked, mounted, typed } from '../../../../helpers/mounted';

const file = (name: string) => ({
  name,
  folder: false,
  link: false,
  hidden: false,
  size: 1,
  modified: 0,
});

const paneWith = (names: readonly string[]): PaneView => {
  const entries = names.map(file);
  const sort = {
    column: 'name' as const,
    descending: false,
    groupByColor: false,
  };
  return {
    folder: '/code',
    hidden: [],
    entries,
    parent: true,
    back: false,
    forward: false,
    elevated: false,
    sort,
    rows: rowsOf(entries, true, true, sort),
    selected: names[0],
    marked: new Set(),
    repositories: new Set(),
    counting: 0,
  };
};

suite('Commander mark popup', () => {
  test('uses the search bar with case, whole-word and regex toggles, counts matches live, and marks matching rows', async () => {
    const store = createCommanderStore(() => undefined, {
      view: {
        ...emptyView,
        tab: '1',
        platform: 'linux',
        panes: {
          left: paneWith(['README.md', 'notes.md', 'readme.txt']),
          right: paneWith([]),
        },
      },
    });
    store.getState().askMarkPattern('left', true, '.md');
    await mounted(
      <CommanderStore value={store}>
        <MarkPopup />
      </CommanderStore>,
      (main) => {
        const input = main.querySelector<HTMLInputElement>('.search-box-input');
        assert.ok(input);
        assert.strictEqual(input.value, '.md');
        assert.strictEqual(
          main.querySelector('.prompt-note')?.textContent,
          strings.commander.patternMatches(2),
        );

        typed(input, 'readme');
        assert.strictEqual(
          main.querySelector('.prompt-note')?.textContent,
          strings.commander.patternMatches(2),
        );

        const caseToggle =
          main.querySelector<HTMLButtonElement>('.search-toggle');
        assert.ok(caseToggle);
        caseToggle.focus();
        clicked(caseToggle);
        assert.strictEqual(document.activeElement, caseToggle);
        assert.strictEqual(
          main.querySelector('.prompt-note')?.textContent,
          strings.commander.patternMatches(1),
        );

        const submit = [...main.querySelectorAll('button')].find(
          (each) => each.textContent === strings.commander.markConfirm,
        );
        clicked(submit ?? null);
      },
    );

    assert.deepStrictEqual(
      [...(store.getState().view.panes.left?.marked ?? [])],
      ['readme.txt'],
    );
    assert.deepStrictEqual(store.getState().lastPattern, {
      query: 'readme',
      options: { ...plainSearch, caseSensitive: true },
    });
  });
});
