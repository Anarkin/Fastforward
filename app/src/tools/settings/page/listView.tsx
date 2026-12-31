import { useLayoutEffect, useRef } from 'react';
import { Words } from '../../../lib/page/name';
import { useRestore } from '../../../lib/page/restore';
import { focusNameAttribute } from '../../../lib/page/viewFocus';
import { useWholeRows } from '../../../lib/page/wholeRows';
import type { Filter } from '../../../lib/shared/filter';
import { strings } from '../../../lib/shared/strings';
import { useShell } from '../../../shell/page/store';
import type { Section } from './sections';
import { SettingRow } from './settingRow';
import { shownView, type Wanted } from './state';
import { useSettings, useSettingsActions, useSettingsStore } from './store';

const listRows = '.setting-row';

const sectionAttribute = 'data-section';

const coverOf = (pane: HTMLElement): number =>
  pane.querySelector('.settings-head')?.getBoundingClientRect().height ?? 0;

const topIn = (pane: HTMLElement, element: Element): number =>
  element.getBoundingClientRect().top -
  pane.getBoundingClientRect().top +
  pane.scrollTop -
  coverOf(pane);

const sectionsIn = (pane: HTMLElement): HTMLElement[] => [
  ...pane.querySelectorAll<HTMLElement>(`[${sectionAttribute}]`),
];

function sectionAt(pane: HTMLElement): string | undefined {
  const all = sectionsIn(pane);
  const atEnd =
    pane.scrollTop > 0 &&
    pane.scrollTop + pane.clientHeight >= pane.scrollHeight - 1;
  const shown = atEnd
    ? all.at(-1)
    : all.findLast((each) => topIn(pane, each) <= pane.scrollTop + 1);
  return (shown ?? all[0])?.getAttribute(sectionAttribute) ?? undefined;
}

function wantedPart(
  pane: HTMLElement,
  wanted: string,
): HTMLElement | undefined {
  const field = [
    ...pane.querySelectorAll<HTMLElement>(`[${focusNameAttribute}]`),
  ].find((each) => each.getAttribute(focusNameAttribute) === wanted);
  if (field !== undefined) {
    return field;
  }
  const row = [...pane.querySelectorAll<HTMLElement>('[data-setting]')].find(
    (each) => each.dataset.setting === wanted,
  );
  const editor =
    row?.querySelector<HTMLElement>('.setting-wide') ??
    row?.querySelector<HTMLElement>('.setting-value');
  return editor?.querySelector<HTMLElement>('input, button') ?? undefined;
}

function reachField(pane: HTMLElement, field: string): boolean {
  const part = wantedPart(pane, field);
  if (part === undefined) {
    return false;
  }
  part.focus({ preventScroll: true });
  const container =
    part.closest('.setting-record') ?? part.closest('.setting-row') ?? part;
  const containerTop = topIn(pane, container);
  const partTop = topIn(pane, part);
  const bottom =
    part.getBoundingClientRect().bottom -
    pane.getBoundingClientRect().top +
    pane.scrollTop;
  const fitsContainer = bottom - containerTop <= pane.clientHeight;
  if (partTop < pane.scrollTop) {
    pane.scrollTop = fitsContainer ? containerTop : partTop;
  } else if (bottom > pane.scrollTop + pane.clientHeight) {
    pane.scrollTop = fitsContainer
      ? containerTop
      : Math.max(containerTop, bottom - pane.clientHeight);
  }
  return true;
}

function reachSection(pane: HTMLElement, section: string): boolean {
  const element = sectionsIn(pane).find(
    (each) => each.getAttribute(sectionAttribute) === section,
  );
  if (element === undefined) {
    return false;
  }
  pane.scrollTop = topIn(pane, element);
  return true;
}

const reach = (pane: HTMLElement, wanted: Wanted): boolean =>
  'field' in wanted
    ? reachField(pane, wanted.field)
    : reachSection(pane, wanted.section);

function FileProblems() {
  const problems = useSettings((state) => state.listed?.problems);
  const broken = useSettings((state) => state.listed?.changeable === false);
  if (problems === undefined || problems.length === 0) {
    return null;
  }
  return (
    <div className="settings-problems" role="alert">
      {problems.map((problem, index) => (
        <div key={index} className="prompt-problem">
          <Words>{problem}</Words>
        </div>
      ))}
      {broken && <div>{strings.settingsTool.broken}</div>}
    </div>
  );
}

export function ListView({
  sections,
  filter,
}: {
  sections: readonly Section[];
  filter: Filter;
}) {
  const pane = useRef<HTMLDivElement>(null);
  const store = useSettingsStore();
  const tab = useSettings((state) => state.tab);
  const reveal = useSettings((state) => state.reveal);
  const changedOnly = useSettings((state) => shownView(state).changedOnly);
  const searching = useSettings((state) => shownView(state).query !== '');
  const listed = useSettings((state) => state.listed !== undefined);
  const scrolling = useShell((state) => state.scrolling);
  const { updateView, atSection, want } = useSettingsActions();
  const { setting, value, usual, noMatches, noneChanged } =
    strings.settingsTool;
  const shown = sections.filter(({ rows }) => rows.length > 0);
  useWholeRows(pane, listRows, scrolling);
  const restoring = useRestore(
    shownView(store.getState()).scroll,
    () => pane.current !== null && shown.length > 0,
    (wanted) => {
      const element = pane.current;
      if (element === null) {
        return false;
      }
      element.scrollTop = wanted;
      atSection(sectionAt(element));
      return element.scrollTop >= wanted - 1;
    },
    {
      key: tab === undefined ? undefined : `${tab}:${reveal}`,
      watch: pane,
      beforePaint: true,
    },
  );
  const wanted = useSettings((state) => state.wanted);
  useLayoutEffect(() => {
    if (pane.current !== null) {
      atSection(
        !listed || sections.every(({ rows }) => rows.length === 0)
          ? undefined
          : sectionAt(pane.current),
      );
    }
  }, [listed, sections, atSection]);
  useLayoutEffect(() => {
    if (wanted !== undefined && pane.current !== null && listed) {
      reach(pane.current, wanted);
      atSection(sectionAt(pane.current));
      want(undefined);
    }
  }, [wanted, listed, atSection, want]);
  return (
    <div
      ref={pane}
      className={`settings-list${changedOnly ? ' changed-only' : ''}`}
      onScroll={(event) => {
        atSection(sectionAt(event.currentTarget));
        if (restoring.current === undefined) {
          const { scrollTop } = event.currentTarget;
          updateView({ scroll: scrollTop > 0 ? scrollTop : undefined });
        }
      }}
    >
      <div className="settings-head">
        <span>{setting}</span>
        <span>{value}</span>
        <span>{usual}</span>
      </div>
      <FileProblems />
      {shown.length === 0 && listed && (
        <div className="settings-none">
          {changedOnly && !searching ? noneChanged : noMatches}
        </div>
      )}
      {shown.map((section) => (
        <section key={section.id} {...{ [sectionAttribute]: section.id }}>
          {section.rows.map((row) => (
            <SettingRow key={row.path} row={row} filter={filter} />
          ))}
        </section>
      ))}
    </div>
  );
}
