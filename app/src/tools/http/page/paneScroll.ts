import type { RefObject, UIEvent } from 'react';
import { useRestore } from '../../../lib/page/restore';
import { shownUiView } from './state';
import { useHttp, useHttpActions, useHttpStore } from './store';

export type PaneScrollKey = 'leftScroll' | 'headersScroll';

export function usePaneScroll(
  ref: RefObject<HTMLDivElement | null>,
  which: PaneScrollKey,
  scope: string = which,
): (event: UIEvent<HTMLDivElement>) => void {
  const store = useHttpStore();
  const tab = useHttp((state) => state.tab);
  const saved = shownUiView(store.getState())[which];
  const { updateUi } = useHttpActions();
  const restoring = useRestore(
    saved,
    () => ref.current !== null,
    (wanted) => {
      const element = ref.current;
      if (element === null) {
        return false;
      }
      element.scrollTop = wanted.top;
      element.scrollLeft = wanted.left;
      return (
        element.scrollTop >= wanted.top - 1 &&
        element.scrollLeft >= wanted.left - 1
      );
    },
    {
      key: tab === undefined ? undefined : `${tab}:${scope}`,
      watch: ref,
      beforePaint: true,
    },
  );
  return (event: UIEvent<HTMLDivElement>) => {
    if (restoring.current !== undefined) {
      return;
    }
    const { scrollTop, scrollLeft } = event.currentTarget;
    updateUi({
      [which]:
        scrollTop > 0 || scrollLeft > 0
          ? { top: scrollTop, left: scrollLeft }
          : undefined,
    });
  };
}
