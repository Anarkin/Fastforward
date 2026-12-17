import * as assert from 'node:assert';
import { JSDOM } from 'jsdom';
import { renderToStaticMarkup } from 'react-dom/server';
import { suite, test } from 'vitest';
import { createShellStore, ShellStore } from '../../../../../shell/page/store';
import {
  createSettingsStore,
  SettingsStore,
} from '../../../../../tools/settings/page/store';
import { SettingsStatus } from '../../../../../tools/settings/page/status';
import { SettingsTool } from '../../../../../tools/settings/page/tool';
import { strings } from '../../../../../lib/shared/strings';
import { defaultSettings } from '../../../../helpers/fixtures';

suite('The status line of the settings', () => {
  test('says how many settings are changed in a chip, as every other status line does, since its text stood against the edge of the bar without the space a chip leaves', () => {
    const store = createSettingsStore(() => undefined);
    store.getState().receive({ type: 'show', tab: '1' });
    store.getState().receive({
      type: 'listed',
      settings: [
        {
          path: 'cursor.width',
          shape: { kind: 'number', min: 1, max: 16 },
          value: 3,
          usual: 2,
        },
        { path: 'theme', shape: { kind: 'text' }, value: 'a', usual: 'a' },
      ],
      problems: [],
      changeable: true,
    });
    const markup = renderToStaticMarkup(
      <SettingsStore
        value={{ ...store, getInitialState: () => store.getState() }}
      >
        <SettingsStatus />
      </SettingsStore>,
    );
    const said = strings.settingsTool.changedCount(1, 2);
    assert.strictEqual(
      markup,
      `<span class="column-status"><span class="nav-button chip"><span class="chip-text">${said}</span></span></span>`,
    );
  });

  test('renders the settings status bar directly under settings-columns spanning the full width instead of nested in the right column', () => {
    const shell = createShellStore(() => undefined, {
      textView: defaultSettings().text,
      scrolling: { wheelRows: 10, smooth: true, smoothSnap: true },
    });
    const html = renderToStaticMarkup(
      <ShellStore.Provider value={shell}>
        <SettingsTool
          active
          post={() => undefined}
          listen={() => () => undefined}
        />
      </ShellStore.Provider>,
    );
    const doc = new JSDOM(html).window.document;
    const directBars = doc.querySelectorAll(
      '.settings-columns > header.column-title.settings-status-bar',
    );
    const nestedBars = doc.querySelectorAll(
      '.settings-columns > .column > .column-title',
    );
    assert.strictEqual(directBars.length, 1);
    assert.strictEqual(nestedBars.length, 0);
  });
});
