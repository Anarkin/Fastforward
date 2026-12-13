import type { ChangeSet, ChangeSpec, Text } from '@codemirror/state';

export interface SavingRules {
  readonly trimTrailingWhitespace: boolean;
  readonly insertFinalNewline: boolean;
}

export const noSavingRules: SavingRules = {
  trimTrailingWhitespace: false,
  insertFinalNewline: false,
};

const trailingSpace = /[ \t]+$/;

function editedLines(doc: Text, since: ChangeSet): Set<number> {
  const lines = new Set<number>();
  since.iterChangedRanges((_fromA, _toA, fromB, toB) => {
    const ended = doc.lineAt(toB);
    const last =
      ended.from === toB && fromB < toB && doc.lineAt(fromB).from === fromB
        ? ended.number - 1
        : ended.number;
    for (let line = doc.lineAt(fromB).number; line <= last; line++) {
      lines.add(line);
    }
  });
  return lines;
}

export function savingFixChanges(
  doc: Text,
  since: ChangeSet,
  rules: SavingRules,
): ChangeSpec[] {
  if (!rules.trimTrailingWhitespace && !rules.insertFinalNewline) {
    return [];
  }
  const lines = editedLines(doc, since);
  const changes: ChangeSpec[] = [];
  if (rules.trimTrailingWhitespace) {
    for (const number of lines) {
      const line = doc.line(number);
      const trailing = trailingSpace.exec(line.text);
      if (trailing !== null) {
        changes.push({ from: line.to - trailing[0].length, to: line.to });
      }
    }
  }
  const last = doc.line(doc.lines);
  const lastKept =
    rules.trimTrailingWhitespace && lines.has(last.number)
      ? last.text.replace(trailingSpace, '').length
      : last.length;
  if (rules.insertFinalNewline && lastKept > 0 && lines.has(last.number)) {
    changes.push({ from: last.to, insert: '\n' });
  }
  return changes;
}
