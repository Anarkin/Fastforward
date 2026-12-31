import { useEffect, useEffectEvent, useState } from 'react';
import type { Box } from '../../../lib/shared/geometry';
import { type TipProps } from '../../../lib/page/tips';
import { type GraphRow } from '../shared/protocol';
import { isCompareClick } from './commitListItems';
import { clickOf, hitAt, hitKey, type RowHit } from './commitHits';
import { useOpenMenu } from './menus';
import { useGitActions } from './store';
import { boxOf, menuOf, tipOf } from './commitTips';

export interface Tipped {
  readonly key: string;
  readonly box: Box;
  readonly said: TipProps;
}

function sameTipped(
  one: Tipped | undefined,
  other: Tipped | undefined,
): boolean {
  if (one === other) {
    return true;
  }
  if (one === undefined || other === undefined) {
    return false;
  }
  return (
    one.key === other.key &&
    one.box.left === other.box.left &&
    one.box.top === other.box.top &&
    one.box.width === other.box.width &&
    one.box.height === other.box.height &&
    one.said['data-tip'] === other.said['data-tip'] &&
    one.said['data-tip-said'] === other.said['data-tip-said'] &&
    one.said['data-tip-at'] === other.said['data-tip-at'] &&
    one.said['data-tip-cut'] === other.said['data-tip-cut'] &&
    one.said['data-tip-rows'] === other.said['data-tip-rows']
  );
}

export function useCommitPointer({
  list,
  spacer,
  hits,
  hashOf,
  graphOf,
  stashes,
  resetKey,
}: {
  list: React.RefObject<HTMLElement | null>;
  spacer: React.RefObject<HTMLElement | null>;
  hits: { current: readonly RowHit[] };
  hashOf: (index: number) => string | undefined;
  graphOf: (index: number) => GraphRow | undefined;
  stashes: ReadonlySet<string>;
  resetKey?: string;
}) {
  const openMenu = useOpenMenu();
  const { selectCommit, compareCommit, toggleMerge } = useGitActions();
  const [tipped, setTipped] = useState<{
    readonly resetKey: string | undefined;
    readonly tip: Tipped;
  }>();
  const activeTip =
    tipped !== undefined && tipped.resetKey === resetKey
      ? tipped.tip
      : undefined;
  const clearTip = useEffectEvent(() => setTipped(undefined));

  const hitOf = (event: { clientX: number; clientY: number }) => {
    const box = spacer.current?.getBoundingClientRect();
    return box === undefined
      ? undefined
      : hitAt(hits.current, event.clientX - box.left, event.clientY - box.top);
  };

  const moved = useEffectEvent((event: PointerEvent) => {
    const hit = hitOf(event);
    const key = hitKey(hit);
    const next: Tipped | undefined =
      hit === undefined || key === undefined
        ? undefined
        : {
            key,
            box: boxOf(hit),
            said: tipOf(hit, hashOf(hit.row.index), graphOf(hit.row.index)),
          };
    setTipped((shown) => {
      const current =
        shown !== undefined && shown.resetKey === resetKey
          ? shown.tip
          : undefined;
      if (sameTipped(current, next)) {
        return shown;
      }
      return next === undefined ? undefined : { resetKey, tip: next };
    });
  });

  useEffect(() => {
    const element = list.current;
    if (element === null) {
      return undefined;
    }
    const left = () => clearTip();
    element.addEventListener('pointermove', moved);
    element.addEventListener('pointerleave', left);
    element.addEventListener('scroll', left);
    const resized =
      typeof ResizeObserver === 'undefined'
        ? undefined
        : new ResizeObserver(left);
    resized?.observe(element);
    return () => {
      element.removeEventListener('pointermove', moved);
      element.removeEventListener('pointerleave', left);
      element.removeEventListener('scroll', left);
      resized?.disconnect();
    };
  }, [list]);

  const onClick = (event: React.MouseEvent) => {
    const hit = hitOf(event);
    const clicked = clickOf(
      hit,
      hit && hashOf(hit.row.index),
      isCompareClick(event),
    );
    if (clicked?.kind === 'merge') {
      setTipped(undefined);
      toggleMerge(clicked.hash);
    } else if (clicked?.kind === 'compare') {
      compareCommit(clicked.hash);
    } else if (clicked?.kind === 'select') {
      selectCommit(clicked.hash);
    }
  };

  const onContextMenu = (event: React.MouseEvent): boolean => {
    const hit = hitOf(event);
    const target = menuOf(hit, hit && hashOf(hit.row.index), stashes);
    if (target !== undefined) {
      openMenu(event, target);
    }
    return target !== undefined;
  };

  return {
    onClick,
    onContextMenu,
    tipped: activeTip,
  };
}
