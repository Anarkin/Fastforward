import { packedPart, partLines, type CodePart } from './parts';
import type { SyntaxRange } from './engine';

export interface LineEdit {
  readonly from: number;
  readonly removed: number;
  readonly added: number;
}

function lineAfter(line: number, edit: LineEdit): number | undefined {
  if (line < edit.from) {
    return line;
  }
  return line < edit.from + edit.removed
    ? undefined
    : line - edit.removed + edit.added;
}

export function partsAfter(
  part: CodePart,
  edits: readonly LineEdit[],
): CodePart[] {
  if (edits.length === 0) {
    return [part];
  }
  const runs: { from: number; lines: (readonly SyntaxRange[])[] }[] = [];
  for (const [index, ranges] of partLines(part).entries()) {
    let line: number | undefined = part.from + index;
    for (const edit of edits) {
      line = lineAfter(line, edit);
      if (line === undefined) {
        break;
      }
    }
    if (line === undefined) {
      continue;
    }
    const run = runs.at(-1);
    if (run !== undefined && run.from + run.lines.length === line) {
      run.lines.push(ranges);
    } else {
      runs.push({ from: line, lines: [ranges] });
    }
  }
  return runs.map((run, index) =>
    packedPart(run.lines, run.from, part.done && index === runs.length - 1),
  );
}
