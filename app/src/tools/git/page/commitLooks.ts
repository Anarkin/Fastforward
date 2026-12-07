import { formatDate } from '../../../lib/page/dates';
import { filterRanges, type Filter } from '../../../lib/shared/filter';
import { strings } from '../../../lib/shared/strings';
import type { FindRange } from '../../../lib/shared/textMatches';
import { workingTreeHash } from '../shared/protocol';
import {
  looksOn,
  shapeKey,
  type ActionKey,
  type BubbleLook,
  type CommitSurroundings,
} from './bubbleLooks';
import type { CommitHistory } from './commitHistory';
import type { ShownBubble } from './commitHits';
import { selectionClasses } from './commitListItems';
import type { CrowdLayout } from './crowdLayout';

export type RowLook =
  | {
      readonly kind: 'commit';
      readonly subject: string;
      readonly author: string;
      readonly date: string;
      readonly checkedOut: boolean;
      readonly selected: boolean;
      readonly compareFrom: boolean;
      readonly bubbles: readonly ShownBubble[];
      readonly lines: readonly number[] | undefined;
      readonly marks?: {
        readonly subject: readonly FindRange[];
        readonly author: readonly FindRange[];
      };
    }
  | {
      readonly kind: 'workingTree';
      readonly text: string;
      readonly empty: boolean;
      readonly selected: boolean;
      readonly compareFrom: boolean;
    }
  | { readonly kind: 'placeholder' };

export interface KeptLooks {
  readonly parts: readonly unknown[];
  readonly looks: Map<number, RowLook>;
  readonly before: ReadonlyMap<number, RowLook>;
}

const noLooks: ReadonlyMap<number, RowLook> = new Map();

export function keptLooksOf(
  kept: KeptLooks | undefined,
  parts: readonly unknown[],
): KeptLooks {
  if (
    kept !== undefined &&
    kept.parts.length === parts.length &&
    kept.parts.every((part, at) => part === parts[at])
  ) {
    return kept;
  }
  return { parts, looks: new Map(), before: kept?.looks ?? noLooks };
}

export function lookIn(
  kept: KeptLooks,
  index: number,
  fresh: (index: number) => RowLook | undefined,
): RowLook | undefined {
  const known = kept.looks.get(index);
  if (known !== undefined) {
    return known;
  }
  const look = fresh(index);
  if (look === undefined) {
    return undefined;
  }
  const before = kept.before.get(index);
  const shown =
    before !== undefined && JSON.stringify(before) === JSON.stringify(look)
      ? before
      : look;
  kept.looks.set(index, shown);
  return shown;
}

export function keptIn(
  kept: { current: KeptLooks | undefined },
  parts: readonly unknown[],
): KeptLooks {
  kept.current = keptLooksOf(kept.current, parts);
  return kept.current;
}

export function bubbleShapesOf(
  looks: readonly (RowLook | undefined)[],
): Map<string, BubbleLook> {
  const shapes = new Map<string, BubbleLook>();
  for (const look of looks) {
    if (look?.kind === 'commit') {
      for (const { look: bubble } of look.bubbles) {
        const key = shapeKey(bubble);
        if (!shapes.has(key)) {
          shapes.set(key, { ...bubble, text: '' });
        }
      }
    }
  }
  return shapes;
}

export interface RowLookContext {
  readonly hasWorkingTree: boolean;
  readonly workingTree: number | undefined;
  readonly history: CommitHistory | undefined;
  readonly offset: number;
  readonly selected: string | undefined;
  readonly headCommit: string | undefined;
  readonly around: CommitSurroundings;
  readonly bubbleRows: CrowdLayout;
  readonly words: Filter | undefined;
  readonly dateFormat: Parameters<typeof formatDate>[1];
  readonly pulling: boolean;
  readonly pushing: boolean;
  readonly pullingBranch: readonly string[];
  readonly pushingBranch: readonly string[];
  readonly pushingTag: readonly string[];
}

export function freshRowLook(
  index: number,
  {
    hasWorkingTree,
    workingTree,
    history,
    offset,
    selected,
    headCommit,
    around,
    bubbleRows,
    words,
    dateFormat,
    pulling,
    pushing,
    pullingBranch,
    pushingBranch,
    pushingTag,
  }: RowLookContext,
): RowLook | undefined {
  if (hasWorkingTree && index === 0) {
    const sides = selectionClasses(workingTreeHash, selected);
    return {
      kind: 'workingTree',
      text: strings.commits.uncommittedChanges(workingTree ?? 0),
      empty: workingTree === 0,
      selected: sides.includes('selected'),
      compareFrom: sides.includes('compare-from'),
    };
  }
  const commit = history?.at(index - offset);
  if (!commit) {
    return { kind: 'placeholder' };
  }
  const sides = selectionClasses(commit.hash, selected);
  return {
    kind: 'commit',
    bubbles: looksOn(commit.hash, around).map((bubble) => {
      const checkedOut =
        bubble.kind === 'head' ||
        (bubble.kind === 'branch' && bubble.text === around.head);
      const running: ActionKey[] =
        bubble.kind === 'tag'
          ? pushingTag.includes(bubble.text)
            ? ['push']
            : []
          : bubble.kind === 'branch'
            ? [
                ...((checkedOut ? pulling : pullingBranch.includes(bubble.text))
                  ? (['pull'] as const)
                  : []),
                ...((checkedOut ? pushing : pushingBranch.includes(bubble.text))
                  ? (['push'] as const)
                  : []),
              ]
            : [];
      return { look: bubble, checkedOut, running };
    }),
    lines: bubbleRows.get(index - offset),
    ...(words !== undefined && {
      marks: {
        subject: filterRanges(commit.subject, words),
        author: filterRanges(commit.authorName, words),
      },
    }),
    subject: commit.subject,
    author: commit.authorName,
    date: formatDate(commit.commitDate, dateFormat),
    checkedOut: commit.hash === headCommit,
    selected: sides.includes('selected'),
    compareFrom: sides.includes('compare-from'),
  };
}
