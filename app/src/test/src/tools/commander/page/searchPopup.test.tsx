import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { noSearch, plainSearch } from '../../../../../lib/shared/searchOptions';
import { strings } from '../../../../../lib/shared/strings';
import { SearchPopup } from '../../../../../tools/commander/page/searchPopup';
import {
  CommanderStore,
  createCommanderStore,
} from '../../../../../tools/commander/page/store';
import { emptyView } from '../../../../../tools/commander/page/view';
import type { PaneView } from '../../../../../tools/commander/page/paneView';
import type { CommanderToHost } from '../../../../../tools/commander/shared/protocol';
import { clicked, mounted, typed } from '../../../../helpers/mounted';

const pane = (folder: string, archive?: string): PaneView => ({
  folder,
  hidden: [],
  ...(archive !== undefined && { archive }),
  entries: [],
  parent: true,
  back: false,
  forward: false,
  elevated: false,
  sort: { column: 'name', descending: false, groupByColor: false },
  rows: [],
  selected: undefined,
  marked: new Set(),
  repositories: new Set(),
  counting: 0,
});

function fieldByLabel(main: HTMLElement, label: string): HTMLInputElement {
  const found = [...main.querySelectorAll('label')].find(
    (each) => each.textContent === label,
  );
  const input = document.getElementById(found?.htmlFor ?? '');
  assert.ok(input instanceof HTMLInputElement, label);
  return input;
}

function buttonNamed(main: HTMLElement, label: string): HTMLButtonElement {
  const found = [...main.querySelectorAll<HTMLButtonElement>('button')].find(
    (each) => each.textContent === label,
  );
  assert.ok(found, label);
  return found;
}

suite('Commander search popup', () => {
  test('starts with content search unchecked and disabled, enables and focuses it when checked while locking Look for to files, and submits and remembers options', async () => {
    const posted: CommanderToHost[] = [];
    const store = createCommanderStore((message) => posted.push(message), {
      view: {
        ...emptyView,
        tab: '1',
        platform: 'linux',
        panes: { left: pane('/code'), right: pane('/other') },
      },
    });
    store.getState().askSearch('left');
    await mounted(
      <CommanderStore value={store}>
        <SearchPopup />
      </CommanderStore>,
      (main) => {
        const folder = fieldByLabel(main, strings.commander.searchIn);
        const names = fieldByLabel(main, strings.commander.searchName);
        const contentsToggle = fieldByLabel(
          main,
          strings.commander.searchContents,
        );
        const inputs = [
          ...main.querySelectorAll<HTMLInputElement>('.search-box-input'),
        ];
        const contents = inputs[1];
        assert.ok(contents);
        const submit = buttonNamed(main, strings.commander.searchConfirm);

        assert.strictEqual(folder.value, '/code');
        assert.strictEqual(document.activeElement, names);
        assert.strictEqual(contentsToggle.checked, false);
        assert.strictEqual(contents.disabled, true);
        const onlineToggle = [...main.querySelectorAll('label')]
          .find((each) => each.textContent === strings.commander.searchOnline)
          ?.querySelector<HTMLInputElement>('input');
        assert.ok(onlineToggle);
        assert.strictEqual(onlineToggle.checked, false);
        assert.strictEqual(onlineToggle.disabled, true);
        assert.strictEqual(submit.disabled, true);

        clicked(buttonNamed(main, strings.commander.searchKinds.folders));
        assert.strictEqual(
          buttonNamed(main, strings.commander.searchKinds.folders).getAttribute(
            'aria-checked',
          ),
          'true',
        );

        clicked(contentsToggle);
        assert.strictEqual(contentsToggle.checked, true);
        assert.strictEqual(contents.disabled, false);
        assert.strictEqual(onlineToggle.disabled, false);
        assert.strictEqual(onlineToggle.checked, false);
        assert.strictEqual(document.activeElement, contents);
        assert.strictEqual(
          buttonNamed(main, strings.commander.searchKinds.files).getAttribute(
            'aria-checked',
          ),
          'true',
        );
        assert.strictEqual(
          buttonNamed(main, strings.commander.searchKinds.folders).disabled,
          true,
        );
        assert.strictEqual(submit.disabled, true);

        typed(names, '.ts');
        typed(contents, 'needle');
        const caseToggle = main
          .querySelectorAll('.search-box')[1]
          ?.querySelector('.search-toggle');
        clicked(caseToggle ?? null);
        clicked(onlineToggle);
        assert.strictEqual(submit.disabled, false);

        clicked(submit);
      },
    );

    assert.deepStrictEqual(posted, [
      {
        type: 'search',
        tab: '1',
        side: 'left',
        folder: '/code',
        search: {
          names: { query: '.ts', options: plainSearch },
          contents: {
            query: 'needle',
            options: { ...plainSearch, caseSensitive: true },
          },
          kind: 'files',
          subfolders: true,
          includeHidden: true,
          includeOnline: true,
        },
      },
    ]);
    assert.strictEqual(store.getState().searching, undefined);

    store.getState().askSearch('right');
    assert.deepStrictEqual(store.getState().searching?.form, {
      folder: '/other',
      names: { query: '.ts', options: plainSearch },
      findContents: true,
      contents: {
        query: 'needle',
        options: { ...plainSearch, caseSensitive: true },
      },
      kind: 'folders',
      subfolders: true,
      includeHidden: true,
      includeOnline: true,
    });
  });

  test('disables content search inside an archive and tells why', async () => {
    const store = createCommanderStore(() => undefined, {
      view: {
        ...emptyView,
        tab: '1',
        platform: 'linux',
        panes: {
          left: pane('/code/bundle.zip', '/code/bundle.zip'),
          right: pane('/other'),
        },
      },
      lastSearch: {
        names: noSearch,
        findContents: true,
        contents: { query: 'needle', options: plainSearch },
        kind: 'all',
        subfolders: true,
        includeHidden: false,
        includeOnline: false,
      },
    });
    store.getState().askSearch('left');
    await mounted(
      <CommanderStore value={store}>
        <SearchPopup />
      </CommanderStore>,
      (main) => {
        const contentsToggle = fieldByLabel(
          main,
          strings.commander.searchContents,
        );
        assert.strictEqual(contentsToggle.disabled, true);
        assert.strictEqual(contentsToggle.checked, false);
        assert.strictEqual(
          main.textContent?.includes(strings.commander.searchContentsInArchive),
          true,
        );
      },
    );
  });

  test('keeps focus in Search in when editing it on a freshly opened dialog instead of stealing focus back to Name', async () => {
    const store = createCommanderStore(() => undefined, {
      view: {
        ...emptyView,
        tab: '1',
        platform: 'linux',
        panes: { left: pane('/code'), right: pane('/other') },
      },
    });
    store.getState().askSearch('left');
    await mounted(
      <CommanderStore value={store}>
        <SearchPopup />
      </CommanderStore>,
      (main) => {
        const folder = fieldByLabel(main, strings.commander.searchIn);
        folder.focus();
        assert.strictEqual(document.activeElement, folder);
        typed(folder, '/code/sub');
        assert.strictEqual(document.activeElement, folder);
      },
    );
  });
});
