import './style.css';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Column } from '../../../lib/page/column';
import { ConfirmPopup } from '../../../lib/page/confirmPopup';
import { useRestore } from '../../../lib/page/restore';
import { SearchBar } from '../../../lib/page/searchBar';
import { keyPressed, modalOpen, useBinding } from '../../../lib/page/shortcuts';
import { StatusLine } from '../../../lib/page/statusLine';
import { labelTip } from '../../../lib/page/tips';
import { Toolbar } from '../../../lib/page/toolbar';
import { focusBack, useFocusKeeper } from '../../../lib/page/viewFocus';
import { searchFilter } from '../../../lib/shared/filter';
import { strings } from '../../../lib/shared/strings';
import { useShellActions } from '../../../shell/page/store';
import { noViews, type ToolViews } from '../../../shell/page/toolViews';
import type { SettingsToHost, SettingsToWebview } from '../shared/protocol';
import { settingsKeymap } from './keymap';
import { ListView } from './listView';
import { SectionNav } from './sectionNav';
import { isChanged, sectionsOf } from './sections';
import { shownView } from './state';
import {
  createSettingsStore,
  SettingsStore,
  useSettings,
  useSettingsActions,
} from './store';

const words = strings.settingsTool;

function SettingsBar({
  search,
}: {
  search: React.RefObject<HTMLInputElement | null>;
}) {
  const query = useSettings((state) => shownView(state).query);
  const options = useSettings((state) => shownView(state).options);
  const changedOnly = useSettings((state) => shownView(state).changedOnly);
  const resettable = useSettings(
    ({ listed }) =>
      listed?.changeable === true && listed.settings.some(isChanged),
  );
  const { updateView, confirm } = useSettingsActions();
  const { openSettings } = useShellActions();
  return (
    <Toolbar className="settings-bar">
      <SearchBar
        font="proportional"
        query={query}
        options={options}
        placeholder={words.search}
        input={search}
        focusName="search"
        onQuery={(next) => updateView({ query: next, scroll: undefined })}
        onOptions={(next) => updateView({ options: next, scroll: undefined })}
        onKeyDown={(event) => {
          if (query !== '' && keyPressed(settingsKeymap.clear, event)) {
            event.preventDefault();
            updateView({ query: '' });
          }
        }}
      />
      <Toolbar>
        <button
          type="button"
          className={`nav-button worded toggle${changedOnly ? ' active' : ''}`}
          aria-pressed={changedOnly}
          {...labelTip(words.changedOnlyTip)}
          onClick={() =>
            updateView({ changedOnly: !changedOnly, scroll: undefined })
          }
        >
          {words.changedOnly}
        </button>
        <button
          type="button"
          className="nav-button worded"
          {...labelTip(words.resetAllTip)}
          disabled={!resettable}
          onClick={() => confirm(true)}
        >
          {words.resetAll}
        </button>
        <button
          type="button"
          className="nav-button worded"
          {...labelTip(words.openJsonTip)}
          onClick={openSettings}
        >
          {words.openJson}
        </button>
      </Toolbar>
    </Toolbar>
  );
}

function ResetAllPopup() {
  const changed = useSettings(
    ({ listed }) => listed?.settings.filter(isChanged).length ?? 0,
  );
  const { confirm, resetAll } = useSettingsActions();
  return (
    <ConfirmPopup
      title={words.resetAllTitle}
      message={words.resetAllMessage(changed)}
      note={words.resetAllLists}
      confirm={words.resetAll}
      onConfirm={resetAll}
      onCancel={() => confirm(false)}
    />
  );
}

function SettingsPage() {
  const root = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const tab = useSettings((state) => state.tab);
  const listed = useSettings((state) => state.listed);
  const query = useSettings((state) => shownView(state).query);
  const options = useSettings((state) => shownView(state).options);
  const changedOnly = useSettings((state) => shownView(state).changedOnly);
  const drafts = useSettings((state) => shownView(state).drafts);
  const keptFocus = useSettings((state) => shownView(state).focus);
  const confirming = useSettings((state) => state.confirming);
  const { updateView, want } = useSettingsActions();
  const filter = useMemo(() => searchFilter(query, options), [query, options]);
  const sections = useMemo(
    () =>
      sectionsOf(listed?.settings ?? [], filter, changedOnly, (path) =>
        Object.hasOwn(drafts, path),
      ),
    [listed, filter, changedOnly, drafts],
  );
  const ready = tab !== undefined && listed !== undefined;

  const restoringFocus = useRestore(
    keptFocus,
    () => ready && root.current !== null,
    (focus) => root.current !== null && focusBack(root.current, focus),
    { key: tab, watch: root },
  );
  useFocusKeeper(root, (focus) => {
    if (ready && restoringFocus.current === undefined) {
      updateView({ focus });
    }
  });
  useEffect(() => {
    if (
      ready &&
      !modalOpen() &&
      root.current?.contains(document.activeElement) !== true &&
      restoringFocus.current === undefined
    ) {
      search.current?.focus({ preventScroll: true });
    }
  }, [ready, restoringFocus]);
  useBinding(
    settingsKeymap.find,
    () => {
      search.current?.focus();
      search.current?.select();
    },
    ready,
  );

  return (
    <div ref={root} className="repository settings-page">
      <SettingsBar search={search} />
      <div className="columns bars-below settings-columns">
        <section className="column">
          <SectionNav
            sections={sections}
            onOpen={(section) => want({ section })}
          />
        </section>
        <Column
          status={
            <StatusLine>
              {listed !== undefined &&
                words.changedCount(
                  listed.settings.filter(isChanged).length,
                  listed.settings.length,
                )}
            </StatusLine>
          }
        >
          <ListView sections={sections} filter={filter} />
        </Column>
      </div>
      {confirming && <ResetAllPopup />}
    </div>
  );
}

export function SettingsTool({
  active,
  post,
  listen,
  views = noViews,
}: {
  active: boolean;
  post: (message: SettingsToHost) => void;
  listen: (handler: (message: SettingsToWebview) => void) => () => void;
  views?: ToolViews;
}) {
  const [store] = useState(() => createSettingsStore(post, {}, views));
  useEffect(() => listen(store.getState().receive), [listen, store]);
  useEffect(() => views.onRelease(store.getState().releaseTab), [views, store]);
  useEffect(() => {
    const flush = () => store.getState().keepTabs();
    window.addEventListener('pagehide', flush);
    return () => window.removeEventListener('pagehide', flush);
  }, [store]);
  if (!active) {
    return null;
  }
  return (
    <SettingsStore value={store}>
      <SettingsPage />
    </SettingsStore>
  );
}
