import { strings } from '../../../lib/shared/strings';
import { postTool, type Page } from '../../../shell/main/toolContract';
import {
  maxFindLength,
  withinMarkdownFindBudget,
  type ViewerToHost,
} from '../shared/protocol';
import { isTextEncoding } from '../../../components/encodings/shared/textEncodings';
import { readingFile } from '../../../lib/main/fileBlocks';
import { findInFile } from '../../../components/encodings/main/textFind';
import { isSearchOptions } from '../../../lib/shared/searchOptions';
import { maxMatches } from '../../../lib/shared/textMatches';
import { reasonOf } from '../../../lib/main/reasons';
import { findProgressEvery } from '../../../components/viewer/main/pagedReader';
import type { ViewerPages } from './pages';
import type { PatternSearch } from '../../../lib/main/patternSearch';

export class ViewerFind {
  constructor(
    private readonly pages: ViewerPages,
    private readonly patterns: PatternSearch,
    private readonly tooSlow: (page: Page) => void,
  ) {}

  async findText(
    page: Page,
    {
      tab,
      request,
      encoding,
      query,
      options,
    }: Extract<ViewerToHost, { type: 'findText' }>,
  ): Promise<void> {
    const showing = this.pages.shown.get(page);
    const viewing = showing?.viewing;
    if (
      showing === undefined ||
      viewing === undefined ||
      viewing.tab !== tab ||
      !Number.isSafeInteger(request) ||
      !isTextEncoding(encoding) ||
      typeof query !== 'string' ||
      query.length > maxFindLength ||
      !isSearchOptions(options)
    ) {
      return;
    }
    showing.finding?.abort();
    const finding = new AbortController();
    showing.finding = finding;
    showing.findingRequest = request;
    let told = Date.now();
    let failed: unknown;
    const found = await readingFile(viewing.file, (read) =>
      findInFile(read, viewing.size, query, options, encoding, {
        signal: finding.signal,
        patterns: this.patterns,
        onChunk: (matches) => {
          if (Date.now() - told >= findProgressEvery) {
            told = Date.now();
            postTool.viewer(page, {
              type: 'found',
              tab,
              request,
              matches: [...matches],
              capped: false,
              done: false,
            });
          }
        },
      }),
    ).catch((error: unknown) => {
      failed = error;
      return undefined;
    });
    if (finding.signal.aborted) {
      return;
    }
    showing.finding = undefined;
    showing.findingRequest = undefined;
    if (found === undefined) {
      if (
        failed !== undefined &&
        this.pages.shown.get(page)?.viewing === viewing
      ) {
        postTool.viewer(page, {
          type: 'viewing',
          tab,
          size: undefined,
          error: strings.textFile.couldNotRead(viewing.file, reasonOf(failed)),
        });
      }
      return;
    }
    postTool.viewer(page, {
      type: 'found',
      tab,
      request,
      matches: found.matches,
      capped: found.capped,
      done: true,
    });
    if (found.slow === true) {
      this.tooSlow(page);
    }
  }

  async findMarkdown(
    page: Page,
    {
      tab,
      request,
      texts,
      query,
      options,
    }: Extract<ViewerToHost, { type: 'findMarkdown' }>,
  ): Promise<void> {
    const showing = this.pages.shown.get(page);
    const viewing = showing?.viewing;
    if (
      showing === undefined ||
      viewing === undefined ||
      viewing.tab !== tab ||
      !Number.isSafeInteger(request) ||
      typeof query !== 'string' ||
      query.length > maxFindLength ||
      !isSearchOptions(options)
    ) {
      return;
    }
    if (!withinMarkdownFindBudget(texts)) {
      postTool.viewer(page, {
        type: 'foundMarkdown',
        tab,
        request,
        ranges: [],
      });
      return;
    }
    showing.finding?.abort();
    const finding = new AbortController();
    showing.finding = finding;
    showing.findingRequest = request;
    const found = await this.patterns
      .ranges(texts, query, options, finding.signal, maxMatches)
      .catch(() => 'stopped' as const);
    if (finding.signal.aborted) {
      return;
    }
    showing.finding = undefined;
    showing.findingRequest = undefined;
    if (found === 'stopped') {
      postTool.viewer(page, {
        type: 'foundMarkdown',
        tab,
        request,
        ranges: [],
      });
      return;
    }
    if (found === 'slow') {
      postTool.viewer(page, {
        type: 'foundMarkdown',
        tab,
        request,
        ranges: [],
        slow: true,
      });
      this.tooSlow(page);
      return;
    }
    postTool.viewer(page, {
      type: 'foundMarkdown',
      tab,
      request,
      ranges: found,
    });
  }

  stopFind(
    page: Page,
    message: Extract<ViewerToHost, { type: 'stopFind' }>,
  ): void {
    const showing = this.pages.shown.get(page);
    if (
      showing?.findingRequest !== undefined &&
      message.request === showing.findingRequest &&
      message.tab === showing.viewing?.tab
    ) {
      showing.finding?.abort();
      showing.finding = undefined;
      showing.findingRequest = undefined;
    }
  }
}
