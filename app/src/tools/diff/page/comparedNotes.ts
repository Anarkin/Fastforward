import { strings } from '../../../lib/shared/strings';
import type { Sentence } from '../../../lib/shared/sentences';
import { parsePatch } from '../../../components/diff/page/diff';
import { fileNotes } from '../../../components/diff/page/rows';
import type { ComparedSide, CompareView as Compared } from '../shared/protocol';

export function readAsOf(compare: Compared | undefined): string | undefined {
  const encodings = compare?.encodings;
  if (encodings === undefined) {
    return undefined;
  }
  const { short } = strings.encodings;
  const named = (side: ComparedSide) => {
    const name = short[encodings[side] ?? 'utf-8'];
    return compare?.withBom?.includes(side) === true
      ? strings.editor.shortWithBom(name)
      : name;
  };
  return strings.diff.readAs(named('old'), named('new'));
}

export function noteOf(compare: Compared | undefined): string | undefined {
  switch (compare?.same) {
    case 'identical':
      return strings.diff.identical;
    case 'encoding':
      return strings.diff.onlyEncoding;
    case 'whitespace':
      return strings.diff.onlyWhitespace;
    default:
      return undefined;
  }
}

function patchHeader(patch: string): string {
  const hunk = patch.indexOf('\n@@');
  return hunk === -1 ? patch : patch.slice(0, hunk);
}

function patchNotes(compare: Compared): Sentence[] {
  const [file] = parsePatch(patchHeader(compare.patch));
  if (file === undefined) {
    return [];
  }
  const mode =
    file.modeChange &&
    strings.diff.modeChanged(file.modeChange.old, file.modeChange.new);
  return fileNotes(file).filter(
    (note) => note === strings.diff.binary || note === mode,
  );
}

export function comparedNotes(compare: Compared): Sentence[] {
  return [noteOf(compare), readAsOf(compare), ...patchNotes(compare)].filter(
    (note) => note !== undefined,
  );
}
