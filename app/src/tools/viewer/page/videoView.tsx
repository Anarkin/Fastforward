import { type CSSProperties, useLayoutEffect, useRef, useState } from 'react';
import type { Size } from '../../../lib/shared/geometry';
import {
  realSizeOf,
  scaledSize,
  usePixelRatio,
  type ImageSizing,
} from '../../../lib/page/imageSizes';
import { strings } from '../../../lib/shared/strings';

function fittedWithin(real: Size): CSSProperties {
  return {
    maxWidth: `min(100%, ${real.width}px)`,
    maxHeight: `min(100%, ${real.height}px)`,
  };
}

export function VideoPane({
  url,
  sizing,
}: {
  readonly url: string;
  readonly sizing?: ImageSizing;
}) {
  const [broken, setBroken] = useState<string>();
  const [size, setSize] = useState<Size>();
  const pixelRatio = usePixelRatio();
  const real =
    sizing === undefined || size === undefined || size.width === 0
      ? undefined
      : realSizeOf(size, pixelRatio, false);
  const scale = sizing?.scale ?? (sizing?.realSize === true ? 1 : undefined);
  const realWidth = scale === undefined ? undefined : real?.width;
  const realHeight = scale === undefined ? undefined : real?.height;
  const drawn = useRef<HTMLVideoElement>(null);
  const onShown = sizing?.onShown;
  const wholeWidth = real?.width;

  useLayoutEffect(() => {
    const element = drawn.current;
    const Observer = element?.ownerDocument.defaultView?.ResizeObserver;
    if (
      element === null ||
      Observer === undefined ||
      onShown === undefined ||
      wholeWidth === undefined
    ) {
      return undefined;
    }
    const reportShown = () => {
      const { width } = element.getBoundingClientRect();
      if (width > 0) {
        onShown(width / wholeWidth);
      }
    };
    reportShown();
    const observer = new Observer(reportShown);
    observer.observe(element);
    if (element.parentElement !== null) {
      observer.observe(element.parentElement);
    }
    return () => observer.disconnect();
  }, [onShown, wholeWidth]);

  const onRealSize = sizing?.onRealSize;
  useLayoutEffect(() => {
    if (realWidth !== undefined && realHeight !== undefined) {
      onRealSize?.();
    }
  }, [realWidth, realHeight, onRealSize]);

  return (
    <div className="image-pane viewer-video">
      {broken === url ? (
        <div className="image-note">{strings.viewer.videoFailed}</div>
      ) : (
        <div className="image-frame">
          <video
            key={url}
            ref={drawn}
            className={`viewer-video-player${scale === undefined ? '' : ' real-size'}`}
            style={
              real === undefined
                ? undefined
                : scale === undefined
                  ? fittedWithin(real)
                  : scaledSize(real, scale, pixelRatio)
            }
            src={url}
            controls
            preload="metadata"
            onLoadedMetadata={(event) => {
              const loaded = {
                width: event.currentTarget.videoWidth,
                height: event.currentTarget.videoHeight,
              };
              if (loaded.width > 0 && loaded.height > 0) {
                setSize(loaded);
                sizing?.onLoadedSize?.(loaded);
              }
            }}
            onError={() => setBroken(url)}
          />
        </div>
      )}
    </div>
  );
}
