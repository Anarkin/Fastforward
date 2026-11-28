import type { Hit } from './commitHits';

export type BubbleAct =
  | { readonly kind: 'pull' | 'push' }
  | {
      readonly kind: 'pushTag' | 'pullBranch' | 'pushBranch';
      readonly name: string;
    };

export function bubbleAct(
  hit: Extract<Hit, { kind: 'action' }>,
): BubbleAct | undefined {
  const { look, checkedOut, running } = hit.bubble.bubble;
  const { key } = hit.action;
  if (running.includes(key)) {
    return undefined;
  }
  if (look.kind === 'tag') {
    return { kind: 'pushTag', name: look.text };
  }
  if (checkedOut) {
    return { kind: key === 'pull' ? 'pull' : 'push' };
  }
  return {
    kind: key === 'pull' ? 'pullBranch' : 'pushBranch',
    name: look.text,
  };
}
