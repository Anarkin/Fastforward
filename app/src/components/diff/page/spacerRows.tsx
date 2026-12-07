import type { VirtualItem } from '@tanstack/react-virtual';
import type { ReactNode, RefCallback, RefObject } from 'react';
import { rowPlace } from '../../../lib/page/rowPlace';
import { CellHosts, CellRuler, Fillers } from './cellParts';
import { fillerRuns } from './fillers';
import { diffRowClass, stripedFrom } from './rowClasses';
import { RowContent } from './rowContent';
import { rowHeight } from './rowMeasures';
import { isCode, type DiffRow, type WholeFile } from './rows';
import { TextProbe, WrapProbe } from './textProbes';
import type { DiffMeasures } from './measures';

export function SpacerRows({
  spacer,
  totalHeight,
  split,
  whole,
  wordWrap,
  lineHeight,
  columns,
  rows,
  items,
  rowInputs,
  renderRow,
  measureElement,
  measureText,
  changeColumns,
  host,
}: {
  readonly spacer: RefObject<HTMLDivElement | null>;
  readonly totalHeight: number;
  readonly split: boolean;
  readonly whole: WholeFile | undefined;
  readonly wordWrap: boolean;
  readonly lineHeight: number;
  readonly columns: DiffMeasures['wrapColumns'];
  readonly rows: readonly DiffRow[];
  readonly items: readonly VirtualItem[];
  readonly rowInputs: readonly unknown[];
  readonly renderRow: (row: DiffRow, index: number, top: number) => ReactNode;
  readonly measureElement: (node: Element | null) => void;
  readonly measureText: Parameters<typeof TextProbe>[0]['onMeasure'];
  readonly changeColumns: Parameters<typeof WrapProbe>[0]['onColumns'];
  readonly host: (pane: number) => RefCallback<HTMLDivElement>;
}) {
  return (
    <div
      className="virtual-spacer"
      ref={spacer}
      style={{ height: totalHeight }}
    >
      <TextProbe onMeasure={measureText} />
      <CellRuler split={split} numbers={whole ? 1 : 2} />
      <CellHosts panes={split ? 2 : 1} host={host} />
      <Fillers runs={fillerRuns(rows, items)} />
      {wordWrap && (
        <WrapProbe
          key={split ? 'split' : whole ? 'whole' : 'inline'}
          split={split}
          numbers={whole ? 1 : 2}
          onColumns={changeColumns}
        />
      )}
      {items.map((item) => {
        const row = rows[item.index];
        if (isCode(row)) {
          return null;
        }
        const height = rowHeight(row, wordWrap, lineHeight, columns);
        return (
          <div
            key={item.key}
            className={diffRowClass(row.kind)}
            data-index={item.index}
            ref={height === undefined ? measureElement : null}
            style={rowPlace(item.start, height)}
          >
            <RowContent
              row={row}
              index={item.index}
              top={stripedFrom(row, item.start)}
              inputs={rowInputs}
              render={renderRow}
            />
          </div>
        );
      })}
    </div>
  );
}
