import type { Page } from '../../../shell/main/toolContract';
import {
  isTextEncoding,
  type TextEncoding,
} from '../../../components/encodings/shared/textEncodings';
import type { CopiedAs, ViewerToHost } from '../shared/protocol';
import type { ViewerPages } from './pages';
import type { Viewers } from './viewers';
import type { ViewerFind } from './find';
import type { ViewedPdfPlaces } from './viewedPdfPlaces';

const copiedAs: readonly unknown[] = ['text', 'hex', 'bytes'];

export interface ViewerMessageDeps {
  readonly pages: ViewerPages;
  readonly viewers: Viewers;
  readonly find: ViewerFind;
  readonly pdfPlaces: ViewedPdfPlaces;
  readonly editViewed: (
    page: Page,
    tab: string,
    at: { readonly byte: number; readonly encoding?: TextEncoding },
  ) => Promise<void>;
  readonly editTabSizeSource: (page: Page, tab: string) => Promise<void>;
  readonly chooseVersion: (
    page: Page,
    tab: string,
    rev: string | undefined,
  ) => Promise<void>;
  readonly compareVersions: (page: Page, tab: string) => Promise<void>;
  readonly refresh: (page: Page, tab: string) => Promise<void>;
  readonly copyWhole: (
    page: Page,
    as: CopiedAs,
    encoding: TextEncoding,
  ) => Promise<void>;
}

export class ViewerMessages {
  constructor(private readonly deps: ViewerMessageDeps) {}

  receive(page: Page, message: ViewerToHost): Promise<void> {
    const {
      pages,
      viewers,
      find,
      pdfPlaces,
      editViewed,
      editTabSizeSource,
      chooseVersion,
      compareVersions,
      refresh,
      copyWhole,
    } = this.deps;
    switch (message.type) {
      case 'readRows':
        return viewers.readRows(page, message);
      case 'readText':
        return viewers.readText(page, message);
      case 'readLineStarts':
        return viewers.readLineStarts(page, message);
      case 'readBytes':
        return viewers.readBytes(page, message);
      case 'findText':
        return find.findText(page, message);
      case 'findMarkdown':
        return find.findMarkdown(page, message);
      case 'stopFind':
        find.stopFind(page, message);
        return Promise.resolve();
      case 'readPdfPlace':
        return pdfPlaces.readPdfPlace(page, message);
      case 'savePdfPlace':
        return pdfPlaces.savePdfPlace(page, message);
      case 'editTabSizeSource':
        return pages.shown.get(page)?.tab === message.tab
          ? editTabSizeSource(page, message.tab)
          : Promise.resolve();
      case 'editViewed': {
        const { tab, at, encoding } = message;
        if (
          pages.shown.get(page)?.tab !== tab ||
          !Number.isSafeInteger(at) ||
          at < 0 ||
          (encoding !== undefined && !isTextEncoding(encoding))
        ) {
          return Promise.resolve();
        }
        return editViewed(page, tab, {
          byte: at,
          ...(encoding !== undefined && { encoding }),
        });
      }
      case 'chooseVersion': {
        const { tab, rev } = message;
        return pages.shown.get(page)?.tab !== tab ||
          (rev !== undefined && typeof rev !== 'string')
          ? Promise.resolve()
          : chooseVersion(page, tab, rev);
      }
      case 'compareVersions':
        return pages.shown.get(page)?.tab === message.tab
          ? compareVersions(page, message.tab)
          : Promise.resolve();
      case 'refresh':
        return refresh(page, message.tab);
      case 'copyWhole': {
        const { tab, as, encoding } = message;
        return pages.shown.get(page)?.viewing?.tab === tab &&
          copiedAs.includes(as) &&
          isTextEncoding(encoding)
          ? copyWhole(page, as, encoding)
          : Promise.resolve();
      }
      default: {
        message satisfies never;
        return Promise.resolve();
      }
    }
  }
}
