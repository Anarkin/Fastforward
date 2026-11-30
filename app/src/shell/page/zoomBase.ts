import { watchDevicePixels } from '../../lib/page/devicePixels';
import { fontOf, metricsIn } from '../../lib/page/textWidths';
import type { ZoomBase } from '../../lib/page/zoom';

function zoomBaseOf(page: Document): ZoomBase | undefined {
  const probe = page.createElement('span');
  probe.style.fontFamily = 'var(--monospace-font-family)';
  probe.style.fontSize = 'var(--monospace-font-size)';
  page.body.append(probe);
  const size = parseFloat(getComputedStyle(probe).fontSize);
  const ch = metricsIn(fontOf(probe), '0')?.width ?? 0;
  probe.remove();
  const ratio = page.defaultView?.devicePixelRatio ?? 1;
  const advance = Math.round(ch * ratio);
  return size > 0 && advance > 0 ? { size, ch, advance, ratio } : undefined;
}

export function watchZoomBase(onBase: (base: ZoomBase) => void): () => void {
  const measure = () => {
    const base = zoomBaseOf(document);
    if (base !== undefined) {
      onBase(base);
    }
  };
  measure();
  return watchDevicePixels(measure);
}
