import {
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import type { PdfPlace } from '../shared/pdf';
import type { ShownPdf } from './pdfDocument';
import type { PdfFound } from './pdfFinds';
import type { PdfZoom } from './pdfZoom';
import { holdPdfStyles, type HeldPdfStyles } from './pdfStyles';
import { messageOf } from '../../../lib/shared/errors';
import { strings } from '../../../lib/shared/strings';
import type { SearchOptions } from '../../../lib/shared/searchOptions';

export function PdfPane({
  file,
  url,
  size,
  query,
  options,
  zoomOf,
  onZoom,
  placeOf,
  onPlace,
  onFound,
  onShown,
}: {
  file: string;
  url: string;
  size: number;
  query: string;
  options: SearchOptions;
  zoomOf: () => PdfZoom | undefined;
  onZoom: (zoom: PdfZoom) => void;
  placeOf: (fingerprint: string) => Promise<PdfPlace | undefined>;
  onPlace: (fingerprint: string, place: PdfPlace) => void;
  onFound: (found: PdfFound) => void;
  onShown: (shown: ShownPdf | undefined) => void;
}) {
  const container = useRef<HTMLDivElement>(null);
  const shown = useRef<ShownPdf>(undefined);
  const [failure, setFailure] = useState<string>();
  const lastPlace = useRef<{ readonly file: string; readonly place: PdfPlace }>(
    undefined,
  );
  const placeOfEvent = useEffectEvent(async (fingerprint: string) => {
    const last = lastPlace.current;
    return (
      (await placeOf(fingerprint)) ??
      (last?.file === file ? last.place : undefined)
    );
  });
  const placeEvent = useEffectEvent((fingerprint: string, place: PdfPlace) => {
    lastPlace.current = { file, place };
    onPlace(fingerprint, place);
  });
  const zoomOfEvent = useEffectEvent(zoomOf);
  const zoomEvent = useEffectEvent(onZoom);
  const foundEvent = useEffectEvent(onFound);
  const shownEvent = useEffectEvent(onShown);
  const queryEvent = useEffectEvent(() => query);
  const optionsEvent = useEffectEvent(() => options);
  const opened = useRef(false);
  const openedKey = useRef<string>(undefined);
  const styles = useRef<HeldPdfStyles>(undefined);

  useLayoutEffect(() => {
    const next = `${url}\0${size}`;
    if (openedKey.current !== undefined && openedKey.current !== next) {
      shown.current?.tellPlace();
    }
    openedKey.current = next;
  }, [url, size]);

  useLayoutEffect(() => () => shown.current?.tellPlace(), []);

  useEffect(() => {
    const held = holdPdfStyles(document);
    styles.current = held;
    return () => {
      styles.current = undefined;
      held.release();
    };
  }, []);

  useEffect(() => {
    const element = container.current;
    if (element === null) {
      return undefined;
    }
    const reopened = opened.current;
    opened.current = true;
    const focused = element.ownerDocument.activeElement;
    if (
      !reopened ||
      focused === null ||
      focused === element.ownerDocument.body ||
      element.contains(focused)
    ) {
      element.focus();
    }
    if (reopened && queryEvent() !== '') {
      foundEvent({ current: 0, total: 0, done: false, settled: false });
    }
    setFailure(undefined);
    const leaving = new AbortController();
    void Promise.all([import('./pdfDocument'), styles.current?.loaded]).then(
      ([{ showPdf, pdfFailure }]) => {
        if (leaving.signal.aborted) {
          return;
        }
        const failed = (error: unknown) => {
          if (!leaving.signal.aborted) {
            shown.current = undefined;
            shownEvent(undefined);
            setFailure(pdfFailure(error));
          }
        };
        void showPdf(
          element,
          url,
          size,
          {
            placeOf: (fingerprint) => placeOfEvent(fingerprint),
            onPlace: (fingerprint, place) => placeEvent(fingerprint, place),
            zoomOf: () => zoomOfEvent(),
            onZoom: (zoom) => zoomEvent(zoom),
            onFound: (found) => foundEvent(found),
            onFailure: failed,
          },
          leaving.signal,
        ).then((pdf: ShownPdf | undefined) => {
          if (pdf !== undefined && !leaving.signal.aborted) {
            shown.current = pdf;
            shownEvent(pdf);
            const finding = queryEvent();
            if (finding !== '') {
              pdf.find(finding, optionsEvent(), 0);
            }
          }
        }, failed);
      },
      (error: unknown) => {
        if (!leaving.signal.aborted) {
          setFailure(strings.pdf.couldNotOpen(messageOf(error)));
        }
      },
    );
    return () => {
      leaving.abort();
      shown.current = undefined;
      shownEvent(undefined);
    };
  }, [url, size]);

  return (
    <div className="pdf-pane">
      <div
        className="pdf-scroll"
        ref={container}
        tabIndex={0}
        data-column-focus=""
      >
        <div className="pdfViewer" />
      </div>
      {failure !== undefined && <div className="pdf-failure">{failure}</div>}
    </div>
  );
}
