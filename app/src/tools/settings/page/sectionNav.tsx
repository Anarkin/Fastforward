import { Fragment, useRef } from 'react';
import { tip } from '../../../lib/page/tips';
import { useWholeRows } from '../../../lib/page/wholeRows';
import { strings } from '../../../lib/shared/strings';
import { useShell } from '../../../shell/page/store';
import { ChangedMark } from './changedMark';
import type { Section } from './sections';
import { useSettings } from './store';

const navRows = '.settings-section, .settings-nav-gap';

export function SectionNav({
  sections,
  onOpen,
}: {
  sections: readonly Section[];
  onOpen: (section: Section) => void;
}) {
  const nav = useRef<HTMLElement>(null);
  const scrolling = useShell((state) => state.scrolling);
  const current = useSettings((state) => state.section);
  useWholeRows(nav, navRows, scrolling);
  return (
    <nav
      ref={nav}
      className="column-body settings-nav"
      aria-label={strings.settingsTool.sections}
      onMouseDown={(event) => event.preventDefault()}
    >
      {sections.map((section, at) => {
        const { id, part, changed, matched } = section;
        return (
          <Fragment key={id}>
            {at > 0 && part !== sections[at - 1]?.part && (
              <div className="settings-nav-gap" aria-hidden="true" />
            )}
            <button
              type="button"
              className={[
                'settings-section',
                ...(id === current ? ['open'] : []),
                ...(!matched ? ['empty'] : []),
              ].join(' ')}
              tabIndex={-1}
              aria-current={id === current ? 'true' : undefined}
              disabled={!matched}
              onClick={() => onOpen(section)}
            >
              <span
                className="settings-section-name"
                {...tip(id, { cut: true })}
              >
                {id}
              </span>
              <ChangedMark changed={changed} />
            </button>
          </Fragment>
        );
      })}
    </nav>
  );
}
