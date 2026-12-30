import type { Box } from '../../../lib/shared/geometry';
import { changeMeaning } from '../../../lib/page/fileStatus';
import {
  namedFile,
  namedFolder,
  type Sentence,
} from '../../../lib/shared/sentences';
import { fileHitAt, type FileHit } from './fileHits';
import type { FileRowLook } from './fileRowLooks';

export interface FileTip {
  readonly place: string;
  readonly said: Sentence;
  readonly box: Box;
}

export function fileTipAt({
  box,
  clientLeft,
  clientTop,
  x,
  y,
  hits,
  lookOf,
}: {
  readonly box: { readonly left: number; readonly top: number };
  readonly clientLeft: number;
  readonly clientTop: number;
  readonly x: number;
  readonly y: number;
  readonly hits: readonly FileHit[];
  readonly lookOf: (index: number) => FileRowLook | undefined;
}): FileTip | undefined {
  const originX = box.left + clientLeft;
  const originY = box.top + clientTop;
  const localX = x - originX;
  const localY = y - originY;
  const hit = fileHitAt(hits, localX, localY);
  if (hit === undefined) {
    return undefined;
  }
  const look = lookOf(hit.row.index);
  if (look === undefined || look.kind === 'header') {
    return undefined;
  }
  if (
    hit.kind === 'mark' &&
    look.kind === 'file' &&
    look.change !== undefined &&
    hit.row.mark !== undefined
  ) {
    return {
      place: `${hit.row.index}:${hit.row.pinned}:mark`,
      said: changeMeaning(look.change),
      box: {
        left: originX + hit.row.mark.left,
        top: originY + hit.row.top,
        width: hit.row.mark.width,
        height: hit.row.height,
      },
    };
  }
  if (
    hit.row.nameCut === true &&
    hit.kind !== 'twisty' &&
    localX >= hit.row.nameLeft
  ) {
    const width = hit.row.nameWidth ?? hit.row.width - hit.row.nameLeft;
    if (localX < hit.row.nameLeft + width) {
      return {
        place: `${hit.row.index}:${hit.row.pinned}:name`,
        said: [
          look.kind === 'file'
            ? namedFile(look.name, look.root)
            : namedFolder(look.name, look.root),
        ],
        box: {
          left: originX + hit.row.nameLeft,
          top: originY + hit.row.top,
          width,
          height: hit.row.height,
        },
      };
    }
  }
  return undefined;
}
