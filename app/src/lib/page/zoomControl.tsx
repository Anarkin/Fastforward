import { strings } from '../shared/strings';
import { labelTip } from './tips';
import { Toolbar } from './toolbar';
import type { Zooming } from './zoom';

function ZoomStep({
  title,
  face,
  enabled,
  onStep,
}: {
  title: string;
  face: string;
  enabled: boolean;
  onStep: () => void;
}) {
  return (
    <button
      className="nav-button"
      {...labelTip(title)}
      disabled={!enabled}
      onClick={onStep}
    >
      {face}
    </button>
  );
}

export function ZoomControl({ zoom }: { zoom: Zooming }) {
  return (
    <Toolbar
      className="zoom-control"
      role="group"
      aria-label={strings.common.zoom}
      onMouseDown={(event) => event.preventDefault()}
    >
      <ZoomStep
        title={strings.common.zoomOut}
        face={strings.symbols.zoomOut}
        enabled={zoom.canZoomOut}
        onStep={() => zoom.zoomBy(-1)}
      />
      <span className="zoom-percent">
        {strings.common.zoomed(zoom.percent)}
      </span>
      <ZoomStep
        title={strings.common.zoomIn}
        face={strings.symbols.zoomIn}
        enabled={zoom.canZoomIn}
        onStep={() => zoom.zoomBy(1)}
      />
    </Toolbar>
  );
}
