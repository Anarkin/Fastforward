import type { DiffFile } from './diff';
import { textKey, type LoadedText } from './sideTexts';
import { lineKey, wholeLines } from './lines';
import { languageOf } from '../../../lib/page/languages';
import type { SyntaxSource } from '../../syntax/page/colorer';
import type { WholeFile } from './rows';

type Side = 'old' | 'new';

const sides = ['old', 'new'] as const;

function sideLines(file: DiffFile, side: Side) {
  return file.hunks
    .flatMap((hunk) => hunk.lines)
    .map((line, index) => ({
      line,
      index,
      number: side === 'old' ? line.oldNumber : line.newNumber,
      owned:
        line.kind === (side === 'old' ? 'removed' : 'added') ||
        (line.kind === 'context' && side === 'new'),
    }))
    .filter(
      (shown): shown is typeof shown & { number: number } =>
        shown.number !== undefined,
    );
}

const maxSourceLines = 5000;

const maxTextLines = 20_000;

interface SidePlan {
  readonly file: DiffFile;
  readonly fileIndex: number;
  readonly language: string;
  readonly side: Side;
  readonly shown: ReturnType<typeof sideLines>;
  readonly wholeText: boolean;
}

export function sidePlans(
  files: readonly DiffFile[],
  open: ReadonlySet<number> | undefined,
  chosen: string | undefined,
): SidePlan[] {
  let used = 0;
  return files.flatMap((file, fileIndex) => {
    const language = chosen ?? languageOf(file.path);
    if (
      !language ||
      file.binary ||
      file.placeholder ||
      (open && !open.has(fileIndex))
    ) {
      return [];
    }
    return sides.flatMap((side) => {
      const shown = sideLines(file, side);
      if (!shown.some(({ owned }) => owned)) {
        return [];
      }
      const last = shown.at(-1)?.number ?? 0;
      const gap = last !== shown.length;
      const wholeText =
        used < maxTextLines &&
        !!file.blobs?.[side] &&
        gap &&
        last <= maxSourceLines;
      used += wholeText ? last : Math.min(shown.length, maxSourceLines);
      return [{ file, fileIndex, language, side, shown, wholeText }];
    });
  });
}

interface NumberedSource {
  readonly plan: SidePlan;
  readonly source: SyntaxSource;
  readonly numbers: readonly number[];
}

function sideSource(plan: SidePlan, text: string | undefined): NumberedSource {
  const { fileIndex, language, shown, wholeText } = plan;
  const keyOf = ({ owned, index }: (typeof shown)[number]) =>
    owned ? lineKey(fileIndex, index) : undefined;
  const lines = wholeText ? text?.split(/\r\n|\r|\n/) : undefined;
  const sameLine = (
    loaded: string | undefined,
    { line }: (typeof shown)[number],
  ) => {
    if (loaded === undefined) {
      return false;
    }
    const shownText = line.text.replace(/\r$/, '');
    return (
      loaded === shownText ||
      (plan.side === 'old' &&
        line.kind === 'context' &&
        loaded.replace(/\s+/g, '') === shownText.replace(/\s+/g, ''))
    );
  };
  if (
    lines === undefined ||
    shown.some((entry) => !sameLine(lines[entry.number - 1], entry))
  ) {
    const kept = shown.slice(0, maxSourceLines);
    const asInBlob = kept.every(
      ({ line, number }, index) =>
        number === index + 1 &&
        (plan.side === 'new' || line.kind !== 'context'),
    );
    return {
      plan,
      source: {
        language,
        lines: kept.map(({ line }) => line.text),
        keys: kept.map(keyOf),
        ...(asInBlob && { entire: true }),
      },
      numbers: kept.map(({ number }) => number),
    };
  }
  const keys: (string | undefined)[] = [];
  for (const line of shown) {
    keys[line.number - 1] = keyOf(line);
  }
  return {
    plan,
    source: {
      language,
      lines: lines.slice(0, keys.length),
      keys,
      entire: true,
    },
    numbers: Array.from({ length: keys.length }, (_, index) => index + 1),
  };
}

interface UnchangedRun {
  readonly newStart: number;
  readonly length: number;
  readonly oldStart: number;
}

function unchangedRunsOf(file: DiffFile): {
  readonly runs: readonly UnchangedRun[];
  readonly ordered: boolean;
} {
  const runs: UnchangedRun[] = [];
  let ordered = true;
  let oldNumber = 1;
  let newNumber = 1;
  const record = (newStart: number, oldStart: number, length: number) => {
    const previous = runs.at(-1);
    if (previous !== undefined) {
      const previousNewEnd = previous.newStart + previous.length;
      if (
        previousNewEnd === newStart &&
        previous.oldStart + previous.length === oldStart
      ) {
        runs[runs.length - 1] = {
          newStart: previous.newStart,
          length: previous.length + length,
          oldStart: previous.oldStart,
        };
        return;
      }
      if (newStart < previousNewEnd) {
        ordered = false;
      }
    }
    runs.push({ newStart, length, oldStart });
  };
  for (const hunk of file.hunks) {
    for (const line of hunk.lines) {
      const gap =
        line.oldNumber === undefined
          ? (line.newNumber ?? newNumber) - newNumber
          : line.oldNumber - oldNumber;
      if (gap > 0) {
        record(newNumber, oldNumber, gap);
      }
      oldNumber += gap;
      newNumber += gap;
      if (line.oldNumber !== undefined && line.newNumber !== undefined) {
        record(line.newNumber, line.oldNumber, 1);
      }
      oldNumber = (line.oldNumber ?? oldNumber - 1) + 1;
      newNumber = (line.newNumber ?? newNumber - 1) + 1;
    }
  }
  return { runs, ordered };
}

function oldNumberFor(
  runs: readonly UnchangedRun[],
  ordered: boolean,
  newNumber: number,
): number | undefined {
  if (!ordered) {
    for (let index = runs.length - 1; index >= 0; index -= 1) {
      const run = runs[index];
      if (newNumber >= run.newStart && newNumber < run.newStart + run.length) {
        return run.oldStart + (newNumber - run.newStart);
      }
    }
    return undefined;
  }
  let low = 0;
  let high = runs.length - 1;
  while (low <= high) {
    const middle = (low + high) >>> 1;
    const run = runs[middle];
    if (newNumber < run.newStart) {
      high = middle - 1;
    } else if (newNumber >= run.newStart + run.length) {
      low = middle + 1;
    } else {
      return run.oldStart + (newNumber - run.newStart);
    }
  }
  return undefined;
}

function twinned(numbered: readonly NumberedSource[]): SyntaxSource[] {
  return numbered.map(({ plan, source, numbers }, index) => {
    const old = index === 0 ? undefined : numbered[index - 1];
    if (
      old === undefined ||
      plan.side !== 'new' ||
      old.plan.side !== 'old' ||
      old.plan.file !== plan.file
    ) {
      return source;
    }
    const { runs, ordered } = unchangedRunsOf(plan.file);
    const oldIndexes = new Map(
      old.numbers.map((number, line) => [number, line]),
    );
    return {
      ...source,
      twin: {
        source: index - 1,
        lines: numbers.map((number) => {
          const oldNumber = oldNumberFor(runs, ordered, number);
          return oldNumber === undefined
            ? undefined
            : oldIndexes.get(oldNumber);
        }),
      },
    };
  });
}

interface PlannedSource {
  readonly source: SyntaxSource;
  readonly blob?: string;
}

export function plannedSources(
  files: readonly DiffFile[],
  whole: WholeFile | undefined,
  texts: ReadonlyMap<string, LoadedText>,
  open: ReadonlySet<number> | undefined,
  chosen: string | undefined,
): PlannedSource[] {
  if (whole) {
    const language = chosen ?? languageOf(whole.path);
    const lines = wholeLines(whole).slice(0, maxSourceLines);
    return language
      ? [
          {
            source: {
              language,
              lines,
              keys: lines.map((_, index) => lineKey(0, index)),
            },
          },
        ]
      : [];
  }
  const numbered = sidePlans(files, open, chosen).flatMap((plan) => {
    const loaded = texts.get(textKey(plan.file.path, plan.side));
    const awaited =
      plan.wholeText &&
      loaded !== undefined &&
      loaded.blob !== plan.file.blobs?.[plan.side];
    return awaited ? [] : [sideSource(plan, loaded?.text)];
  });
  return twinned(numbered).map((source, index) => {
    const { plan } = numbered[index];
    const blob = plan.file.blobs?.[plan.side];
    return source.entire && blob !== undefined ? { source, blob } : { source };
  });
}

export function syntaxSources(
  files: readonly DiffFile[],
  whole: WholeFile | undefined,
  texts: ReadonlyMap<string, LoadedText> = new Map(),
  open?: ReadonlySet<number>,
  chosen?: string,
): SyntaxSource[] {
  return plannedSources(files, whole, texts, open, chosen).map(
    ({ source }) => source,
  );
}
