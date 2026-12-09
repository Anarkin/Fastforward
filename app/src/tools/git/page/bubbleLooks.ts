import type { BookmarkRef, RefInfo, Tracking } from '../shared/protocol';
import { shortHash } from '../../../lib/shared/hashes';
import { strings } from '../../../lib/shared/strings';
import { inPairs } from './bubbleOrder';

export type CountKey = 'pull' | 'push';

export interface CountLook {
  readonly key: CountKey;
  readonly count: number;
}

export interface BubbleLook {
  readonly kind: string;
  readonly text: string;
  readonly counts: readonly CountLook[];
}

export interface CommitSurroundings {
  readonly head: string | undefined;
  readonly refsByCommit: ReadonlyMap<string, readonly RefInfo[]>;
  readonly stashCommits: ReadonlySet<string>;
  readonly bookmarked: ReadonlySet<string>;
  readonly detached: string | undefined;
}

export type Bubble =
  | { readonly type: 'head' }
  | { readonly type: 'ref'; readonly ref: RefInfo }
  | { readonly type: 'bookmark' }
  | { readonly type: 'stash' };

const noRefs: readonly RefInfo[] = [];

export function isCheckedOut(
  ref: BookmarkRef,
  head: string | undefined,
): boolean {
  return ref.kind === 'branch' && ref.name === head;
}

export function trackingCounts(
  ref: BookmarkRef,
  tracking: Tracking | undefined,
): CountLook[] {
  if (ref.kind !== 'branch' || tracking === undefined || 'gone' in tracking) {
    return [];
  }
  return [
    ...(tracking.behind > 0
      ? [{ key: 'pull' as const, count: tracking.behind }]
      : []),
    ...(tracking.ahead > 0
      ? [{ key: 'push' as const, count: tracking.ahead }]
      : []),
  ];
}

export function bubblesOn(
  hash: string,
  around: Pick<
    CommitSurroundings,
    'refsByCommit' | 'stashCommits' | 'bookmarked' | 'detached'
  >,
): Bubble[] {
  const detached = around.detached === hash;
  return [
    ...(detached ? [{ type: 'head' } as const] : []),
    ...inPairs(around.refsByCommit.get(hash) ?? noRefs).map(
      (ref) => ({ type: 'ref', ref }) as const,
    ),
    ...(around.bookmarked.has(hash) && !detached
      ? [{ type: 'bookmark' } as const]
      : []),
    ...(around.stashCommits.has(hash) ? [{ type: 'stash' } as const] : []),
  ];
}

export function lookOf(bubble: Bubble, hash: string): BubbleLook {
  if (bubble.type === 'head') {
    return {
      kind: 'head',
      text: strings.commits.head(shortHash(hash)),
      counts: [],
    };
  }
  if (bubble.type === 'ref') {
    return {
      kind: bubble.ref.kind,
      text: bubble.ref.name,
      counts: trackingCounts(bubble.ref, bubble.ref.tracking),
    };
  }
  return bubble.type === 'bookmark'
    ? { kind: 'hash', text: shortHash(hash), counts: [] }
    : { kind: 'stash', text: strings.commits.stash, counts: [] };
}

export function lookKey(look: BubbleLook): string {
  return [
    look.kind,
    look.text,
    ...look.counts.map((entry) => `${entry.key}${entry.count}`),
  ].join('\n');
}

export function shapeKey(look: BubbleLook): string {
  return [
    look.kind,
    ...look.counts.map((entry) => `${entry.key}${String(entry.count).length}`),
  ].join('\n');
}

export function looksOn(
  hash: string,
  around: CommitSurroundings,
): BubbleLook[] {
  return bubblesOn(hash, around).map((bubble) => lookOf(bubble, hash));
}
