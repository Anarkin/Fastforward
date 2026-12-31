import { postTool, type Page } from '../../../shell/main/toolContract';
import type { ViewerToHost } from '../shared/protocol';
import { isPdf, isPdfFingerprint, pdfPlaceOf } from '../shared/pdf';
import type { PdfPlaceStore } from './pdfPlaces';
import type { ViewerPages } from './pages';

export interface ViewedPdfPlacesAccess {
  readonly pdfPlaces: PdfPlaceStore;
}

const maxRetiredPdfTabs = 64;

interface PdfTab {
  readonly tab: string;
  page: Page;
  file: string;
  version: string;
  fingerprint?: string | undefined;
}

const retiredKey = (tab: string, version: string): string =>
  `${tab}\0${version}`;

export class ViewedPdfPlaces {
  private readonly pdfTabs = new Map<string, PdfTab>();
  private readonly retiredPdfTabs = new Map<string, PdfTab>();

  constructor(
    private readonly access: ViewedPdfPlacesAccess,
    private readonly pages: ViewerPages,
  ) {}

  private retire(entry: PdfTab): void {
    const key = retiredKey(entry.tab, entry.version);
    this.retiredPdfTabs.delete(key);
    this.retiredPdfTabs.set(key, entry);
    while (this.retiredPdfTabs.size > maxRetiredPdfTabs) {
      const oldest = this.retiredPdfTabs.keys().next().value;
      if (oldest === undefined) {
        break;
      }
      this.retiredPdfTabs.delete(oldest);
    }
  }

  viewed(page: Page, tab: string, file: string, version: string): void {
    const existing = this.pdfTabs.get(tab);
    if (isPdf(file)) {
      if (
        existing !== undefined &&
        existing.file === file &&
        existing.version === version
      ) {
        this.pdfTabs.set(tab, {
          tab,
          page,
          file,
          version,
          fingerprint: existing.fingerprint,
        });
        return;
      }
      if (existing !== undefined) {
        this.retire(existing);
      }
      const key = retiredKey(tab, version);
      const restored = this.retiredPdfTabs.get(key);
      this.retiredPdfTabs.delete(key);
      const fingerprint =
        restored !== undefined &&
        restored.page === page &&
        restored.file === file
          ? restored.fingerprint
          : undefined;
      this.pdfTabs.set(tab, { tab, page, file, version, fingerprint });
    } else if (existing !== undefined) {
      this.retire(existing);
      this.pdfTabs.delete(tab);
    }
  }

  closed(tab: string): void {
    const entry = this.pdfTabs.get(tab);
    if (entry === undefined) {
      return;
    }
    this.pdfTabs.delete(tab);
    this.retire(entry);
  }

  clear(): void {
    this.pdfTabs.clear();
    this.retiredPdfTabs.clear();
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
      version,
      fingerprint,
      place,
    }: Extract<ViewerToHost, { type: 'savePdfPlace' }>,
  ): Promise<void> {
    const active = typeof tab === 'string' ? this.pdfTabs.get(tab) : undefined;
    const entry =
      typeof tab === 'string' && typeof version === 'string'
        ? active?.version === version
          ? active
          : this.retiredPdfTabs.get(retiredKey(tab, version))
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
