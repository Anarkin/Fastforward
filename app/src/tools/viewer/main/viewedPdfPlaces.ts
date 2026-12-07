import type { Page } from '../../../shell/main/toolContract';
import type { ViewerToHost } from '../shared/protocol';
import { isPdf, isPdfFingerprint, pdfPlaceOf } from '../shared/pdf';
import type { PdfPlaceStore } from './pdfPlaces';
import type { ViewerPages } from './pages';
import { post } from './post';

export interface ViewedPdfPlacesAccess {
  readonly pdfPlaces: PdfPlaceStore;
}

const maxClosedPdfTabs = 64;

export class ViewedPdfPlaces {
  private readonly pdfTabs = new Map<string, string>();
  private readonly closedPdfTabs = new Map<string, string>();

  constructor(
    private readonly access: ViewedPdfPlacesAccess,
    private readonly pages: ViewerPages,
  ) {}

  viewed(tab: string, file: string): void {
    this.closedPdfTabs.delete(tab);
    if (isPdf(file)) {
      this.pdfTabs.set(tab, file);
    } else {
      this.pdfTabs.delete(tab);
    }
  }

  closed(tab: string): void {
    const file = this.pdfTabs.get(tab);
    if (file === undefined) {
      return;
    }
    this.pdfTabs.delete(tab);
    this.closedPdfTabs.delete(tab);
    this.closedPdfTabs.set(tab, file);
    while (this.closedPdfTabs.size > maxClosedPdfTabs) {
      const oldest = this.closedPdfTabs.keys().next().value;
      if (oldest === undefined) {
        break;
      }
      this.closedPdfTabs.delete(oldest);
    }
  }

  clear(): void {
    this.pdfTabs.clear();
    this.closedPdfTabs.clear();
  }

  private viewedPdf(page: Page, tab: unknown, fingerprint: unknown) {
    const viewing = this.pages.shown.get(page)?.viewing;
    return viewing !== undefined &&
      viewing.tab === tab &&
      isPdf(viewing.file) &&
      isPdfFingerprint(fingerprint)
      ? { file: viewing.file, fingerprint }
      : undefined;
  }

  async readPdfPlace(
    page: Page,
    {
      tab,
      fingerprint,
      request,
    }: Extract<ViewerToHost, { type: 'readPdfPlace' }>,
  ): Promise<void> {
    const viewed = this.viewedPdf(page, tab, fingerprint);
    if (viewed === undefined || !Number.isSafeInteger(request)) {
      return;
    }
    const place = await this.access.pdfPlaces
      .of(viewed.fingerprint)
      .catch(() => undefined);
    post(page, {
      type: 'pdfPlace',
      tab,
      request,
      ...(place !== undefined && { place }),
    });
  }

  async savePdfPlace(
    _page: Page,
    {
      tab,
      fingerprint,
      place,
    }: Extract<ViewerToHost, { type: 'savePdfPlace' }>,
  ): Promise<void> {
    const file =
      typeof tab === 'string'
        ? (this.pdfTabs.get(tab) ?? this.closedPdfTabs.get(tab))
        : undefined;
    const checked = pdfPlaceOf(place);
    if (
      file === undefined ||
      !isPdfFingerprint(fingerprint) ||
      checked === undefined
    ) {
      return;
    }
    await this.access.pdfPlaces
      .save(fingerprint, checked, file)
      .catch(() => undefined);
  }
}
