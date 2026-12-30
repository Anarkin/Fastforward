import { useRef, useState } from 'react';
import { CloseIcon } from '../../../lib/page/icons';
import { labelTip, tip } from '../../../lib/page/tips';
import { focusNameAttribute } from '../../../lib/page/viewFocus';
import { strings } from '../../../lib/shared/strings';
import type { KeyValueRow } from '../shared/model';
import { nextRowId } from '../shared/querySync';
import { usePaneScroll } from './paneScroll';

export interface KeyValueTableProps {
  readonly rows: readonly KeyValueRow[];
  readonly onChange: (rows: readonly KeyValueRow[]) => void;
  readonly tableName?: string;
  readonly namePlaceholder?: string;
  readonly valuePlaceholder?: string;
}

export function KeyValueTable({
  rows,
  onChange,
  tableName = 'kv',
  namePlaceholder = strings.http.table.name,
  valuePlaceholder = strings.http.table.value,
}: KeyValueTableProps) {
  const [ghostId, setGhostId] = useState(() => nextRowId('ghost'));
  const paneRef = useRef<HTMLDivElement>(null);
  const onPaneScroll = usePaneScroll(paneRef, 'leftScroll');

  const updateRow = (index: number, patch: Partial<KeyValueRow>) => {
    const next = rows.map((row, i) =>
      i === index ? { ...row, ...patch } : row,
    );
    onChange(next);
  };

  const removeRow = (index: number) => {
    onChange(rows.filter((_, i) => i !== index));
  };

  const materializeGhost = (patch: { name?: string; value?: string }) => {
    const created: KeyValueRow = {
      id: ghostId,
      enabled: true,
      name: patch.name ?? '',
      value: patch.value ?? '',
    };
    setGhostId(nextRowId('ghost'));
    onChange([...rows, created]);
  };

  const displayed: readonly KeyValueRow[] = [
    ...rows,
    { id: ghostId, enabled: true, name: '', value: '' },
  ];

  return (
    <div ref={paneRef} className="http-scroll-pane" onScroll={onPaneScroll}>
      <div className="http-table-head http-kv-grid">
        <span className="http-check-cell" />
        <span {...tip(strings.http.table.name, { cut: true })}>
          {strings.http.table.name}
        </span>
        <span {...tip(strings.http.table.value, { cut: true })}>
          {strings.http.table.value}
        </span>
        <span className="http-del-cell" />
      </div>
      <div className="http-table-rows">
        {displayed.map((row, index) => {
          const isGhost = index === rows.length;
          const rowPrefix = isGhost
            ? `${tableName}-ghost`
            : `${tableName}-${index}`;
          return (
            <div
              key={row.id}
              className={
                !isGhost && !row.enabled
                  ? 'http-kv-grid http-table-disabled'
                  : 'http-kv-grid'
              }
            >
              <span className="http-check-cell">
                <input
                  type="checkbox"
                  {...(!isGhost && {
                    [focusNameAttribute]: `${rowPrefix}-enabled`,
                  })}
                  aria-label={strings.http.table.enabled}
                  checked={!isGhost && row.enabled}
                  disabled={isGhost}
                  onChange={(event) => {
                    if (!isGhost) {
                      updateRow(index, { enabled: event.target.checked });
                    }
                  }}
                />
              </span>
              <input
                className="prompt-input"
                type="text"
                {...{ [focusNameAttribute]: `${rowPrefix}-name` }}
                aria-label={strings.http.table.name}
                placeholder={namePlaceholder}
                value={row.name}
                spellCheck={false}
                autoComplete="off"
                onChange={(event) =>
                  isGhost
                    ? materializeGhost({ name: event.target.value })
                    : updateRow(index, { name: event.target.value })
                }
              />
              <input
                className="prompt-input"
                type="text"
                {...{ [focusNameAttribute]: `${rowPrefix}-value` }}
                aria-label={strings.http.table.value}
                placeholder={valuePlaceholder}
                value={row.value}
                spellCheck={false}
                autoComplete="off"
                onChange={(event) =>
                  isGhost
                    ? materializeGhost({ value: event.target.value })
                    : updateRow(index, { value: event.target.value })
                }
              />
              <span className="http-del-cell">
                {!isGhost && (
                  <button
                    type="button"
                    className="tab-close"
                    {...labelTip(strings.http.table.remove)}
                    onClick={() => removeRow(index)}
                  >
                    <CloseIcon />
                  </button>
                )}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
