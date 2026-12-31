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
  type CanvasToWebview,
  type PlacedBox,
} from '../shared/protocol';
import type { Board } from '../shared/board';
import type { EditedBoard } from './edited';

function storedTextOf(board: EditedBoard, id: string): string | undefined {
  const read = board.read();
  if (read.kind !== 'board') {
    return undefined;
  }
  const node = read.board.nodes.find((each) => each.id === id);
  if (node?.type === 'group') {
    return node.label ?? '';
  }
  if (node?.type === 'file') {
    return node.file + (node.subpath ?? '');
  }
  if (node?.type === 'link') {
    return node.url;
  }
  if (node?.type === 'text') {
    return node.text;
  }
  const edge = read.board.edges.find((each) => each.id === id);
  return edge === undefined ? undefined : (edge.label ?? '');
}

export function editOutcome(
  board: EditedBoard,
  edit: BoardEdit,
  done: { readonly made?: string | undefined } | undefined,
): {
  readonly board?: {
    readonly made?: string | undefined;
    readonly rejectedText?: { readonly id: string; readonly session: number };
  };
  readonly capped?: true;
  readonly refresh?: 'nodes' | 'files' | 'typedNodes';
} {
  if (done === undefined) {
    if (board.wasCapped()) {
      return {
        capped: true,
        board:
          edit.kind === 'text'
            ? { rejectedText: { id: edit.id, session: edit.session } }
            : {},
      };
    }
    if (edit.kind === 'text' && storedTextOf(board, edit.id) !== edit.text) {
      return {
        board: { rejectedText: { id: edit.id, session: edit.session } },
      };
    }
    return edit.kind === 'place' || edit.kind === 'reroute'
      ? { board: {} }
      : {};
  }
  return {
    board: { made: done.made },
    ...(edit.kind === 'link'
      ? { refresh: 'nodes' as const }
      : edit.kind === 'delete'
        ? { refresh: 'files' as const }
        : edit.kind === 'text' && pointsElsewhere(board, edit.id)
          ? { refresh: 'typedNodes' as const }
          : {}),
  };
}

export function boardMessageOf(
  tab: string,
  file: string,
  board: Board,
  flags: {
    readonly changed: boolean;
    readonly madeFile: boolean;
    readonly made?: string | undefined;
    readonly reloaded?: true;
    readonly rejectedText?: { readonly id: string; readonly session: number };
  },
): Extract<CanvasToWebview, { readonly type: 'board'; readonly board: Board }> {
  return {
    type: 'board',
    tab,
    file,
    board,
    ...(flags.changed && { changed: true }),
    ...(flags.madeFile && { newFile: true }),
    ...(flags.made !== undefined && { made: flags.made }),
    ...(flags.reloaded === true && { reloaded: true }),
    ...(flags.rejectedText !== undefined && {
      rejectedText: flags.rejectedText,
    }),
  };
}

function pointsElsewhere(board: EditedBoard, id: string): boolean {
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
