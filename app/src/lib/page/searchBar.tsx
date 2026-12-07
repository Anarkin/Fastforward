import { closeLabel } from './closeLabel';
import { labelled, labelTip, tip } from './tips';
import type { InputHTMLAttributes, KeyboardEvent, RefObject } from 'react';
import type { SearchOptions } from '../shared/searchOptions';
import { strings } from '../shared/strings';
import { matchCount, type MatchesFound } from '../shared/textMatches';
import { CloseIcon, NextIcon, PreviousIcon } from './icons';
import { focusNameAttribute } from './viewFocus';
import { Toolbar } from './toolbar';

const toggles = [
  {
    option: 'caseSensitive',
    title: strings.find.matchCase,
    glyph: strings.find.caseGlyph,
  },
  {
    option: 'wholeWord',
    title: strings.find.wholeWord,
    glyph: strings.find.wordGlyph,
  },
  {
    option: 'regex',
    title: strings.find.regexTitle,
    glyph: strings.find.regexGlyph,
  },
] as const;

type ComboboxProps = Pick<
  InputHTMLAttributes<HTMLInputElement>,
  | 'role'
  | 'autoFocus'
  | 'aria-expanded'
  | 'aria-autocomplete'
  | 'aria-controls'
  | 'aria-activedescendant'
>;

function SearchToggles({
  options,
  compact,
  noRegex,
  onOptions,
}: {
  options: SearchOptions;
  compact: boolean;
  noRegex: string | undefined;
  onOptions: (options: SearchOptions) => void;
}) {
  return (
    <div className="search-toggles">
      {toggles.map(({ option, title, glyph }) => {
        const off = option === 'regex' && noRegex !== undefined;
        const pressed = !off && options[option];
        return (
          <button
            key={option}
            className={`search-toggle${pressed ? ' active' : ''}`}
            {...labelTip(off ? noRegex : title)}
            aria-pressed={pressed}
            disabled={off}
            tabIndex={compact ? -1 : undefined}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() =>
              onOptions({ ...options, [option]: !options[option] })
            }
          >
            {glyph}
          </button>
        );
      })}
    </div>
  );
}

export function SearchBar({
  query,
  font,
  options,
  found,
  countTitle,
  placeholder = strings.find.placeholder,
  input,
  focusName = 'find',
  compact = false,
  noRegex,
  combobox,
  onQuery,
  onOptions,
  onStep,
  onClose,
  onKeyDown,
}: {
  query: string;
  font: 'monospace' | 'proportional';
  options: SearchOptions;
  found: MatchesFound;
  countTitle?: string | undefined;
  placeholder?: string;
  input?: RefObject<HTMLInputElement | null> | undefined;
  focusName?: string;
  compact?: boolean;
  noRegex?: string | undefined;
  combobox?: ComboboxProps;
  onQuery: (query: string) => void;
  onOptions: (options: SearchOptions) => void;
  onStep?: ((step: 1 | -1) => void) | undefined;
  onClose?: (() => void) | undefined;
  onKeyDown?: (event: KeyboardEvent<HTMLInputElement>) => void;
}) {
  const shown = noRegex === undefined ? options : { ...options, regex: false };
  const count = matchCount(query, shown, found);
  const toggled = (
    <SearchToggles
      options={options}
      compact={compact}
      noRegex={noRegex}
      onOptions={onOptions}
    />
  );
  return (
    <Toolbar
      className={`search-bar${font === 'monospace' ? ' monospace' : ''}${compact ? ' compact' : ''}`}
    >
      <div className={`search-box${query ? ' active' : ''}`}>
        <input
          ref={input}
          className="search-box-input"
          placeholder={placeholder}
          aria-label={placeholder}
          spellCheck={false}
          value={query}
          {...{ [focusNameAttribute]: focusName }}
          {...combobox}
          onChange={(event) => onQuery(event.target.value)}
          onKeyDown={onKeyDown}
        />
        {count && (
          <span className="search-count" {...tip(countTitle)}>
            {count}
          </span>
        )}
        {toggled}
      </div>
      {!compact && onStep !== undefined && (
        <Toolbar className="search-steps">
          <button
            className="nav-button"
            {...labelled(strings.find.previous)}
            disabled={found.matches === 0}
            onClick={() => onStep(-1)}
          >
            <PreviousIcon />
          </button>
          <button
            className="nav-button"
            {...labelled(strings.find.next)}
            disabled={found.matches === 0}
            onClick={() => onStep(1)}
          >
            <NextIcon />
          </button>
        </Toolbar>
      )}
      {!compact && onClose !== undefined && (
        <button className="nav-button" {...closeLabel} onClick={onClose}>
          <CloseIcon />
        </button>
      )}
    </Toolbar>
  );
}
