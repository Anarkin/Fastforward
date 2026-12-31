import type { MarkdownFindControls } from './markdownFinds';
import {
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
} from 'react';
import { maxPreviewBytes } from '../shared/protocol';
import { strings } from '../../../lib/shared/strings';
import type { Size } from '../../../lib/shared/geometry';
import { Words } from '../../../lib/page/name';
import { previewImages } from './documentImages';
import { ImagePane } from '../../../lib/page/images';
import { imageType, vectorType } from '../../../lib/shared/images';
import { MarkdownPane } from './markdownView';
import { PdfPane } from './pdfView';
import { VideoPane } from './videoView';
import { fontZoomed } from '../../../lib/page/zoom';
import { useRezoomed } from '../../../lib/page/zoomKeys';
import { useTabZoom } from '../../../shell/page/tabZoom';
import { viewerKeymap } from './keymap';
import { previewEncoding, useWholeText } from './wholeText';
import { keyPressed } from '../../../lib/page/shortcuts';
import { previewUrl, type Preview } from './previews';
import { imageScrolled } from '../../../components/viewer/page/imageScroll';
import { followDrag } from '../../../lib/page/followDrag';
import { clicked } from '../../../lib/shared/keymap';
import type { PdfControls } from './pdfPreview';
import type { Viewing } from './viewing';
import { documentKey, useViewer, useViewerActions } from './store';
import { FollowPathContext } from '../../../lib/page/pathMenu';
import type { MarkdownLinks } from './markdownView';
import { blockAtTop, holdBlockAtTop, type HeldAt } from './previewPlace';

const watchSize = (element: Element, changed: () => void) => {
  const observer = new ResizeObserver(changed);
  observer.observe(element);
  return () => observer.disconnect();
};

const overflows = (scroller: Element) =>
  scroller.scrollWidth > scroller.clientWidth ||
  scroller.scrollHeight > scroller.clientHeight;

function MarkdownPreview({
  file,
  viewing,
  find,
}: {
  file: string;
  viewing: Viewing;
  find: MarkdownFindControls;
}) {
  const tooLarge = viewing.size !== undefined && viewing.size > maxPreviewBytes;
  const text = useWholeText(viewing, !tooLarge, previewEncoding(viewing))?.text;
  const { tab, version } = viewing;
  const images = useMemo(
    () => previewImages(file, tab, version),
    [file, tab, version],
  );
  const follow = useContext(FollowPathContext);
  const anchor = useViewer((state) => state.anchors.get(documentKey(file)));
  const { aimAt, anchored } = useViewerActions();
  const links: MarkdownLinks = {
    document: file,
    anchor,
    anchored: () => anchored(file),
    follow: (link) => {
      if (link.anchor !== '') {
        aimAt(link.path, link.anchor);
      }
      follow(link.path);
    },
  };
  const allAsked = useViewer((state) => state.allAsked);
  const { fontSize } = useTabZoom(tab);
  if (tooLarge) {
    return (
      <div className="markdown-pane">
        <div className="markdown-note">
          {strings.viewer.previewTooLarge(maxPreviewBytes / 1024 / 1024)}
        </div>
      </div>
    );
  }
  return (
    <MarkdownPane
      text={text}
      images={images}
      find={find}
      links={links}
      allAsked={allAsked}
      fontSize={fontSize}
    />
  );
}

export function PreviewBody({
  file,
  preview,
  viewing,
  realSize,
  pdf,
  markdown,
}: {
  file: string;
  preview: Preview;
  viewing: Viewing;
  realSize: boolean;
  pdf: PdfControls;
  markdown: MarkdownFindControls;
}) {
  const body = useRef<HTMLDivElement>(null);
  useEffect(() => body.current?.focus(), []);
  const { tab } = viewing;
  const zoom = useTabZoom(tab);
  const { keptViewer, keepViewer, keepImageZoom, keepImageDimensions } =
    useViewerActions();
  const allAsked = useViewer((state) => state.allAsked);
  const imageScale = useViewer(
    (state) => state.tabs.get(tab)?.imageZoom?.scale,
  );
  const back = useRef(keptViewer(tab).preview);
  const centerImage = useCallback(() => {
    const scroller = body.current;
    const left = back.current;
    back.current = undefined;
    if (scroller && left !== undefined) {
      scroller.scrollTo({ top: left.top, left: left.left });
    } else if (scroller) {
      scroller.scrollLeft = (scroller.scrollWidth - scroller.clientWidth) / 2;
      scroller.scrollTop = (scroller.scrollHeight - scroller.clientHeight) / 2;
    }
  }, []);
  const holding = useRef<() => void>(undefined);
  const heldAt = useRef<HeldAt>(undefined);
  const hold = (
    scroller: HTMLElement,
    place: NonNullable<typeof back.current>,
  ) => {
    holding.current?.();
    back.current = place;
    holding.current = holdBlockAtTop(
      scroller,
      place,
      (held) => {
        back.current = undefined;
        heldAt.current = held;
      },
      watchSize,
    );
  };
  useEffect(() => () => holding.current?.(), []);
  useLayoutEffect(() => {
    const scroller = body.current;
    const left = back.current;
    if (
      preview !== 'markdown' ||
      scroller === null ||
      left === undefined ||
      holding.current !== undefined
    ) {
      return;
    }
    if (left.block === undefined) {
      back.current = undefined;
      scroller.scrollTop = left.top;
    } else if (scroller.querySelector('.markdown')?.firstElementChild) {
      hold(scroller, left);
    }
  });
  useRezoomed(zoom.scale, () => {
    const scroller = body.current;
    const place = back.current ?? keptViewer(tab).preview;
    if (
      preview === 'markdown' &&
      scroller !== null &&
      place?.block !== undefined
    ) {
      hold(scroller, place);
    }
  });
  const keeping = useRef(0);
  const showsPdf =
    preview === 'pdf' &&
    viewing.error === undefined &&
    viewing.size !== undefined;
  useLayoutEffect(() => {
    if (showsPdf && keeping.current !== 0) {
      cancelAnimationFrame(keeping.current);
      keeping.current = 0;
    }
    return () => {
      if ((preview !== 'pdf' || !showsPdf) && keeping.current !== 0) {
        cancelAnimationFrame(keeping.current);
        keeping.current = 0;
      }
    };
  }, [preview, showsPdf]);
  useLayoutEffect(() => {
    if (
      (preview === 'image' || preview === 'video') &&
      !realSize &&
      imageScale === undefined
    ) {
      back.current = undefined;
    }
    if (preview !== 'image') {
      body.current?.removeAttribute('data-pans');
    }
  }, [preview, realSize, imageScale]);
  const vector = imageType(file) === vectorType;
  const sizing = useMemo(
    () => ({
      vector,
      realSize,
      onRealSize: centerImage,
      scale: imageScale,
      onShown: (shown: number) => {
        const scroller = body.current;
        keepImageZoom(tab, { shown });
        scroller?.toggleAttribute(
          'data-pans',
          preview === 'image' && overflows(scroller),
        );
      },
      onLoadedSize: (loaded: Size) => keepImageDimensions(tab, loaded),
    }),
    [
      preview,
      vector,
      realSize,
      centerImage,
      imageScale,
      keepImageZoom,
      keepImageDimensions,
      tab,
    ],
  );
  const pan = (event: React.PointerEvent<HTMLDivElement>) => {
    const scroller = event.currentTarget;
    if (
      preview !== 'image' ||
      clicked(viewerKeymap.panImage, event) === undefined ||
      !(event.target instanceof Element) ||
      event.target.closest('.viewer-image') === null ||
      !overflows(scroller)
    ) {
      return;
    }
    event.preventDefault();
    scroller.focus({ preventScroll: true });
    scroller.setPointerCapture(event.pointerId);
    scroller.toggleAttribute('data-panning', true);
    const { clientX, clientY } = event;
    const { scrollLeft, scrollTop } = scroller;
    followDrag<PointerEvent>(
      scroller,
      (move) => {
        scroller.scrollLeft = scrollLeft + clientX - move.clientX;
        scroller.scrollTop = scrollTop + clientY - move.clientY;
      },
      () => scroller.toggleAttribute('data-panning', false),
    );
  };
  if (showsPdf) {
    return (
      <div className="column-body viewer-body viewer-pdf">
        <PdfPane
          tab={viewing.tab}
          version={viewing.version}
          file={`${viewing.tab} ${file}`}
          url={previewUrl(viewing, file)}
          size={viewing.size}
          query={pdf.query}
          options={pdf.options}
          zoomOf={pdf.zoomOf}
          onZoom={pdf.onZoom}
          placeOf={pdf.placeOf}
          onPlace={pdf.onPlace}
          onFound={pdf.onFound}
          onShown={pdf.onShown}
          allAsked={allAsked}
        />
      </div>
    );
  }
  const imageUrl = previewUrl(viewing, file);
  return (
    <div
      className="column-body viewer-body viewer-preview"
      ref={body}
      {...(preview === 'markdown' && fontZoomed(zoom))}
      tabIndex={0}
      data-column-focus=""
      onPointerDown={pan}
      onScroll={(event) => {
        const scroller = event.currentTarget;
        if (keeping.current !== 0) {
          return;
        }
        const frame = requestAnimationFrame(() => {
          if (keeping.current !== frame) {
            return;
          }
          keeping.current = 0;
          if (!scroller.isConnected || body.current !== scroller) {
            return;
          }
          const held = heldAt.current;
          if (
            back.current === undefined &&
            (held?.top !== scroller.scrollTop ||
              held.left !== scroller.scrollLeft)
          ) {
            heldAt.current = undefined;
            keepViewer(tab, {
              preview: {
                top: scroller.scrollTop,
                left: scroller.scrollLeft,
                ...blockAtTop(scroller),
              },
            });
          }
        });
        keeping.current = frame;
      }}
      onKeyDown={(event) => {
        const scroller = body.current;
        if (
          (preview !== 'image' && preview !== 'video') ||
          scroller === null ||
          (preview === 'video' &&
            (event.target instanceof HTMLMediaElement || !overflows(scroller)))
        ) {
          return;
        }
        const step =
          keyPressed(viewerKeymap.scroll, event) ??
          keyPressed(viewerKeymap.scrollSideways, event);
        if (step === undefined) {
          return;
        }
        event.preventDefault();
        const { top, left } = imageScrolled(scroller, step);
        scroller.scrollTo({ top, left });
      }}
    >
      {viewing.error !== undefined ? (
        <div className="viewer-error">
          <Words>{viewing.error}</Words>
        </div>
      ) : preview === 'image' ? (
        <div
          className={`viewer-image${realSize || imageScale !== undefined ? ' real-size' : ''}`}
        >
          <ImagePane key={imageUrl} url={imageUrl} sizing={sizing} />
        </div>
      ) : preview === 'video' ? (
        <div
          className={`viewer-image${realSize || imageScale !== undefined ? ' real-size' : ''}`}
        >
          <VideoPane key={imageUrl} url={imageUrl} sizing={sizing} />
        </div>
      ) : (
        <MarkdownPreview file={file} viewing={viewing} find={markdown} />
      )}
    </div>
  );
}
