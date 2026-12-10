import type { RefObject } from 'react';
import {
  EditorSelection,
  StateEffect,
  StateField,
  type EditorState,
  type Extension,
  type Text,
} from '@codemirror/state';
import type { EditorSurface } from './surface';
import type { SearchOptions } from '../../../lib/shared/searchOptions';
import {
  matchesIn,
  searchPattern,
  validSearch,
  type FindRange,
  firstNotBefore,
} from '../../../lib/shared/textMatches';

export interface FindQuery {
  readonly text: string;
  readonly options: SearchOptions;
}

export interface Found {
  readonly from: number;
  readonly to: number;
}

interface Finding {
  readonly query: FindQuery | undefined;
  readonly found: readonly Found[];
  readonly capped: boolean;
  readonly invalid: boolean;
}

const maxFound = 10_000;

function rangesIn(
  doc: Text,
  { text, options }: FindQuery,
  limit = maxFound + 1,
): FindRange[] {
  if (options.regex) {
    return matchesIn(doc.toString(), text, options, limit);
  }
  const ranges: FindRange[] = [];
  let at = 0;
  for (const line of doc.iterLines()) {
    for (const { start, end } of matchesIn(
      line,
      text,
      options,
      limit - ranges.length,
    )) {
      ranges.push({ start: at + start, end: at + end });
    }
    if (ranges.length >= limit) {
      break;
    }
    at += line.length + 1;
  }
  return ranges;
}

export function foundIn(doc: Text, query: FindQuery): Omit<Finding, 'query'> {
  if (query.text === '' || !validSearch(query.text, query.options)) {
    return { found: [], capped: false, invalid: query.text !== '' };
  }
  const ranges = rangesIn(doc, query);
  return {
    found: ranges
      .slice(0, maxFound)
      .map(({ start, end }) => ({ from: start, to: end })),
    capped: ranges.length > maxFound,
    invalid: false,
  };
}

function stickyOf(query: FindQuery): RegExp | undefined {
  if (!query.options.regex) {
    return undefined;
  }
  const pattern = searchPattern(query.text, query.options);
  return pattern === undefined
    ? undefined
    : new RegExp(pattern.source, `${pattern.flags.replace('g', '')}y`);
}

function expandReplacement(
  matched: RegExpExecArray,
  text: string,
  replacement: string,
): string {
  if (!replacement.includes('$')) {
    return replacement;
  }
  let expanded = '';
  for (let at = 0; at < replacement.length; at++) {
    const char = replacement[at];
    if (char !== '$' || at + 1 >= replacement.length) {
      expanded += char;
      continue;
    }
    const next = replacement[at + 1];
    if (next === '$') {
      expanded += '$';
      at += 1;
    } else if (next === '&') {
      expanded += matched[0];
      at += 1;
    } else if (next === '`') {
      expanded += text.slice(0, matched.index);
      at += 1;
    } else if (next === "'") {
      expanded += text.slice(matched.index + matched[0].length);
      at += 1;
    } else if (next === '<' && matched.groups !== undefined) {
      const close = replacement.indexOf('>', at + 2);
      if (close !== -1) {
        expanded += matched.groups[replacement.slice(at + 2, close)] ?? '';
        at = close;
      } else {
        expanded += '$';
      }
    } else if (next >= '0' && next <= '9') {
      const captureCount = matched.length - 1;
      const two =
        at + 2 < replacement.length &&
        replacement[at + 2] >= '0' &&
        replacement[at + 2] <= '9'
          ? Number(replacement.slice(at + 1, at + 3))
          : 0;
      if (two >= 1 && two <= captureCount) {
        expanded += matched[two] ?? '';
        at += 2;
      } else {
        const one = Number(next);
        if (one >= 1 && one <= captureCount) {
          expanded += matched[one] ?? '';
          at += 1;
        } else {
          expanded += '$';
        }
      }
    } else {
      expanded += '$';
    }
  }
  return expanded;
}

function replaceMatch(
  sticky: RegExp | undefined,
  text: string,
  at: number,
  replacement: string,
): string {
  if (sticky === undefined) {
    return replacement;
  }
  sticky.lastIndex = at;
  const matched = sticky.exec(text);
  return matched === null
    ? replacement
    : expandReplacement(matched, text, replacement);
}

export function replacedText(
  line: string,
  at: number,
  query: FindQuery,
  replacement: string,
): string {
  return replaceMatch(stickyOf(query), line, at, replacement);
}

export const setFind = StateEffect.define<FindQuery | undefined>();

const nothingFound: Finding = {
  query: undefined,
  found: [],
  capped: false,
  invalid: false,
};

const findField = StateField.define<Finding>({
  create: () => nothingFound,
  update(finding, transaction) {
    let { query } = finding;
    for (const effect of transaction.effects) {
      if (effect.is(setFind)) {
        query = effect.value;
      }
    }
    if (query === undefined) {
      return nothingFound;
    }
    return transaction.docChanged || query !== finding.query
      ? { query, ...foundIn(transaction.state.doc, query) }
      : finding;
  },
});

function findingOf(state: EditorState): Finding {
  return state.field(findField, false) ?? nothingFound;
}

export function foundOf(state: EditorState): readonly Found[] {
  return findingOf(state).found;
}

export function findsText(state: EditorState): boolean {
  return (findingOf(state).query?.text ?? '') !== '';
}

function currentOf(state: EditorState): number {
  const { main } = state.selection;
  return findingOf(state).found.findIndex(
    ({ from, to }) => from === main.from && to === main.to,
  );
}

export function currentFound(state: EditorState): Found | undefined {
  return findingOf(state).found[currentOf(state)];
}

export interface FoundMark extends Found {
  readonly current: boolean;
}

const marksOfFound = new WeakMap<
  readonly Found[],
  { readonly current: number; readonly marks: readonly FoundMark[] }
>();

export function findMarks(state: EditorState): readonly FoundMark[] {
  const { found } = findingOf(state);
  const current = currentOf(state);
  const kept = marksOfFound.get(found);
  if (kept?.current === current) {
    return kept.marks;
  }
  const marks = found.map(({ from, to }, index) => ({
    from,
    to,
    current: index === current,
  }));
  marksOfFound.set(found, { current, marks });
  return marks;
}

export const editorFind: Extension = findField;

export function find(view: EditorSurface, query: FindQuery | undefined): void {
  view.dispatch({ effects: setFind.of(query) });
}

export function step(view: EditorSurface, direction: 1 | -1): void {
  const { state } = view;
  const { found } = findingOf(state);
  if (found.length === 0) {
    return;
  }
  const { main } = state.selection;
  const next =
    direction > 0
      ? (found.find(({ from }) => from >= main.to) ?? found[0])
      : (found.findLast(({ to }) => to <= main.from) ?? found.at(-1));
  if (next !== undefined) {
    view.dispatch({
      selection: EditorSelection.single(next.from, next.to),
      scrollIntoView: true,
    });
  }
}

export function findNearest(view: EditorSurface): void {
  const { state } = view;
  const { found } = findingOf(state);
  const { from: at } = state.selection.main;
  const nearest = found[firstNotBefore(found, ({ from }) => from < at)];
  if (nearest !== undefined) {
    view.dispatch({
      selection: EditorSelection.single(nearest.from, nearest.to),
      scrollIntoView: true,
    });
  }
}

export function replace(view: EditorSurface, replacement: string): void {
  const { state } = view;
  if (state.readOnly) {
    return;
  }
  const { query, found } = findingOf(state);
  const current = found[currentOf(state)];
  if (query === undefined || current === undefined) {
    step(view, 1);
    return;
  }
  const sticky = stickyOf(query);
  const inserted =
    sticky === undefined
      ? replacement
      : replaceMatch(sticky, state.doc.toString(), current.from, replacement);
  view.dispatch({
    changes: { from: current.from, to: current.to, insert: inserted },
    selection: EditorSelection.cursor(current.from + inserted.length),
    userEvent: 'input.replace',
  });
  step(view, 1);
}

export function replaceAll(view: EditorSurface, replacement: string): number {
  const { state } = view;
  const { query, found, capped } = findingOf(state);
  if (state.readOnly || query === undefined || found.length === 0) {
    return 0;
  }
  const every = capped
    ? rangesIn(state.doc, query, Infinity).map(({ start, end }) => ({
        from: start,
        to: end,
      }))
    : found;
  const sticky = stickyOf(query);
  const docText = sticky === undefined ? undefined : state.doc.toString();
  view.dispatch({
    changes: every.map(({ from, to }) => ({
      from,
      to,
      insert:
        docText === undefined
          ? replacement
          : replaceMatch(sticky, docText, from, replacement),
    })),
    userEvent: 'input.replace.all',
  });
  return every.length;
}

export interface FindCount {
  readonly current: number;
  readonly matches: number;
  readonly capped: boolean;
  readonly invalid: boolean;
}

export function keptCount(
  before: FindCount | undefined,
  next: FindCount,
): FindCount {
  return before !== undefined &&
    before.current === next.current &&
    before.matches === next.matches &&
    before.capped === next.capped &&
    before.invalid === next.invalid
    ? before
    : next;
}

export function countOf(state: EditorState): FindCount {
  const { found, capped, invalid } = findingOf(state);
  return {
    current: currentOf(state) + 1,
    matches: found.length,
    capped,
    invalid,
  };
}

export interface FindAsk {
  readonly replace: boolean;
  readonly selected: string;
  readonly at: number;
}

export const findAskOf =
  (withReplace: boolean, state: EditorState | undefined) =>
  (was: FindAsk | undefined): FindAsk => ({
    replace: withReplace,
    selected:
      state === undefined
        ? ''
        : state.sliceDoc(state.selection.main.from, state.selection.main.to),
    at: (was?.at ?? 0) + 1,
  });

export interface FindBarControls {
  readonly finding: boolean;
  readonly setFinding: (next: boolean | ((was: boolean) => boolean)) => void;
  readonly replacing: boolean;
  readonly setReplacing: (next: boolean | ((was: boolean) => boolean)) => void;
  readonly query: FindQuery;
  readonly setQuery: (
    next: FindQuery | ((was: FindQuery) => FindQuery),
  ) => void;
  readonly replacement: string;
  readonly setReplacement: (next: string | ((was: string) => string)) => void;
  readonly findInput: RefObject<HTMLInputElement | null>;
}
