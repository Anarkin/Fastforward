import { useLayoutEffect, useRef } from 'react';
import { watchDevicePixels } from '../../lib/page/devicePixels';
import type { CellReport } from '../shared/cellGrid';
import { cellReportWithin } from './cellGridReport';

export function CellGridProbe({
  onGrid,
}: {
  onGrid: (grid: CellReport) => void;
}) {
  const screen = useRef<HTMLDivElement>(null);
  const cell = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const screenElement = screen.current;
    const cellElement = cell.current;
    const view = screenElement?.ownerDocument.defaultView;
    if (
      !screenElement ||
      !cellElement ||
      !view ||
      view.ResizeObserver === undefined
    ) {
      return undefined;
    }
    let told = '';
    const viewport = view.visualViewport;
    const measure = () => {
      const grid = cellReportWithin(
        screenElement.getBoundingClientRect(),
        cellElement.getBoundingClientRect(),
        viewport ?? { width: view.innerWidth, height: view.innerHeight },
        view.devicePixelRatio,
      );
      const key = JSON.stringify(grid);
      if (grid !== undefined && key !== told) {
        told = key;
        onGrid(grid);
      }
    };
    const observer = new view.ResizeObserver(measure);
    observer.observe(screenElement);
    observer.observe(cellElement);
    const unwatched = watchDevicePixels(measure, view);
    view.addEventListener('resize', measure);
    viewport?.addEventListener('resize', measure);
    measure();
    return () => {
      observer.disconnect();
      unwatched();
      view.removeEventListener('resize', measure);
      viewport?.removeEventListener('resize', measure);
    };
  }, [onGrid]);
  return (
    <div className="cell-grid-probe" aria-hidden="true">
      <div className="cell-grid-repository">
        <div className="cell-grid-columns bars-below">
          <section className="column terminal">
            <div className="column-body terminal-panel">
              <div className="cell-grid-screen" ref={screen} />
              <span className="cell-grid-cell" ref={cell} />
            </div>
            <header className="column-title" />
          </section>
        </div>
      </div>
    </div>
  );
}
