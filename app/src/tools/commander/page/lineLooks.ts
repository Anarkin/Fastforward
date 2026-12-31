import { filterRanges, type Filter } from '../../../lib/shared/filter';
import type { FindRange } from '../../../lib/shared/textMatches';
import { groupOfEntry, type FileColors } from '../../../lib/page/fileColors';
import { fileColorClass } from '../../../lib/shared/fileColors';
import { formatDate } from '../../../lib/page/dates';
import { type Row } from './listing';
import { formatSize } from './format';

export interface LineState {
  readonly selected: boolean;
  readonly marked: boolean;
  readonly startsGroup: boolean;
  readonly dropTarget: boolean;
}

export interface LineSettings {
  readonly fileColors: FileColors;
  readonly gitMissing: boolean;
  readonly dateFormat: string;
  readonly filter: Filter;
}

export interface LineLook {
  readonly key: string;
  readonly classes: string;
  readonly up: boolean;
  readonly folder: boolean;
  readonly name: string;
  readonly extension: string;
  readonly size: string;
  readonly date: string;
  readonly nameFound: readonly FindRange[];
  readonly extensionFound: readonly FindRange[];
  readonly counting: boolean;
  readonly repository: boolean;
}

export function rowClassesOf(row: Row, state: LineState, colors: FileColors) {
  const { entry } = row;
  const group = entry === undefined ? undefined : groupOfEntry(entry, colors);
  return [
    'row',
    'commander-row',
    ...(state.selected ? ['selected'] : []),
    ...(state.marked ? ['marked'] : []),
    ...(entry?.hidden === true ? ['hidden'] : []),
    ...(entry === undefined || entry.folder ? ['commander-folder'] : []),
    ...(state.dropTarget ? ['drop-target'] : []),
    ...(group === undefined ? [] : ['colored', fileColorClass(group)]),
    ...(state.startsGroup ? ['group-start'] : []),
  ];
}

export function lineLookOf(
  row: Row,
  state: LineState,
  { fileColors, gitMissing, dateFormat, filter }: LineSettings,
): LineLook {
  const { entry } = row;
  const folder = entry === undefined || entry.folder;
  const repository = !gitMissing && row.repository;
  const shift = folder ? 1 : 0;
  const full = entry?.name ?? row.base;
  const found = filterRanges(full, filter);
  const nameEnd = row.base.length;
  const extensionStart = nameEnd + 1;
  const extensionEnd = extensionStart + row.extension.length;
  return {
    key: row.key,
    classes: [
      ...rowClassesOf(row, state, fileColors),
      'commander-line',
      ...(entry === undefined ? ['up'] : []),
    ].join(' '),
    up: entry === undefined,
    folder,
    name: folder ? `[${row.base}]` : row.base,
    extension: repository ? '' : row.extension,
    size: formatSize(entry?.size),
    date:
      entry?.modified === undefined
        ? ''
        : formatDate(entry.modified, dateFormat),
    nameFound: found.flatMap(({ start, end }) => {
      const from = Math.max(start, 0);
      const to = Math.min(end, nameEnd);
      return from < to ? [{ start: from + shift, end: to + shift }] : [];
    }),
    extensionFound:
      repository || row.extension === ''
        ? []
        : found.flatMap(({ start, end }) => {
            const from = Math.max(start, extensionStart);
            const to = Math.min(end, extensionEnd);
            return from < to
              ? [{ start: from - extensionStart, end: to - extensionStart }]
              : [];
          }),
    counting: entry?.counting === true,
    repository,
  };
}
