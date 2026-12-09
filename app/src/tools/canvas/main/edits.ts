import * as path from 'node:path';
import { isRecord, ownPropertyOf } from '../../../lib/shared/objects';
import {
  boardEditDecoder,
  boardIdSchema,
  mostBoardItems,
  placedBoxSchema,
  type BoardEdit,
  type CanvasDrop,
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
        typeof file === 'string' && path.isAbsolute(file),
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

export function editOf(value: unknown): BoardEdit | undefined {
  return boardEditDecoder.decode(value);
}
