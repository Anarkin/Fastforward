import { useEffect, useRef, useState } from 'react';
import { ImageCache } from '../../../lib/page/imageCache';
import type { Size } from '../../../lib/shared/geometry';
import { paintedAssetUrl } from '../shared/images';

const paintImages = new ImageCache();

export type BaseImage =
  | {
      readonly kind: 'loaded';
      readonly img: HTMLImageElement;
      readonly size: Size;
    }
  | { readonly kind: 'tooLarge' | 'failed' };

export function useBaseImage(url: string | undefined): BaseImage | undefined {
  const [shown, setShown] = useState<{
    readonly url: string;
    readonly image: BaseImage;
  }>();
  useEffect(() => {
    if (url === undefined) {
      return undefined;
    }
    let live = true;
    const show = (image: BaseImage) => {
      if (live) {
        setShown({ url, image });
      }
    };
    const held = paintImages.hold(url);
    void held.loading.then((entry) => {
      if (entry.kind !== 'loaded') {
        show({ kind: entry.kind });
        return;
      }
      const img = new Image();
      img.addEventListener(
        'load',
        () =>
          show({
            kind: 'loaded',
            img,
            size: { width: img.naturalWidth, height: img.naturalHeight },
          }),
        { once: true },
      );
      img.addEventListener('error', () => show({ kind: 'failed' }), {
        once: true,
      });
      img.src = entry.url;
    });
    return () => {
      live = false;
      held.release();
    };
  }, [url]);
  return shown?.url === url ? shown?.image : undefined;
}

export function useLoadedAssets(
  tab: string,
  assetKey: string,
): ReadonlyMap<string, HTMLImageElement> {
  const [loaded, setLoaded] = useState<ReadonlyMap<string, HTMLImageElement>>(
    () => new Map(),
  );
  const decodedRef = useRef<Map<string, HTMLImageElement>>(new Map());

  useEffect(() => {
    const ids = assetKey === '' ? [] : assetKey.split('\n');
    const wantedKeys = new Set(ids.map((id) => `${tab}\n${id}`));
    for (const key of decodedRef.current.keys()) {
      if (!wantedKeys.has(key)) {
        decodedRef.current.delete(key);
      }
    }
    if (ids.length === 0) {
      setLoaded((prev) => (prev.size === 0 ? prev : new Map()));
      return undefined;
    }
    let live = true;
    const heldList: { release(): void }[] = [];
    const current = new Map<string, HTMLImageElement>();

    for (const assetId of ids) {
      const held = paintImages.hold(paintedAssetUrl(tab, assetId));
      heldList.push(held);
      const cacheKey = `${tab}\n${assetId}`;
      const existing = decodedRef.current.get(cacheKey);
      if (existing !== undefined) {
        current.set(assetId, existing);
        continue;
      }
      void held.loading.then((entry) => {
        if (!live || entry.kind !== 'loaded') {
          return;
        }
        const img = new Image();
        img.addEventListener(
          'load',
          () => {
            if (!live) {
              return;
            }
            decodedRef.current.set(cacheKey, img);
            current.set(assetId, img);
            setLoaded(new Map(current));
          },
          { once: true },
        );
        img.src = entry.url;
      });
    }

    setLoaded(new Map(current));

    return () => {
      live = false;
      for (const held of heldList) {
        held.release();
      }
    };
  }, [tab, assetKey]);

  return loaded;
}
