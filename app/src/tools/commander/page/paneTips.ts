import type { Box } from '../../../lib/shared/geometry';
import { formatDate } from '../../../lib/page/dates';
import { joinedPath } from '../../../lib/page/pathLooks';
import {
  namedFile,
  namedFolder,
  type Sentence,
} from '../../../lib/shared/sentences';
import { strings } from '../../../lib/shared/strings';
import { formatSize } from './format';
import type { Located, ScrolledList } from './linePlaces';
import type { CutCell } from './lineRecords';
import type { PointerPlaces } from './lineSight';
import type { PaneItemProps } from './paneItem';

export interface PaneTip {
  readonly place: string;
  readonly said: Sentence;
  readonly box: Box;
}

const inside = (x: number, y: number, box: Box) =>
  x >= box.left &&
  x < box.left + box.width &&
  y >= box.top &&
  y < box.top + box.height;

const itemRootOf = ({ row, look }: PaneItemProps): string | undefined => {
  if (look.archive !== undefined || look.folder === undefined) {
    return undefined;
  }
  const under = row.under?.replace(/[\\/]+$/, '');
  return under === undefined || under === ''
    ? look.folder
    : joinedPath(look.folder, under);
};

const fullNameOf = (item: PaneItemProps): Sentence => {
  const { entry } = item.row;
  if (entry === undefined) {
    return [namedFolder(item.row.base)];
  }
  const root = itemRootOf(item);
  return [
    entry.folder ? namedFolder(entry.name, root) : namedFile(entry.name, root),
  ];
};

function cellBoxOf(places: PointerPlaces, part: CutCell): Box | undefined {
  switch (part) {
    case 'name':
      return places.name;
    case 'extension':
      return places.extension;
    case 'size':
      return places.size;
    case 'date':
      return places.date;
    default:
      return part satisfies never;
  }
}

function saidFor(
  part: CutCell,
  item: PaneItemProps,
  cut: readonly CutCell[] | undefined,
): Sentence | undefined {
  const { entry } = item.row;
  if (part === 'size') {
    if (entry?.unreadFolders !== undefined) {
      return strings.commander.unreadUnder(entry.unreadFolders);
    }
    return cut?.includes('size') === true
      ? formatSize(entry?.size) || undefined
      : undefined;
  }
  if (part === 'name' || part === 'extension') {
    return cut?.includes(part) === true ? fullNameOf(item) : undefined;
  }
  return cut?.includes('date') === true && entry?.modified !== undefined
    ? formatDate(entry.modified, item.look.dateFormat)
    : undefined;
}

const cellOrder: readonly CutCell[] = ['name', 'extension', 'size', 'date'];

export function paneTipAt({
  list,
  at,
  located,
  item,
  places,
  cut,
}: {
  readonly list: ScrolledList;
  readonly at: { readonly x: number; readonly y: number };
  readonly located: Located | undefined;
  readonly item: PaneItemProps | undefined;
  readonly places: PointerPlaces | undefined;
  readonly cut: readonly CutCell[] | undefined;
}): PaneTip | undefined {
  if (
    located === undefined ||
    located.overCheck ||
    item === undefined ||
    places === undefined
  ) {
    return undefined;
  }
  const listBox = list.getBoundingClientRect();
  const rowLeft = listBox.left + list.clientLeft + located.left;
  const rowTop = listBox.top + list.clientTop + located.top - list.scrollTop;
  const inRowX = at.x - rowLeft;
  const inRowY = at.y - rowTop;
  for (const part of cellOrder) {
    const cell = cellBoxOf(places, part);
    if (cell === undefined || !inside(inRowX, inRowY, cell)) {
      continue;
    }
    const said = saidFor(part, item, cut);
    if (said === undefined) {
      return undefined;
    }
    return {
      place: `${item.row.key}:${part}`,
      said,
      box: {
        left: rowLeft + cell.left,
        top: rowTop + cell.top,
        width: cell.width,
        height: cell.height,
      },
    };
  }
  return undefined;
}
