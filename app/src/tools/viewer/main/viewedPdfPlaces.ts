import { postTool, type Page } from '../../../shell/main/toolContract';
import type { ViewerToHost } from '../shared/protocol';
import { isPdf, isPdfFingerprint, pdfPlaceOf } from '../shared/pdf';
import type { PdfPlaceStore } from './pdfPlaces';
import type { ViewerPages } from './pages';

export interface ViewedPdfPlacesAccess {
  readonly pdfPlaces: PdfPlaceStore;
}

const maxClosedPdfTabs = 64;

interface PdfTab {
  page: Page;
  file: string;
  version: string;
  fingerprint?: string | undefined;
}

export class ViewedPdfPlaces {
  private readonly pdfTabs = new Map<string, PdfTab>();
  private readonly closedPdfTabs = new Map<string, PdfTab>();

  constructor(
    private readonly access: ViewedPdfPlacesAccess,
    private readonly pages: ViewerPages,
  ) {}

  viewed(page: Page, tab: string, file: string, version: string): void {
    this.closedPdfTabs.delete(tab);
    if (isPdf(file)) {
      const existing = this.pdfTabs.get(tab);
      const fingerprint =
        existing !== undefined &&
        existing.file === file &&
        existing.version === version
          ? existing.fingerprint
          : undefined;
      this.pdfTabs.set(tab, { page, file, version, fingerprint });
    } else {
      this.pdfTabs.delete(tab);
    }
  }

  closed(tab: string): void {
    const entry = this.pdfTabs.get(tab);
    if (entry === undefined) {
      return;
    }
    this.pdfTabs.delete(tab);
    this.closedPdfTabs.delete(tab);
    this.closedPdfTabs.set(tab, entry);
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
    postTool.viewer(page, {
      type: 'pdfPlace',
      tab,
      request,
      ...(place !== undefined && { place }),
    });
  }

  async savePdfPlace(
    page: Page,
    {
      tab,
      fingerprint,
      place,
    }: Extract<ViewerToHost, { type: 'savePdfPlace' }>,
  ): Promise<void> {
    const entry =
      typeof tab === 'string'
        ? (this.pdfTabs.get(tab) ?? this.closedPdfTabs.get(tab))
        : undefined;
    const checked = pdfPlaceOf(place);
    if (
      entry === undefined ||
      entry.page !== page ||
      !isPdfFingerprint(fingerprint) ||
      checked === undefined ||
      (entry.fingerprint !== undefined && entry.fingerprint !== fingerprint)
    ) {
      return;
    }
    entry.fingerprint = fingerprint;
    await this.access.pdfPlaces
      .save(fingerprint, checked, entry.file)
      .catch(() => undefined);
  }
}
