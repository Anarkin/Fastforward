import { useMemo } from 'react';
import { zoomShown, type TextZoom } from '../../lib/page/zoom';
import { useShell, useShellActions } from './store';

export function useTabZoom(tab: string | undefined): TextZoom {
  const step = useShell(({ zooms }) =>
    tab === undefined ? 0 : (zooms.get(tab) ?? 0),
  );
  const base = useShell((state) => state.zoomBase);
  const { zoomTab, resetTabZoom } = useShellActions();
  return useMemo(
    () => ({
      ...zoomShown(step, base),
      zoomBy: (steps) => {
        if (tab !== undefined) {
          zoomTab(tab, steps);
        }
      },
      resetZoom: () => {
        if (tab !== undefined) {
          resetTabZoom(tab);
        }
      },
    }),
    [step, base, tab, zoomTab, resetTabZoom],
  );
}
