import { Fragment, useRef } from 'react';
import { useWholeRows } from '../../../lib/page/wholeRows';
import { strings } from '../../../lib/shared/strings';
import { useShell } from '../../../shell/page/store';
import { ChangedMark } from './changedMark';
import type { Section } from './sections';
import { useSettings } from './store';

const navRows = '.settings-section, .settings-nav-heading';

export function SectionNav({
  sections,
  onOpen,
}: {
  sections: readonly Section[];
  onOpen: (section: string) => void;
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
      {sections.map(({ id, part, changed, rows }, at) => (
        <Fragment key={id}>
          {part !== sections[at - 1]?.part && (
            <div className="settings-nav-heading">
              {strings.settingsTool.parts[part]}
            </div>
          )}
          <button
            type="button"
            className={[
              'settings-section',
              ...(id === current ? ['open'] : []),
              ...(rows.length === 0 ? ['empty'] : []),
            ].join(' ')}
            tabIndex={-1}
            aria-current={id === current ? 'true' : undefined}
            disabled={rows.length === 0}
            onClick={() => onOpen(id)}
          >
            <span className="settings-section-name">
              {id.slice(id.lastIndexOf('.') + 1)}
            </span>
            <ChangedMark changed={changed} />
          </button>
        </Fragment>
      ))}
    </nav>
  );
}
