import type { CheckoutTarget, RefInfo, BookmarkRef } from '../shared/protocol';
import { findRef, localBranchOf } from '../shared/refNames';

export interface CheckoutOption {
  readonly target: CheckoutTarget;
  readonly disabled: boolean;
}

export function checkoutRef(
  ref: BookmarkRef,
  refs: readonly RefInfo[],
  head: string | undefined,
  detachedHead: string | undefined,
): CheckoutOption {
  if (ref.kind === 'remote-tag') {
    const commit = findRef(refs, ref)?.commit;
    return {
      target: { kind: 'commit', hash: commit ?? '' },
      disabled: commit === undefined || commit === detachedHead,
    };
  }
  return {
    target: { kind: ref.kind, name: ref.name },
    disabled: cannotCheckOut(ref, refs, head, detachedHead),
  };
}

function cannotCheckOut(
  ref: BookmarkRef,
  refs: readonly RefInfo[],
  head: string | undefined,
  detachedHead: string | undefined,
): boolean {
  const found = findRef(refs, ref);
  if (!found) {
    return true;
  }
  if (ref.kind === 'branch') {
    return ref.name === head;
  }
  if (ref.kind === 'tag') {
    return found.commit === detachedHead;
  }
  const local = localBranchOf(refs, ref.name);
  const localRef = findRef(refs, { kind: 'branch', name: local });
  return local === head && localRef?.commit === found.commit;
}

export function checkoutCommit(
  hash: string,
  detachedHead: string | undefined,
): CheckoutOption {
  return {
    target: { kind: 'commit', hash },
    disabled: detachedHead === hash,
  };
}
