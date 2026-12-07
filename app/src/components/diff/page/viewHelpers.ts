import type { Virtualizer } from '@tanstack/react-virtual';
import { useMemo, type RefObject } from 'react';
import type { Sentence } from '../../../lib/shared/sentences';
import { copiesIn } from '../../../lib/shared/textMatches';
import type { FindRange } from './find';
import type { LinePlace } from './finding';
import type { TabSizeOf } from './fileWidths';
import type { DiffFile } from './diff';
import {
  fileNotes,
  wholeNotes,
  type FileHeaderRow,
  type WholeFile,
} from './rows';

export function useCopyFinder(
  copy: string | undefined,
  marking: boolean,
): ((text: string) => readonly FindRange[]) | undefined {
  return useMemo(() => {
    if (copy === undefined || !marking) {
      return undefined;
    }
    const known = new Map<string, readonly FindRange[]>();
    return (text: string) => {
      const kept = known.get(text);
      if (kept !== undefined) {
        return kept;
      }
      const found = copiesIn(text, copy, false);
      known.set(text, found);
      return found;
    };
  }, [copy, marking]);
}

export function useTabSizeOf(
  tabSizeOfPath: ((path: string) => number | undefined) | undefined,
  files: readonly DiffFile[],
  whole: WholeFile | undefined,
): TabSizeOf | undefined {
  return useMemo<TabSizeOf | undefined>(
    () =>
      tabSizeOfPath &&
      ((file) => {
        const path =
          whole !== undefined && file === 0 ? whole.path : files[file]?.path;
        return path === undefined ? undefined : tabSizeOfPath(path);
      }),
    [tabSizeOfPath, files, whole],
  );
}

export function topLineOf(
  virtualizer: Virtualizer<HTMLDivElement, Element>,
  keys: readonly (readonly string[])[],
  list: RefObject<HTMLDivElement | null>,
): LinePlace | undefined {
  const first = virtualizer.getVirtualItemForOffset(
    list.current?.scrollTop ?? 0,
  );
  for (let at = first?.index ?? keys.length; at < keys.length; at++) {
    const [key] = keys[at] ?? [];
    if (key !== undefined) {
      const [file = 0, line = 0] = key.split(':').map(Number);
      return { file, line };
    }
  }
  return undefined;
}

export function headerNotesOf(
  row: FileHeaderRow,
  files: readonly DiffFile[],
  whole: WholeFile | undefined,
  note: string | undefined,
  readAs: string | undefined,
): Sentence[] {
  return [
    ...(whole
      ? wholeNotes(whole)
      : files[row.file] === undefined
        ? note === undefined
          ? []
          : [note]
        : fileNotes(files[row.file])),
    ...(readAs === undefined ? [] : [readAs]),
  ];
}
