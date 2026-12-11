import type { DiffContextHit } from '../../../components/diff/page/contextHit';
import type { DiffFile } from '../../../components/diff/page/diff';
import { isChange, type DiffRow } from '../../../components/diff/page/rows';
import type { TextEncoding } from '../../../components/encodings/shared/textEncodings';
import type { ContextMenuItem } from '../../../lib/page/contextMenuItem';
import { strings } from '../../../lib/shared/strings';
import {
  workingTreeHash,
  type ChangeArea,
  type FileChange,
} from '../shared/protocol';
import type { DiscardAsk } from './discardAsk';

export interface StageLinesAsk {
  readonly path: string;
  readonly area: ChangeArea;
  readonly removed: readonly number[];
  readonly added: readonly number[];
  readonly oldBlob?: string | undefined;
  readonly newBlob?: string | undefined;
}

export interface DiffStagingContext {
  readonly hash: string | undefined;
  readonly area: ChangeArea | undefined;
  readonly entire: boolean;
  readonly files: readonly FileChange[];
  readonly stageLines: (ask: StageLinesAsk) => void;
  readonly askDiscard: (ask: DiscardAsk) => void;
}

interface PickedLines {
  readonly removed: readonly number[];
  readonly added: readonly number[];
}

const entireHunkContext = 3;

const isUtf16 = (encoding: TextEncoding): boolean =>
  encoding === 'utf-16le' || encoding === 'utf-16be';

function hasBareCarriageReturnSplit(file: DiffFile): boolean {
  for (const hunk of file.hunks) {
    let lastOld = -1;
    let lastNew = -1;
    hunk.lines.forEach((line, index) => {
      if (line.kind !== 'added') {
        lastOld = index;
      }
      if (line.kind !== 'removed') {
        lastNew = index;
      }
    });
    for (let index = 0; index < hunk.lines.length; index++) {
      const line = hunk.lines[index];
      if (!line.noLineFeed) {
        continue;
      }
      const isLastOld = line.kind !== 'added' && index === lastOld;
      const isLastNew = line.kind !== 'removed' && index === lastNew;
      if (!isLastOld && !isLastNew) {
        return true;
      }
    }
  }
  return false;
}

function canStageFile(file: DiffFile, files: readonly FileChange[]): boolean {
  if (
    file.binary ||
    file.placeholder !== undefined ||
    file.link !== undefined ||
    file.submodule === true
  ) {
    return false;
  }
  if (
    file.encodings !== undefined &&
    (isUtf16(file.encodings.old) ||
      isUtf16(file.encodings.new) ||
      file.encodings.old !== file.encodings.new)
  ) {
    return false;
  }
  if (hasBareCarriageReturnSplit(file)) {
    return false;
  }
  const change = files.find((each) => each.path === file.path);
  return change?.conflict !== true && change?.link !== true;
}

function collectRowChanges(
  row: DiffRow,
  removed: Set<number>,
  added: Set<number>,
): void {
  if (row.kind === 'line') {
    if (row.line.kind === 'removed' && row.line.oldNumber !== undefined) {
      removed.add(row.line.oldNumber);
    } else if (row.line.kind === 'added' && row.line.newNumber !== undefined) {
      added.add(row.line.newNumber);
    }
    return;
  }
  if (row.kind === 'split') {
    if (
      row.left?.line.kind === 'removed' &&
      row.left.line.oldNumber !== undefined
    ) {
      removed.add(row.left.line.oldNumber);
    }
    if (
      row.right?.line.kind === 'added' &&
      row.right.line.newNumber !== undefined
    ) {
      added.add(row.right.line.newNumber);
    }
  }
}

function linesInRange(
  rows: readonly DiffRow[],
  fileIndex: number,
  from: number,
  to: number,
): PickedLines {
  const removed = new Set<number>();
  const added = new Set<number>();
  const start = Math.max(0, from);
  const end = Math.min(rows.length - 1, to);
  for (let index = start; index <= end; index++) {
    const row = rows[index];
    if (
      row !== undefined &&
      (row.kind === 'line' || row.kind === 'split') &&
      row.file === fileIndex
    ) {
      collectRowChanges(row, removed, added);
    }
  }
  return {
    removed: [...removed].toSorted((one, other) => one - other),
    added: [...added].toSorted((one, other) => one - other),
  };
}

const isNonEmpty = (picked: PickedLines): boolean =>
  picked.removed.length > 0 || picked.added.length > 0;

function isFileDiffRow(row: DiffRow | undefined, fileIndex: number): boolean {
  return (
    row !== undefined &&
    (row.kind === 'line' || row.kind === 'split' || row.kind === 'hunk') &&
    row.file === fileIndex
  );
}

function hunkRangeAt(
  rows: readonly DiffRow[],
  fileIndex: number,
  rowIndex: number,
  entire: boolean,
): { readonly start: number; readonly end: number } | undefined {
  let fileStart = rowIndex;
  while (fileStart > 0 && isFileDiffRow(rows[fileStart - 1], fileIndex)) {
    fileStart--;
  }
  let fileEnd = rowIndex;
  while (
    fileEnd + 1 < rows.length &&
    isFileDiffRow(rows[fileEnd + 1], fileIndex)
  ) {
    fileEnd++;
  }
  if (!entire) {
    let start = rowIndex;
    while (start > fileStart && rows[start - 1]?.kind !== 'hunk') {
      start--;
    }
    let end = rowIndex;
    while (end < fileEnd && rows[end + 1]?.kind !== 'hunk') {
      end++;
    }
    return { start, end };
  }
  const spans: { start: number; end: number }[] = [];
  for (let index = fileStart; index <= fileEnd; index++) {
    if (!isChange(rows[index])) {
      continue;
    }
    const start = Math.max(fileStart, index - entireHunkContext);
    const end = Math.min(fileEnd, index + entireHunkContext);
    const last = spans.at(-1);
    if (last !== undefined && start <= last.end + 1) {
      last.end = Math.max(last.end, end);
    } else {
      spans.push({ start, end });
    }
  }
  return spans.find((span) => rowIndex >= span.start && rowIndex <= span.end);
}

export function diffStagingItems(
  hit: DiffContextHit,
  context: DiffStagingContext,
): ContextMenuItem[] | undefined {
  const { hash, area, entire, files, stageLines, askDiscard } = context;
  if (
    hash !== workingTreeHash ||
    area === undefined ||
    (hit.row.kind !== 'line' && hit.row.kind !== 'split')
  ) {
    return undefined;
  }
  const fileIndex = hit.row.file;
  const file = hit.files[fileIndex];
  if (file === undefined || !canStageFile(file, files)) {
    return undefined;
  }
  const unstaging = area === 'staged';
  const blobs = {
    ...(file.blobs?.old === undefined ? {} : { oldBlob: file.blobs.old }),
    ...(file.blobs?.new === undefined ? {} : { newBlob: file.blobs.new }),
  };
  const apply = (picked: PickedLines) =>
    stageLines({
      path: file.path,
      area,
      removed: picked.removed,
      added: picked.added,
      ...blobs,
    });
  const discard = (label: 'line' | 'selection' | 'hunk', picked: PickedLines) =>
    askDiscard({
      kind: 'lines',
      label,
      path: file.path,
      removed: picked.removed,
      added: picked.added,
      ...blobs,
    });

  const stageItems: ContextMenuItem[] = [];
  const discardItems: ContextMenuItem[] = [];
  const insideSelection =
    hit.selection !== undefined &&
    hit.rowIndex >= hit.selection.firstRow &&
    hit.rowIndex <= hit.selection.lastRow;
  if (insideSelection && hit.selection !== undefined) {
    const selected = linesInRange(
      hit.rows,
      fileIndex,
      hit.selection.firstRow,
      hit.selection.lastRow,
    );
    if (isNonEmpty(selected)) {
      stageItems.push({
        label: unstaging
          ? strings.diff.unstageSelection
          : strings.diff.stageSelection,
        onClick: () => apply(selected),
      });
      if (!unstaging) {
        discardItems.push({
          label: strings.diff.discardSelection,
          onClick: () => discard('selection', selected),
        });
      }
    }
  } else {
    const line = linesInRange(hit.rows, fileIndex, hit.rowIndex, hit.rowIndex);
    if (isNonEmpty(line)) {
      stageItems.push({
        label: unstaging ? strings.diff.unstageLine : strings.diff.stageLine,
        onClick: () => apply(line),
      });
      if (!unstaging) {
        discardItems.push({
          label: strings.diff.discardLine,
          onClick: () => discard('line', line),
        });
      }
    }
  }
  const hunkRange = hunkRangeAt(hit.rows, fileIndex, hit.rowIndex, entire);
  if (hunkRange !== undefined) {
    const hunk = linesInRange(
      hit.rows,
      fileIndex,
      hunkRange.start,
      hunkRange.end,
    );
    if (isNonEmpty(hunk)) {
      stageItems.push({
        label: unstaging ? strings.diff.unstageHunk : strings.diff.stageHunk,
        onClick: () => apply(hunk),
      });
      if (!unstaging) {
        discardItems.push({
          label: strings.diff.discardHunk,
          onClick: () => discard('hunk', hunk),
        });
      }
    }
  }
  if (stageItems.length === 0) {
    return undefined;
  }
  return discardItems.length > 0
    ? [...stageItems, { separator: true }, ...discardItems]
    : stageItems;
}
