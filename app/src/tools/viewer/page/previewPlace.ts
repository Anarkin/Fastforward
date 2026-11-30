import { restoreWhen } from '../../../lib/page/restore';

interface PreviewPlace {
  readonly block?: number;
  readonly offset: number;
  readonly share?: number;
}

const blocksOf = (scroller: Element) =>
  scroller.querySelector('.markdown')?.children ?? [];

function gapAbove(
  scroller: Element,
  blocks: ArrayLike<Element>,
  block: number,
) {
  const top = blocks[block]?.getBoundingClientRect().top ?? 0;
  const above =
    blocks[block - 1]?.getBoundingClientRect().bottom ??
    scroller.getBoundingClientRect().top - scroller.scrollTop;
  return top - above;
}

function shareOf(
  scroller: Element,
  blocks: ArrayLike<Element>,
  block: number,
  offset: number,
): number {
  const whole =
    offset < 0
      ? gapAbove(scroller, blocks, block)
      : (blocks[block]?.getBoundingClientRect().height ?? 0);
  return whole > 0 ? offset / whole : 0;
}

export function blockAtTop(scroller: Element): PreviewPlace {
  const top = scroller.getBoundingClientRect().top;
  const blocks = blocksOf(scroller);
  let low = 0;
  let high = blocks.length;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    const bottom = blocks[middle]?.getBoundingClientRect().bottom ?? top;
    if (bottom > top) {
      high = middle;
    } else {
      low = middle + 1;
    }
  }
  const shown = blocks[low];
  if (shown === undefined) {
    return { block: undefined, offset: 0 };
  }
  const offset = top - shown.getBoundingClientRect().top;
  return {
    block: low,
    offset,
    share: shareOf(scroller, blocks, low, offset),
  };
}

function topOfBlock(
  scroller: Element,
  { block, offset, share }: PreviewPlace,
): number | undefined {
  const blocks = blocksOf(scroller);
  const index =
    block === undefined ? undefined : Math.min(block, blocks.length - 1);
  const shown = index === undefined ? undefined : blocks[index];
  if (index === undefined || shown === undefined) {
    return undefined;
  }
  const { top, height } = shown.getBoundingClientRect();
  const within =
    share === undefined
      ? offset
      : share * (share < 0 ? gapAbove(scroller, blocks, index) : height);
  return (
    top - scroller.getBoundingClientRect().top + scroller.scrollTop + within
  );
}

export interface HeldAt {
  readonly top: number;
  readonly left: number;
}

const scrolledTo = ({ scrollTop, scrollLeft }: Element): HeldAt => ({
  top: scrollTop,
  left: scrollLeft,
});

export const settleWait = 1500;

const holdsAtMost = 10_000;

export function holdBlockAtTop(
  scroller: HTMLElement,
  place: PreviewPlace,
  done: (held: HeldAt) => void,
  watch: (element: Element, changed: () => void) => () => void,
  wait = settleWait,
): () => void {
  let settled = false;
  const content = scroller.querySelector('.markdown');
  let held = scrolledTo(scroller);
  let height = scroller.scrollHeight;
  const restoring = restoreWhen(
    place,
    () => true,
    (wanted) => {
      const top = topOfBlock(scroller, wanted);
      if (top !== undefined) {
        scroller.scrollTop = top;
      }
      held = scrolledTo(scroller);
      height = scroller.scrollHeight;
      return settled;
    },
    {
      within: holdsAtMost,
      on: scroller,
      watch: (check) => {
        let quiet: ReturnType<typeof setTimeout> | undefined;
        const settling = () => {
          clearTimeout(quiet);
          quiet = setTimeout(() => {
            settled = true;
            check();
          }, wait);
        };
        const unwatch =
          content === null
            ? undefined
            : watch(content, () => {
                check();
                settling();
              });
        settling();
        const scrolled = () => {
          if (
            scroller.scrollTop !== held.top &&
            scroller.scrollHeight === height
          ) {
            restoring.stop();
          }
        };
        scroller.addEventListener('scroll', scrolled, { passive: true });
        return () => {
          clearTimeout(quiet);
          unwatch?.();
          scroller.removeEventListener('scroll', scrolled);
        };
      },
      ended: () => done(held),
    },
  );
  return restoring.stop;
}
