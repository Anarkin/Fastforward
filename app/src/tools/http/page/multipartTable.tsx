import { useRef, useState } from 'react';
import { CloseIcon } from '../../../lib/page/icons';
import { MenuButton } from '../../../lib/page/menu';
import { keyPressed } from '../../../lib/page/shortcuts';
import { labelTip, tip } from '../../../lib/page/tips';
import { focusNameAttribute } from '../../../lib/page/viewFocus';
import { strings } from '../../../lib/shared/strings';
import { useShell } from '../../../shell/page/store';
import {
  withoutFile,
  type MultipartKind,
  type MultipartRow,
} from '../shared/model';
import { nextRowId } from '../shared/querySync';
import { httpKeymap } from './keymap';
import { usePaneScroll } from './paneScroll';

export interface MultipartTableProps {
  readonly rows: readonly MultipartRow[];
  readonly onChange: (rows: readonly MultipartRow[]) => void;
  readonly onChooseFile: (rowId: string) => void;
}

function baseNameOf(filePath: string): string {
  const idx = Math.max(filePath.lastIndexOf('/'), filePath.lastIndexOf('\\'));
  return idx === -1 ? filePath : filePath.slice(idx + 1);
}

function displayedFileValue(row: MultipartRow): string {
  if (row.value === '') {
    return '';
  }
  const actualBase = baseNameOf(row.value);
  if (
    row.fileName !== undefined &&
    row.fileName !== '' &&
    row.fileName !== actualBase
  ) {
    return strings.http.table.fileRenamed(actualBase, row.fileName);
  }
  return actualBase;
}

function kindItems(
  current: MultipartKind,
  onPick: (kind: MultipartKind) => void,
) {
  return [
    {
      label: strings.http.table.partKinds.text,
      checked: current === 'text',
      onClick: () => onPick('text'),
    },
    {
      label: strings.http.table.partKinds.file,
      checked: current === 'file',
      onClick: () => onPick('file'),
    },
  ];
}

export function MultipartTable({
  rows,
  onChange,
  onChooseFile,
}: MultipartTableProps) {
  const [ghostId, setGhostId] = useState(() => nextRowId('mp-ghost'));
  const scrolling = useShell((state) => state.scrolling);
  const paneRef = useRef<HTMLDivElement>(null);
  const onPaneScroll = usePaneScroll(paneRef, 'leftScroll');
  const updateRow = (index: number, patch: Partial<MultipartRow>) => {
    onChange(rows.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  };

  const changeKind = (index: number, kind: MultipartKind) => {
    onChange(
      rows.map((row, i) => {
        if (i !== index || row.kind === kind) {
          return row;
        }
        return { ...withoutFile(row), kind, value: '' };
      }),
    );
  };

  const removeRow = (index: number) => {
    onChange(rows.filter((_, i) => i !== index));
  };

  const materializeGhost = (patch: Partial<MultipartRow>): string => {
    const id = ghostId;
    const created: MultipartRow = {
      id,
      enabled: true,
      name: patch.name ?? '',
      kind: patch.kind ?? 'text',
      value: patch.value ?? '',
      contentType: patch.contentType ?? '',
    };
    setGhostId(nextRowId('mp-ghost'));
    onChange([...rows, created]);
    return id;
  };

  const displayed: readonly MultipartRow[] = [
    ...rows,
    {
      id: ghostId,
      enabled: true,
      name: '',
      kind: 'text',
      value: '',
      contentType: '',
    },
  ];

  return (
    <div ref={paneRef} className="http-scroll-pane" onScroll={onPaneScroll}>
      <div className="http-table-head http-mp-grid">
        <span className="http-check-cell" />
        <span {...tip(strings.http.table.name, { cut: true })}>
          {strings.http.table.name}
        </span>
        <span {...tip(strings.http.table.kind, { cut: true })}>
          {strings.http.table.kind}
        </span>
        <span {...tip(strings.http.table.value, { cut: true })}>
          {strings.http.table.value}
        </span>
        <span {...tip(strings.http.table.contentType, { cut: true })}>
          {strings.http.table.contentType}
        </span>
        <span className="http-del-cell" />
      </div>
      <div className="http-table-rows">
        {displayed.map((row, index) => {
          const isGhost = index === rows.length;
          const rowPrefix = isGhost ? 'multipart-ghost' : `multipart-${index}`;
          return (
            <div
              key={row.id}
              className={
                !isGhost && !row.enabled
                  ? 'http-mp-grid http-table-disabled'
                  : 'http-mp-grid'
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
                placeholder={strings.http.table.name}
                value={row.name}
                spellCheck={false}
                autoComplete="off"
                onChange={(event) =>
                  isGhost
                    ? void materializeGhost({ name: event.target.value })
                    : updateRow(index, { name: event.target.value })
                }
              />
              <div>
                <MenuButton
                  title={strings.http.table.kind}
                  label={strings.http.table.partKinds[row.kind]}
                  scrolling={scrolling}
                  items={kindItems(row.kind, (kind) => {
                    if (isGhost) {
                      if (kind === 'file') {
                        const createdId = materializeGhost({ kind: 'file' });
                        onChooseFile(createdId);
                      }
                    } else {
                      changeKind(index, kind);
                      if (kind === 'file' && row.kind !== 'file') {
                        onChooseFile(row.id);
                      }
                    }
                  })}
                />
              </div>
              <div className="http-mp-val-cell">
                {!isGhost && row.kind === 'file' ? (
                  <>
                    <input
                      className="prompt-input"
                      type="text"
                      readOnly
                      {...{ [focusNameAttribute]: `${rowPrefix}-value` }}
                      aria-label={strings.http.table.value}
                      placeholder={strings.http.table.filePlaceholder}
                      value={displayedFileValue(row)}
                      {...tip(row.value !== '' ? row.value : undefined)}
                      onClick={() => onChooseFile(row.id)}
                      onKeyDown={(event) => {
                        if (
                          keyPressed(httpKeymap.chooseFileField, event) !==
                          undefined
                        ) {
                          event.preventDefault();
                          onChooseFile(row.id);
                        }
                      }}
                    />
                    <button
                      type="button"
                      className="nav-button worded"
                      onClick={() => onChooseFile(row.id)}
                    >
                      {strings.http.table.chooseFile}
                    </button>
                  </>
                ) : (
                  <input
                    className="prompt-input"
                    type="text"
                    {...{ [focusNameAttribute]: `${rowPrefix}-value` }}
                    aria-label={strings.http.table.value}
                    placeholder={strings.http.table.value}
                    value={row.value}
                    spellCheck={false}
                    autoComplete="off"
                    onChange={(event) =>
                      isGhost
                        ? void materializeGhost({ value: event.target.value })
                        : updateRow(index, { value: event.target.value })
                    }
                  />
                )}
              </div>
              <input
                className="prompt-input"
                type="text"
                {...{ [focusNameAttribute]: `${rowPrefix}-type` }}
                aria-label={strings.http.table.contentType}
                placeholder={strings.http.table.contentType}
                value={row.contentType}
                spellCheck={false}
                autoComplete="off"
                onChange={(event) =>
                  isGhost
                    ? void materializeGhost({ contentType: event.target.value })
                    : updateRow(index, { contentType: event.target.value })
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
