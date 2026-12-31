import { useCallback, useEffect, useMemo, useRef, type RefObject } from 'react';
import {
  imagePoint,
  imageZoomShown,
  scrolledToPoint,
  steppedImage,
  type ImagePoint,
} from '../../../components/viewer/page/imageZoom';
import {
  usePagedFind,
  type PagedFindRunner,
} from '../../../components/viewer/page/pagedFind';
import type { PagedViewing } from '../../../components/viewer/page/pagedTypes';
import { columnFocusOf } from '../../../lib/page/columnFocus';
import type { Size } from '../../../lib/shared/geometry';
import { useRezoomed } from '../../../lib/page/zoomKeys';
import {
  effectiveResponseEncoding,
  effectiveResponseMode,
  shownSession,
  shownUiView,
} from './state';
import { useHttp, useHttpActions } from './store';

function imageIn(container: Element | null) {
  const view = container?.querySelector('.http-image-scroller');
  const image = view?.querySelector('.viewer-image img');
  return view && image ? { view, image } : undefined;
}

export function useResponseView(container: RefObject<HTMLElement | null>) {
  const tab = useHttp((state) => state.tab);
  const sending = useHttp((state) => shownSession(state)?.sending === true);
  const error = useHttp((state) => shownSession(state)?.error);
  const rawResponse = useHttp((state) => shownSession(state)?.response);
  const response = error === undefined ? rawResponse : undefined;
  const rightSection = useHttp((state) => shownUiView(state).rightSection);
  const responseMode = useHttp((state) => shownUiView(state).responseMode);
  const responseEncoding = useHttp(
    (state) => shownUiView(state).responseEncoding,
  );
  const responseLanguage = useHttp(
    (state) => shownUiView(state).responseLanguage,
  );
  const mode = effectiveResponseMode(responseMode, response);
  const responsePlace = useHttp((state) =>
    mode === 'hex' ? shownUiView(state).responsePlace : 0,
  );
  const responseFinding = useHttp(
    (state) => shownUiView(state).responseFinding,
  );
  const responseQuery = useHttp((state) => shownUiView(state).responseQuery);
  const responseOptions = useHttp(
    (state) => shownUiView(state).responseOptions,
  );
  const responseCurrent = useHttp(
    (state) => shownUiView(state).responseCurrent,
  );
  const cacheFound = useHttp((state) =>
    state.tab === undefined ? undefined : state.caches.get(state.tab)?.found,
  );
  const persistedImageScale = useHttp((state) => shownUiView(state).imageScale);
  const shownImageScale = useHttp((state) =>
    state.tab === undefined
      ? undefined
      : state.imageZooms.get(state.tab)?.shown,
  );
  const imageDimensions = useHttp((state) =>
    state.tab !== undefined &&
    response !== undefined &&
    state.imageDimensions?.tab === state.tab &&
    state.imageDimensions.responseId === response.id
      ? state.imageDimensions.size
      : undefined,
  );
  const imageZoom = useMemo(
    () =>
      persistedImageScale === undefined && shownImageScale === undefined
        ? undefined
        : {
            ...(persistedImageScale !== undefined && {
              scale: persistedImageScale,
            }),
            ...(shownImageScale !== undefined && { shown: shownImageScale }),
          },
    [persistedImageScale, shownImageScale],
  );
  const findAsks = useHttp((state) =>
    state.tab !== undefined && state.responseFindAsks?.tab === state.tab
      ? state.responseFindAsks.count
      : 0,
  );
  const findInput = useRef<HTMLInputElement>(null);
  const handledFindAsks = useRef(findAsks);
  const heldPoint = useRef<ImagePoint>(undefined);

  const {
    placeOfResponse,
    keepResponsePlace,
    keepResponseFind,
    findResponseText,
    setImageZoom,
    setImageShown,
    setImageDimensions,
    updateUi,
  } = useHttpActions();

  const encoding = effectiveResponseEncoding(responseEncoding, response);

  const textViewing: PagedViewing | undefined = useMemo(
    () =>
      tab === undefined || response === undefined
        ? undefined
        : {
            tab,
            size: response.viewSizeBytes,
            version: `${response.id}:${response.pretty ? 'pretty' : 'raw'}`,
            binary: response.binary,
            ...(response.detectedEncoding !== undefined && {
              detected: response.detectedEncoding,
            }),
          },
    [tab, response],
  );

  const hexViewing: PagedViewing | undefined = useMemo(
    () =>
      tab === undefined || response === undefined
        ? undefined
        : {
            tab,
            size: response.sizeBytes,
            version: `${response.id}:raw`,
            binary: true,
          },
    [tab, response],
  );

  const findInRaw = mode === 'hex';
  const findText: PagedFindRunner = useCallback(
    (targetTab, targetEncoding, query, options, onMatches) =>
      findResponseText(
        targetTab,
        targetEncoding,
        query,
        options,
        onMatches,
        findInRaw,
      ),
    [findResponseText, findInRaw],
  );

  const findHook = usePagedFind({
    tab,
    viewing:
      !responseFinding || rightSection !== 'body' || mode === 'preview'
        ? undefined
        : mode === 'hex'
          ? hexViewing
          : textViewing,
    encoding: mode === 'hex' ? 'windows-1252' : encoding,
    search: { query: responseQuery, options: responseOptions },
    current: responseCurrent,
    found: cacheFound,
    placeOf: placeOfResponse,
    keep: keepResponseFind,
    findText,
  });

  useEffect(() => {
    if (findAsks === handledFindAsks.current) {
      return;
    }
    handledFindAsks.current = findAsks;
    if (responseFinding) {
      findInput.current?.focus();
      findInput.current?.select();
    }
  }, [findAsks, responseFinding]);

  const place = useCallback(
    () => (tab === undefined ? 0 : placeOfResponse(tab)),
    [tab, placeOfResponse],
  );

  const onPlace = useCallback(
    (byte: number) => {
      if (tab !== undefined) {
        keepResponsePlace(tab, byte);
      }
    },
    [tab, keepResponsePlace],
  );

  const onImageShown = useCallback(
    (shown: number) => {
      if (tab !== undefined) {
        setImageShown(tab, shown);
      }
    },
    [tab, setImageShown],
  );

  const responseId = response?.id;
  const onImageLoadedSize = useCallback(
    (size: Size) => {
      if (
        tab !== undefined &&
        responseId !== undefined &&
        size.width > 0 &&
        size.height > 0
      ) {
        setImageDimensions({ tab, responseId, size });
      }
    },
    [tab, responseId, setImageDimensions],
  );

  const scale = imageZoom?.scale;
  const shownScale = imageZoom?.shown;
  useRezoomed(scale, () => {
    const point = heldPoint.current;
    const shown = imageIn(container.current);
    heldPoint.current = undefined;
    if (point !== undefined && shown !== undefined) {
      const by = scrolledToPoint(shown.image.getBoundingClientRect(), point);
      shown.view.scrollLeft += by.left;
      shown.view.scrollTop += by.top;
      if (scale !== undefined) {
        updateUi({
          imageScroll: {
            top: shown.view.scrollTop,
            left: shown.view.scrollLeft,
          },
        });
      }
    }
  });

  const zoomImageTo = useCallback(
    (
      next: number | undefined,
      pointer?: { readonly clientX: number; readonly clientY: number },
    ) => {
      if (tab === undefined || next === scale) {
        return;
      }
      const shown = imageIn(container.current);
      heldPoint.current =
        shown &&
        imagePoint(
          shown.image.getBoundingClientRect(),
          shown.view.getBoundingClientRect(),
          pointer,
        );
      setImageZoom(tab, {
        ...(shownScale !== undefined && { shown: shownScale }),
        ...(next !== undefined && { scale: next }),
      });
    },
    [tab, scale, shownScale, setImageZoom, container],
  );

  const resetImageScale = useCallback(
    () => zoomImageTo(undefined),
    [zoomImageTo],
  );

  const imageControls = useMemo(() => {
    if (
      rightSection !== 'body' ||
      mode !== 'preview' ||
      response?.previewKind !== 'image'
    ) {
      return undefined;
    }
    return {
      ...imageZoomShown(imageZoom),
      zoomBy: (
        steps: number,
        pointer?: { readonly clientX: number; readonly clientY: number },
      ) => {
        const drawn = scale ?? imageZoom?.shown;
        if (drawn !== undefined) {
          const next = steppedImage(drawn, steps);
          if (next !== drawn) {
            zoomImageTo(next, pointer);
          }
        }
      },
      resetZoom: resetImageScale,
    };
  }, [
    rightSection,
    mode,
    response?.previewKind,
    imageZoom,
    scale,
    zoomImageTo,
    resetImageScale,
  ]);

  const closeFind = useCallback(() => {
    columnFocusOf(findInput.current)?.focus();
    updateUi({ responseFinding: false });
  }, [updateUi]);

  return {
    tab,
    sending,
    error,
    response,
    rightSection,
    responseEncoding,
    responseLanguage,
    responsePlace,
    responseFinding,
    responseQuery,
    mode,
    encoding,
    textViewing,
    hexViewing,
    findHook,
    findInput,
    place,
    onPlace,
    imageScale: scale,
    imageDimensions,
    onImageShown,
    onImageLoadedSize,
    resetImageScale,
    imageControls,
    closeFind,
  };
}
