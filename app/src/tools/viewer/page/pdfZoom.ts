import type { Zooming } from '../../../lib/page/zoom';

export interface PdfZoom {
  readonly scale: number;
  readonly fitted: boolean;
}

const leastScale = 0.1;

const mostScale = 25;

export function pdfZoomShown(
  zoom: PdfZoom | undefined,
): Omit<Zooming, 'zoomBy' | 'resetZoom'> {
  return {
    percent: Math.round((zoom?.scale ?? 1) * 100),
    canZoomOut: zoom !== undefined && zoom.scale > leastScale,
    canZoomIn: zoom !== undefined && zoom.scale < mostScale,
  };
}
