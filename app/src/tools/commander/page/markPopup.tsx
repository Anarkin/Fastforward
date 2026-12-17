import { closeLabel } from '../../../lib/page/closeLabel';
import { useEffect, useRef } from 'react';
import { strings } from '../../../lib/shared/strings';
import { narrows, searchFilter } from '../../../lib/shared/filter';
import { validSearch } from '../../../lib/shared/textMatches';
import { useDismiss } from '../../../lib/page/dismiss';
import { CloseIcon } from '../../../lib/page/icons';
import { moveBetweenButtons } from '../../../lib/page/dialogButtons';
import { useModalDialog } from '../../../lib/page/modalDialog';
import { useDialogDrag } from '../../../lib/page/dialogDrag';
import { SearchBar } from '../../../lib/page/searchBar';
import { keysMatching } from './markPattern';
import { shownRowsOf } from './shownRows';
import { useCommander, useCommanderActions } from './store';

function MarkDialog() {
  const mark = useCommander((state) => state.markingPattern?.mark);
  const search = useCommander((state) => state.markingPattern?.search);
  const fresh = useCommander((state) => state.markingPattern?.fresh === true);
  const rows = useCommander((state) =>
    state.markingPattern === undefined
      ? undefined
      : shownRowsOf(state, state.markingPattern.side).rows,
  );
  const { markPattern, cancelMarkPattern, keepMarkSearch } =
    useCommanderActions();
  const popup = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  useDismiss(popup, cancelMarkPattern, { byKeyOnly: true });
  const dialog = useModalDialog(popup);
  const drag = useDialogDrag(popup);
  const selectOnOpen = useRef(fresh);
  useEffect(() => {
    const input = field.current;
    input?.focus();
    if (selectOnOpen.current) {
      input?.select();
    }
  }, []);
  if (mark === undefined || search === undefined) {
    return null;
  }
  const filter = searchFilter(search.query, search.options);
  const valid = narrows(filter) && validSearch(search.query, search.options);
  const matched = valid ? keysMatching(rows ?? [], search) : [];
  const title = mark
    ? strings.commander.markTitle
    : strings.commander.unmarkTitle;
  const confirm = mark
    ? strings.commander.markConfirm
    : strings.commander.unmarkConfirm;
  return (
    <div
      className="backdrop"
      onMouseDown={(event) =>
        event.target === event.currentTarget && event.preventDefault()
      }
    >
      <div
        className="shortcuts-popup confirm-popup"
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
            onClick={cancelMarkPattern}
          >
            <CloseIcon />
          </button>
        </div>
        <form
          className="confirm-body"
          onSubmit={(event) => {
            event.preventDefault();
            if (valid) {
              markPattern(search);
            }
          }}
        >
          <SearchBar
            font="proportional"
            query={search.query}
            options={search.options}
            placeholder={strings.commander.filterPlaceholder}
            input={field}
            onQuery={(query) => keepMarkSearch({ ...search, query })}
            onOptions={(options) => keepMarkSearch({ ...search, options })}
          />
          {valid && (
            <div className="prompt-note">
              {strings.commander.patternMatches(matched.length)}
            </div>
          )}
          <div className="confirm-buttons" onKeyDown={moveBetweenButtons}>
            <button
              type="button"
              className="confirm-button"
              onClick={cancelMarkPattern}
            >
              {strings.confirm.cancel}
            </button>
            <button
              type="submit"
              className="confirm-button default"
              disabled={!valid}
            >
              {confirm}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export function MarkPopup() {
  const tab = useCommander((state) => state.markingPattern?.tab);
  return tab === undefined ? null : <MarkDialog key={tab} />;
}
