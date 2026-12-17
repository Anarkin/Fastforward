import * as path from 'node:path';
import { isRecord, ownPropertyOf } from '../../../lib/shared/objects';
import { maxLookedPathLength } from '../../../lib/shared/partLooks';
import { farthestPlace } from '../shared/board';
import {
  boardEditDecoder,
  boardIdSchema,
  mostBoardItems,
  placedBoxSchema,
  type BoardEdit,
  type CanvasDrop,
  type PlacedBox,
} from '../shared/protocol';
import type { EditedBoard } from './edited';

export function pointsElsewhere(board: EditedBoard, id: string): boolean {
  const read = board.read();
  const node =
    read.kind === 'board'
      ? read.board.nodes.find((each) => each.id === id)
      : undefined;
  return node?.type === 'file' || node?.type === 'link';
}

const disallowedDropPath = /[\0\r\n]/;

export function dropOf(
  files: unknown,
  message: unknown,
): (CanvasDrop & { readonly files: readonly string[] }) | undefined {
  if (
    !isRecord(message) ||
    !Array.isArray(files) ||
    files.length > mostBoardItems ||
    !files.every(
      (file): file is string =>
        typeof file === 'string' &&
        file.length <= maxLookedPathLength &&
        !disallowedDropPath.test(file) &&
        path.isAbsolute(file),
    )
  ) {
    return undefined;
  }
  const tab = boardIdSchema.decode(ownPropertyOf(message, 'tab'));
  const box = placedBoxSchema.decode(ownPropertyOf(message, 'box'));
  return tab === undefined || box === undefined
    ? undefined
    : { tab, box, files };
}

export function stackedFileBoxes(
  files: readonly string[],
  box: PlacedBox,
): { readonly file: string; readonly box: PlacedBox }[] {
  return files.map((file, at) => ({
    file,
    box: {
      ...box,
      y: Math.max(
        -farthestPlace,
        Math.min(farthestPlace, box.y + at * box.height),
      ),
    },
  }));
}

export function editOf(value: unknown): BoardEdit | undefined {
  return boardEditDecoder.decode(value);
}
