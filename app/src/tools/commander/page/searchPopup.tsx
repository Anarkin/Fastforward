import { closeLabel } from '../../../lib/page/closeLabel';
import { useEffect, useId, useRef } from 'react';
import { strings } from '../../../lib/shared/strings';
import { useDismiss } from '../../../lib/page/dismiss';
import { CloseIcon } from '../../../lib/page/icons';
import { moveBetweenButtons } from '../../../lib/page/dialogButtons';
import { useModalDialog } from '../../../lib/page/modalDialog';
import { useDialogDrag } from '../../../lib/page/dialogDrag';
import { SearchBar } from '../../../lib/page/searchBar';
import {
  searchKinds,
  validFileSearch,
  type FileSearch,
  type SearchKind,
} from '../shared/search';
import { useCommander, useCommanderActions } from './store';

function KindChoices({
  label,
  chosen,
  disabled,
  onChoose,
}: {
  label: string;
  chosen: SearchKind;
  disabled: boolean;
  onChoose: (choice: SearchKind) => void;
}) {
  return (
    <div className="search-choices" role="radiogroup" aria-label={label}>
      {searchKinds.map((choice) => (
        <button
          key={choice}
          type="button"
          role="radio"
          className="confirm-button search-choice"
          aria-checked={choice === chosen}
          disabled={disabled}
          onClick={() => onChoose(choice)}
        >
          {strings.commander.searchKinds[choice]}
        </button>
      ))}
    </div>
  );
}

function SearchFormBody() {
  const form = useCommander((state) => state.searching?.form);
  const inArchive = useCommander(
    (state) => state.searching?.archive !== undefined,
  );
  const fresh = useCommander((state) => state.searching?.fresh === true);
  const { searchFiles, cancelSearch, keepSearchForm } = useCommanderActions();
  const ids = useId();
  const nameField = useRef<HTMLInputElement>(null);
  const contentField = useRef<HTMLInputElement>(null);
  const wasFindingContents = useRef(form?.findContents === true);
  const selectOnOpen = useRef(fresh);
  useEffect(() => {
    const input = nameField.current;
    input?.focus();
    if (selectOnOpen.current) {
      input?.select();
    }
  }, []);
  const findingContents = form?.findContents === true && !inArchive;
  useEffect(() => {
    const started = findingContents && !wasFindingContents.current;
    wasFindingContents.current = findingContents;
    if (started) {
      contentField.current?.focus();
      contentField.current?.select();
    }
  }, [findingContents]);
  if (form === undefined) {
    return null;
  }
  const { commander } = strings;
  const search: FileSearch = {
    names: form.names,
    ...(findingContents && { contents: form.contents }),
    kind: findingContents ? 'files' : form.kind,
    subfolders: form.subfolders,
    includeHidden: form.includeHidden,
    includeOnline: findingContents && form.includeOnline,
  };
  const canSearch = form.folder.trim() !== '' && validFileSearch(search);
  return (
    <form
      className="confirm-body"
      onSubmit={(event) => {
        event.preventDefault();
        if (canSearch) {
          searchFiles(form.folder.trim(), search);
        }
      }}
    >
      <div className="search-fields">
        <label htmlFor={`${ids}folder`}>{commander.searchIn}</label>
        <input
          id={`${ids}folder`}
          className="prompt-input"
          value={form.folder}
          spellCheck={false}
          autoComplete="off"
          onChange={(event) => keepSearchForm({ folder: event.target.value })}
        />
        <label htmlFor={`${ids}name`}>{commander.searchName}</label>
        <SearchBar
          id={`${ids}name`}
          font="proportional"
          query={form.names.query}
          options={form.names.options}
          placeholder={commander.searchNamePlaceholder}
          input={nameField}
          onQuery={(query) =>
            keepSearchForm({ names: { ...form.names, query } })
          }
          onOptions={(options) =>
            keepSearchForm({ names: { ...form.names, options } })
          }
        />
        <label
          className={`search-check${inArchive ? ' disabled' : ''}`}
          htmlFor={`${ids}contents-on`}
        >
          <input
            id={`${ids}contents-on`}
            type="checkbox"
            checked={findingContents}
            disabled={inArchive}
            onChange={(event) =>
              keepSearchForm({ findContents: event.target.checked })
            }
          />
          {commander.searchContents}
        </label>
        <SearchBar
          id={`${ids}contents`}
          font="monospace"
          query={form.contents.query}
          options={form.contents.options}
          placeholder={commander.searchContentsPlaceholder}
          disabled={!findingContents}
          input={contentField}
          onQuery={(query) =>
            keepSearchForm({ contents: { ...form.contents, query } })
          }
          onOptions={(options) =>
            keepSearchForm({ contents: { ...form.contents, options } })
          }
        />
        <span>{commander.searchLookFor}</span>
        <KindChoices
          label={commander.searchLookFor}
          chosen={findingContents ? 'files' : form.kind}
          disabled={findingContents}
          onChoose={(kind) => keepSearchForm({ kind })}
        />
        <div className="search-options search-wide">
          <label className="search-check">
            <input
              type="checkbox"
              checked={form.subfolders}
              onChange={(event) =>
                keepSearchForm({ subfolders: event.target.checked })
              }
            />
            {commander.searchSubfolders}
          </label>
          <label className="search-check">
            <input
              type="checkbox"
              checked={form.includeHidden}
              onChange={(event) =>
                keepSearchForm({ includeHidden: event.target.checked })
              }
            />
            {commander.searchHidden}
          </label>
          <label
            className={`search-check${findingContents ? '' : ' disabled'}`}
          >
            <input
              type="checkbox"
              checked={findingContents && form.includeOnline}
              disabled={!findingContents}
              onChange={(event) =>
                keepSearchForm({ includeOnline: event.target.checked })
              }
            />
            {commander.searchOnline}
          </label>
        </div>
        {inArchive && (
          <span className="search-wide">
            {commander.searchContentsInArchive}
          </span>
        )}
      </div>
      <div className="confirm-buttons" onKeyDown={moveBetweenButtons}>
        <button type="button" className="confirm-button" onClick={cancelSearch}>
          {strings.confirm.cancel}
        </button>
        <button
          type="submit"
          className="confirm-button default"
          disabled={!canSearch}
        >
          {commander.searchConfirm}
        </button>
      </div>
    </form>
  );
}

function SearchDialog() {
  const { cancelSearch } = useCommanderActions();
  const popup = useRef<HTMLDivElement>(null);
  useDismiss(popup, cancelSearch, { byKeyOnly: true });
  const dialog = useModalDialog(popup);
  const drag = useDialogDrag(popup);
  const title = strings.commander.searchTitle;
  return (
    <div
      className="backdrop"
      onMouseDown={(event) =>
        event.target === event.currentTarget && event.preventDefault()
      }
    >
      <div
        className="shortcuts-popup confirm-popup search-popup"
        ref={popup}
        {...dialog}
        style={drag.style}
        aria-label={title}
      >
        <div className="shortcuts-title" onPointerDown={drag.onPointerDown}>
          <span>{title}</span>
          <button
            type="button"
            className="nav-button"
            {...closeLabel}
            onClick={cancelSearch}
          >
            <CloseIcon />
          </button>
        </div>
        <SearchFormBody />
      </div>
    </div>
  );
}

export function SearchPopup() {
  const tab = useCommander((state) => state.searching?.tab);
  return tab === undefined ? null : <SearchDialog key={tab} />;
}
