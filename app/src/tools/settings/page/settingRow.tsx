import { memo } from 'react';
import { HighlightWords } from '../../../lib/page/highlight';
import { Words } from '../../../lib/page/name';
import { labelTip } from '../../../lib/page/tips';
import type { Filter } from '../../../lib/shared/filter';
import { strings } from '../../../lib/shared/strings';
import type { Setting } from '../shared/protocol';
import { ChangedMark } from './changedMark';
import { ValueEditor } from './editors';
import { rowPathOf } from './paths';
import { isChanged, type Row } from './sections';
import { shownView } from './state';
import { useSettings, useSettingsActions } from './store';
import { Usual } from './usual';
import { isInlineList, itemsOf } from './values';

function Problems({ setting }: { setting: Setting }) {
  const { path, problems, warnings } = setting;
  const draft = useSettings((state) => shownView(state).drafts[path]);
  const sent = useSettings((state) => state.sent.has(path));
  const refused = draft?.refused;
  const pending = draft !== undefined && refused === undefined && !sent;
  return (
    <>
      {refused?.map((problem, index) => (
        <div key={index} className="prompt-problem" role="alert">
          <Words>{problem}</Words>
        </div>
      ))}
      {refused !== undefined && (
        <div className="setting-note">{strings.settingsTool.notSaved}</div>
      )}
      {pending && (
        <div className="setting-note">{strings.settingsTool.pending}</div>
      )}
      {refused === undefined &&
        problems?.map((problem, index) => (
          <div key={index} className="prompt-problem">
            <Words>{problem}</Words>
          </div>
        ))}
      {refused === undefined && problems !== undefined && (
        <div className="setting-note">{strings.settingsTool.defaultUsed}</div>
      )}
      {refused === undefined &&
        warnings?.map((warning, index) => (
          <div key={index} className="prompt-problem">
            <Words>{warning}</Words>
          </div>
        ))}
    </>
  );
}

function SettingEditor({ setting }: { setting: Setting }) {
  const { path, shape, value } = setting;
  const draft = useSettings((state) => shownView(state).drafts[path]);
  const { change, draft: keepDraft } = useSettingsActions();
  return (
    <ValueEditor
      shape={shape}
      value={draft === undefined ? value : draft.value}
      field={path}
      label={path}
      onChange={(next) => change(path, next)}
      onDraft={(next) => keepDraft(path, next)}
    />
  );
}

function ItemCount({ setting: { path, value } }: { setting: Setting }) {
  const draft = useSettings((state) => shownView(state).drafts[path]);
  return strings.settingsTool.items(
    itemsOf(draft === undefined ? value : draft.value).length,
  );
}

function ResetButton({ settings }: { settings: readonly Setting[] }) {
  const drafts = useSettings((state) => shownView(state).drafts);
  const changeable = useSettings((state) => state.listed?.changeable === true);
  const { reset } = useSettingsActions();
  const own = settings.filter(
    (setting) => isChanged(setting) || Object.hasOwn(drafts, setting.path),
  );
  const [first] = own;
  if (first === undefined) {
    return null;
  }
  const words = strings.settingsTool;
  const wrong = own.some(({ problems }) => problems !== undefined);
  const name =
    own.length < settings.length ? first.path : rowPathOf(first.path);
  return (
    <button
      type="button"
      className="nav-button worded"
      {...labelTip(wrong ? words.removeTip(name) : words.resetTip(name))}
      disabled={!changeable}
      onClick={() => own.forEach(({ path }) => reset(path))}
    >
      {wrong ? words.remove : words.reset}
    </button>
  );
}

const sameRow = (
  before: { readonly row: Row; readonly filter: Filter },
  after: { readonly row: Row; readonly filter: Filter },
): boolean =>
  before.filter === after.filter &&
  before.row.path === after.row.path &&
  before.row.settings.length === after.row.settings.length &&
  before.row.settings.every((each, at) => each === after.row.settings[at]);

export const SettingRow = memo(function SettingRow({
  row: { path, settings },
  filter,
}: {
  row: Row;
  filter: Filter;
}) {
  const [first] = settings;
  const changed = settings.some(isChanged);
  const wide = first.shape.kind === 'list' && !isInlineList(first.shape);
  const paired = settings.length > 1 ? 'setting-pair' : undefined;
  return (
    <div className="setting-row" data-setting={path}>
      <div className="setting-name">
        <span className="setting-name-text">
          <HighlightWords text={path} filter={filter} />
        </span>
        <ChangedMark changed={changed} />
      </div>
      <div className="setting-value">
        {wide ? (
          <ItemCount setting={first} />
        ) : (
          <div className={paired}>
            {settings.map((setting) => (
              <SettingEditor key={setting.path} setting={setting} />
            ))}
          </div>
        )}
        {settings.map((setting) => (
          <Problems key={setting.path} setting={setting} />
        ))}
      </div>
      <div className={paired}>
        {settings.map(({ path: own, shape, usual }) => (
          <Usual key={own} shape={shape} usual={usual} path={own} />
        ))}
      </div>
      <div className="setting-reset">
        <ResetButton settings={settings} />
      </div>
      {wide && (
        <div className="setting-wide">
          <SettingEditor setting={first} />
        </div>
      )}
    </div>
  );
}, sameRow);
