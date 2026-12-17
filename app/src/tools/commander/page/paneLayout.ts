import type { ContextMenuItem } from '../../../lib/page/contextMenuItem';
import { fileMenuItems, type Copied } from '../../../lib/page/fileMenu';
import type { Point } from '../../../lib/shared/geometry';
import type { Side } from '../shared/sides';
import { menuTargetOf } from './fileMenu';
import { tileCheckSize, tileCheckStart } from './lineCheck';
import {
  lineBoxOf,
  locatedLine,
  locatedTile,
  tileBoxOf,
  type Located,
} from './linePlaces';
import type { Row } from './listing';
import type { CommanderActions } from './state';

export interface PaneLocateOptions {
  readonly line: number | undefined;
  readonly tiled: boolean;
  readonly tileWidth: number;
  readonly across: number;
  readonly count: number;
  readonly check?:
    | {
        readonly left: number;
        readonly top: number;
        readonly size: number;
      }
    | undefined;
}

export function locateInPane(
  element: HTMLElement,
  at: Point,
  { line, tiled, tileWidth, across, count, check }: PaneLocateOptions,
): Located | undefined {
  return line === undefined
    ? undefined
    : tiled
      ? locatedTile(element, at, {
          height: line,
          width: tileWidth,
          across,
          count,
          check: check ?? {
            left: tileCheckStart,
            top: tileCheckStart,
            size: tileCheckSize,
          },
        })
      : locatedLine(element, at, line, count, check);
}

export function dropKeyAtPoint(
  list: HTMLElement | null,
  at: Point,
  rows: readonly Row[],
  options: PaneLocateOptions,
): string | null {
  const located = list === null ? undefined : locateInPane(list, at, options);
  const row = located === undefined ? undefined : rows[located.index];
  return row !== undefined && (row.entry === undefined || row.entry.folder)
    ? row.key
    : null;
}

export function paneMenuAnchor(
  list: HTMLElement | null,
  body: HTMLElement | null,
  {
    key,
    line,
    selectedIndex,
    tiled,
    tileWidth,
    across,
  }: {
    readonly key: string | undefined;
    readonly line: number | undefined;
    readonly selectedIndex: number;
    readonly tiled: boolean;
    readonly tileWidth: number;
    readonly across: number;
  },
): Point | undefined {
  if (
    key !== undefined &&
    list !== null &&
    line !== undefined &&
    selectedIndex !== -1
  ) {
    const box = tiled
      ? tileBoxOf(list, selectedIndex, line, tileWidth, across)
      : lineBoxOf(list, selectedIndex, line);
    return { x: box.left, y: box.bottom };
  }
  const box = body?.getBoundingClientRect();
  return box === undefined ? undefined : { x: box.left, y: box.top };
}

export function paneMenuItems({
  rows,
  key,
  marked,
  inRepository,
  archive,
  side,
  actions,
  copyItems,
  platform,
  gitMissing,
  onShellMenu,
  at,
}: {
  readonly rows: readonly Row[];
  readonly key: string | undefined;
  readonly marked: ReadonlySet<string> | undefined;
  readonly inRepository: boolean;
  readonly archive: string | undefined;
  readonly side: Side;
  readonly actions: CommanderActions;
  readonly copyItems: (copied: Copied, names: readonly string[]) => void;
  readonly platform: string | undefined;
  readonly gitMissing: boolean;
  readonly onShellMenu: (names: readonly string[], at: Point) => void;
  readonly at: Point;
}): ContextMenuItem[] {
  const target = menuTargetOf(rows, key, marked, inRepository);
  if (target === undefined) {
    return [];
  }
  const inArchive = archive !== undefined;
  return fileMenuItems(
    target,
    {
      onFolder: (command, name) => actions.folderCommand(side, name, command),
      onEnterArchive: (name) => actions.enterArchive(side, name),
      onView: (name) => actions.viewFile(side, name),
      onCompare: actions.compare,
      onEdit: (name) => actions.editFile(side, name),
      onCanvas: (name) => actions.drawCanvas(side, name),
      onHttp: (name) => actions.openHttp(side, name),
      onPaint: (name) => actions.openPaint(side, name),
      onCopy: copyItems,
      onOpenWithSystem: (name) =>
        target.kind === 'file' && name !== undefined
          ? actions.open(side, name)
          : actions.folderCommand(side, name, 'openWithSystem'),
      onSystemMenu:
        platform === 'win32' && !inArchive
          ? (names) => onShellMenu(names, at)
          : undefined,
    },
    { inArchive, gitMissing },
  );
}
