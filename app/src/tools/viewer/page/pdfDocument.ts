import { messageOf } from '../../../lib/shared/errors';
import {
  AnnotationEditorType,
  AnnotationMode,
  getDocument,
  GlobalWorkerOptions,
  InvalidPDFException,
  PasswordException,
  PDFDataRangeTransport,
} from 'pdfjs-dist';
import {
  EventBus,
  FindState,
  PDFFindController,
  PDFLinkService,
  PDFViewer,
} from 'pdfjs-dist/web/pdf_viewer.mjs';
import { strings } from '../../../lib/shared/strings';
import { pdfPlaceOf, type PdfPlace } from '../shared/pdf';
import { pdfText } from './pdfText';
import type { SearchOptions } from '../../../lib/shared/searchOptions';
import { reportFinds, type PdfFound } from './pdfFinds';
import type { PdfZoom } from './pdfZoom';

const textLayerOn = 1;

export interface ShownPdf {
  readonly fingerprint: string;
  readonly find: (
    query: string,
    options: SearchOptions,
    step: 0 | 1 | -1,
  ) => void;
  readonly closeFind: () => void;
  readonly zoomBy: (steps: number) => void;
  readonly resetZoom: () => void;
  readonly tellPlace: () => void;
  readonly close: () => void;
}

export interface PdfEvents {
  readonly placeOf: (fingerprint: string) => Promise<PdfPlace | undefined>;
  readonly onPlace: (fingerprint: string, place: PdfPlace) => void;
  readonly zoomOf: () => PdfZoom | undefined;
  readonly onZoom: (zoom: PdfZoom) => void;
  readonly onFound: (found: PdfFound) => void;
  readonly onFailure: (error: unknown) => void;
}

const openingZoom = 'auto';

const assetUrl = (path: string) => new URL(path, document.baseURI).href;

const partialContent = 206;

class FileRanges extends PDFDataRangeTransport {
  readonly #url: string;
  readonly #signal: AbortSignal;
  readonly #onFailure: (error: unknown) => void;

  constructor(
    url: string,
    size: number,
    signal: AbortSignal,
    onFailure: (error: unknown) => void,
  ) {
    super(size, null);
    this.#url = url;
    this.#signal = signal;
    this.#onFailure = onFailure;
  }

  override requestDataRange(begin: number, end: number): void {
    if (this.#signal.aborted) {
      return;
    }
    void fetch(this.#url, {
      headers: { range: `bytes=${begin}-${end - 1}` },
      signal: this.#signal,
    })
      .then((response) =>
        response.status === partialContent
          ? response.arrayBuffer()
          : Promise.reject(new Error(strings.pdf.partUnread)),
      )
      .then((bytes) => {
        if (this.#signal.aborted) {
          return;
        }
        if (bytes.byteLength !== end - begin) {
          throw new Error(strings.pdf.partUnread);
        }
        this.onDataRange(begin, new Uint8Array(bytes));
      })
      .catch((error: unknown) => {
        if (!this.#signal.aborted) {
          this.#onFailure(error);
        }
      });
  }
}

export function pdfFailure(error: unknown): string {
  if (error instanceof PasswordException) {
    return strings.pdf.needsPassword;
  }
  if (error instanceof InvalidPDFException) {
    return strings.pdf.invalid;
  }
  return strings.pdf.couldNotOpen(messageOf(error));
}

function shownPlace(viewer: PDFViewer, place: PdfPlace): void {
  const page = Math.min(place.page, viewer.pagesCount);
  viewer.scrollPageIntoView({
    pageNumber: page,
    destArray: [
      null,
      { name: 'XYZ' },
      place.left,
      page === place.page ? place.top : null,
      null,
    ],
    allowNegativeOffset: true,
  });
}

export async function showPdf(
  container: HTMLDivElement,
  url: string,
  size: number,
  events: PdfEvents,
  signal: AbortSignal,
): Promise<ShownPdf | undefined> {
  if (signal.aborted) {
    return undefined;
  }
  GlobalWorkerOptions.workerSrc ||= assetUrl('pdfWorker.js');
  const eventBus = new EventBus();
  const linkService = new PDFLinkService({ eventBus });
  linkService.externalLinkEnabled = false;
  const findController = new PDFFindController({
    eventBus,
    linkService,
    updateMatchesCountOnProgress: true,
  });
  const options: ConstructorParameters<typeof PDFViewer>[0] = {
    container,
    eventBus,
    linkService,
    findController,
    textLayerMode: textLayerOn,
    annotationMode: AnnotationMode.ENABLE,
    annotationEditorMode: AnnotationEditorType.DISABLE,
  };
  const text = pdfText();
  Reflect.set(options, 'l10n', text);
  Reflect.set(options, 'abortSignal', signal);
  void text.translate(container).catch(() => undefined);
  const viewer = new PDFViewer(options);
  linkService.setViewer(viewer);
  const closed = Promise.withResolvers<undefined>();
  let open = true;
  const fail = (error: unknown) => {
    if (open) {
      close();
      events.onFailure(error);
    }
  };
  const task = getDocument({
    range: new FileRanges(assetUrl(url), size, signal, fail),
    cMapUrl: assetUrl('pdfjs/cmaps/'),
    standardFontDataUrl: assetUrl('pdfjs/standard_fonts/'),
    wasmUrl: assetUrl('pdfjs/wasm/'),
    iccUrl: assetUrl('pdfjs/iccs/'),
    enableXfa: false,
    disableAutoFetch: true,
    disableStream: true,
  });
  const close = () => {
    if (!open) {
      return;
    }
    open = false;
    void task.promise.catch(() => undefined);
    closed.resolve(undefined);
    void text.destroy().catch(() => undefined);
    viewer.cleanup();
    viewer.setDocument(null);
    linkService.setDocument(null);
    void task.destroy().catch(() => undefined);
  };
  signal.addEventListener('abort', close, { once: true });
  const pdf = await Promise.race([task.promise, closed.promise]);
  if (pdf === undefined) {
    return undefined;
  }
  const fingerprint = pdf.fingerprints[0] ?? '';
  const firstPageSettled = pdf.getPage(1).then(
    () => undefined,
    () => undefined,
  );
  const remembered = await Promise.race([
    events.placeOf(fingerprint).catch(() => undefined),
    closed.promise,
  ]);
  await Promise.race([firstPageSettled, closed.promise]);
  if (!open) {
    return undefined;
  }
  let restored = false;
  eventBus.on('pagesinit', () => {
    const zoom = events.zoomOf();
    viewer.currentScaleValue =
      zoom === undefined || zoom.fitted ? openingZoom : String(zoom.scale);
    if (remembered !== undefined) {
      shownPlace(viewer, remembered);
    }
    restored = true;
  });
  eventBus.on(
    'scalechanging',
    ({ scale, presetValue }: { scale: number; presetValue?: string }) =>
      events.onZoom({ scale, fitted: presetValue !== undefined }),
  );
  eventBus.on('updateviewarea', ({ location }: { location: unknown }) => {
    const place = pdfPlaceOf(location);
    if (restored && place !== undefined) {
      events.onPlace(fingerprint, place);
    }
  });
  reportFinds(
    eventBus,
    findController,
    () => pdf.numPages,
    FindState.PENDING,
    (found) => events.onFound(found),
  );
  viewer.setDocument(pdf);
  linkService.setDocument(pdf);
  return {
    fingerprint,
    find: (query, { caseSensitive, wholeWord }, step) =>
      eventBus.dispatch('find', {
        source: null,
        type: step === 0 ? '' : 'again',
        query,
        caseSensitive,
        entireWord: wholeWord,
        highlightAll: true,
        findPrevious: step === -1,
        matchDiacritics: false,
      }),
    closeFind: () => eventBus.dispatch('findbarclose', { source: null }),
    zoomBy: (steps) => viewer.updateScale({ steps }),
    resetZoom: () => {
      viewer.currentScaleValue = openingZoom;
    },
    tellPlace: () => {
      if (restored) {
        viewer.update();
      }
    },
    close,
  };
}
