import { closeLabel } from './closeLabel';
import { labelled, labelTip, tip } from './tips';
import type { InputHTMLAttributes, KeyboardEvent, RefObject } from 'react';
import type { SearchOptions } from '../shared/searchOptions';
import { strings } from '../shared/strings';
import {
  matchCount,
  validSearch,
  type MatchesFound,
} from '../shared/textMatches';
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
  disabled,
  noRegex,
  onOptions,
}: {
  options: SearchOptions;
  compact: boolean;
  disabled: boolean;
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
            type="button"
            className={`search-toggle${pressed ? ' active' : ''}`}
            {...labelTip(off ? noRegex : title)}
            aria-pressed={pressed}
            disabled={disabled || off}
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
  id,
  query,
  font,
  options,
  found,
  countTitle,
  placeholder = strings.find.placeholder,
  input,
  focusName = 'find',
  compact = false,
  disabled = false,
  noRegex,
  combobox,
  onQuery,
  onOptions,
  onStep,
  onClose,
  onKeyDown,
}: {
  id?: string | undefined;
  query: string;
  font: 'monospace' | 'proportional';
  options: SearchOptions;
  found?: MatchesFound | undefined;
  countTitle?: string | undefined;
  placeholder?: string;
  input?: RefObject<HTMLInputElement | null> | undefined;
  focusName?: string;
  compact?: boolean;
  disabled?: boolean;
  noRegex?: string | undefined;
  combobox?: ComboboxProps;
  onQuery: (query: string) => void;
  onOptions: (options: SearchOptions) => void;
  onStep?: ((step: 1 | -1) => void) | undefined;
  onClose?: (() => void) | undefined;
  onKeyDown?: (event: KeyboardEvent<HTMLInputElement>) => void;
}) {
  const shown = noRegex === undefined ? options : { ...options, regex: false };
  const count =
    found !== undefined
      ? matchCount(query, shown, found)
      : !disabled && query !== '' && !validSearch(query, shown)
        ? strings.find.badPattern
        : '';
  const toggled = (
    <SearchToggles
      options={options}
      compact={compact}
      disabled={disabled}
      noRegex={noRegex}
      onOptions={onOptions}
    />
  );
  return (
    <Toolbar
      className={`search-bar${font === 'monospace' ? ' monospace' : ''}${compact ? ' compact' : ''}`}
    >
      <div
        className={`search-box${query ? ' active' : ''}${disabled ? ' disabled' : ''}`}
      >
        <input
          id={id}
          ref={input}
          className="search-box-input"
          placeholder={placeholder}
          aria-label={placeholder}
          spellCheck={false}
          disabled={disabled}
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
            type="button"
            className="nav-button"
            {...labelled(strings.find.previous)}
            disabled={disabled || (found?.matches ?? 0) === 0}
            onClick={() => onStep(-1)}
          >
            <PreviousIcon />
          </button>
          <button
            type="button"
            className="nav-button"
            {...labelled(strings.find.next)}
            disabled={disabled || (found?.matches ?? 0) === 0}
            onClick={() => onStep(1)}
          >
            <NextIcon />
          </button>
        </Toolbar>
      )}
      {!compact && onClose !== undefined && (
        <button
          type="button"
          className="nav-button"
          {...closeLabel}
          onClick={onClose}
        >
          <CloseIcon />
        </button>
      )}
    </Toolbar>
  );
}
