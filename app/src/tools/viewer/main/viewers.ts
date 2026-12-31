import { byteOrderMarkOf } from '../../../components/encodings/shared/byteOrderMarks';
import type { FileTabSize } from '../../../lib/shared/tabSize';
import { strings } from '../../../lib/shared/strings';
import { postTool, type Page } from '../../../shell/main/toolContract';
import {
  maxBytesAsked,
  maxLineIndexBytes,
  maxRowsAsked,
  type ViewerToHost,
} from '../shared/protocol';
import { maxColoredBytes } from '../../../components/syntax/shared/colorLimit';
import {
  isTextEncoding,
  type TextEncoding,
} from '../../../components/encodings/shared/textEncodings';
import type { WatchFolder } from '../../../lib/main/watch';
import { sampledVersionOf } from '../../../lib/main/fileVersions';
import {
  lineStartsIn,
  readBudgetBytes,
  rowsBefore,
  rowsFrom,
  rowStartAt,
} from '../../../components/viewer/main/textRows';
import { codingOf } from '../../../components/encodings/main/textCodings';
import {
  isUtf8,
  looksBinary,
  utf16Order,
  utf8CheckBytes,
} from '../../../components/encodings/main/encodingDetection';
import {
  blockCache,
  openRegularFile,
  readingFile,
  readWithinLimit,
} from '../../../lib/main/fileBlocks';
import { reasonOf } from '../../../lib/main/reasons';
import { PacedReads } from './pacedReads';
import type { Showing, ViewerPages } from './pages';

const longestRest = 1000;

const bytesPerMillisecondOfRest = 50_000;

export interface ViewersAccess {
  readonly codePage: () => Promise<TextEncoding>;
  readonly fileTabSize: (file: string) => Promise<FileTabSize | undefined>;
  readonly watch: WatchFolder;
}

export class Viewers {
  constructor(
    private readonly access: ViewersAccess,
    private readonly pages: ViewerPages,
    private readonly hiddenParts: (file: string) => Promise<readonly boolean[]>,
    private readonly viewed: (
      page: Page,
      tab: string,
      file: string,
      version: string,
    ) => void,
  ) {}

  private async inspect(
    file: string,
    read: string,
  ): Promise<{
    readonly size: number;
    readonly version: string;
    readonly binary: boolean;
    readonly detected: TextEncoding | undefined;
    readonly hidden: readonly boolean[];
  }> {
    const { handle, stats } = await openRegularFile(read);
    const size = Number(stats.size);
    let version: string;
    let first: Buffer;
    try {
      version = await sampledVersionOf(handle, stats);
      const buffer = Buffer.alloc(Math.min(utf8CheckBytes, size));
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
      first = buffer.subarray(0, bytesRead);
    } finally {
      await handle.close();
    }
    const hidden = await this.hiddenParts(file);
    const utf = byteOrderMarkOf(first) ?? utf16Order(first);
    const binary = utf === undefined && looksBinary(first);
    const detected =
      utf ??
      (binary || isUtf8(first, size <= first.length)
        ? undefined
        : await this.access.codePage());
    return { size, version, binary, detected, hidden };
  }

  async startViewing(
    page: Page,
    tab: string,
    file: string,
    read = file,
    tabSizeFile = file,
  ): Promise<void> {
    const showing = this.pages.shown.get(page);
    if (showing?.tab !== tab) {
      return;
    }
    const current = () => this.pages.shown.get(page) === showing;
    let refreshes = 0;
    let refreshed = false;
    const reads = new PacedReads(async () => {
      const forced = refreshed;
      refreshed = false;
      let next: Awaited<ReturnType<Viewers['inspect']>>;
      try {
        next = await this.inspect(file, read);
      } catch (error) {
        if (current()) {
          postTool.viewer(page, {
            type: 'viewing',
            tab,
            size: undefined,
            error: strings.textFile.couldNotRead(file, reasonOf(error)),
          });
        }
        return 0;
      }
      if (!current()) {
        return 0;
      }
      if (showing.viewing === undefined) {
        showing.viewing = {
          tab,
          file: read,
          size: next.size,
          binary: next.binary,
          blocks: blockCache(),
        };
      } else {
        showing.viewing.blocks.forget();
        showing.viewing.size = next.size;
        showing.viewing.binary = next.binary;
      }
      const effectiveVersion = forced
        ? `${next.version} ${++refreshes}`
        : next.version;
      this.viewed(page, tab, file, effectiveVersion);
      postTool.viewer(page, {
        type: 'viewing',
        tab,
        size: next.size,
        version: effectiveVersion,
        binary: next.binary,
        hidden: next.hidden,
        ...(next.detected !== undefined && { detected: next.detected }),
      });
      return Math.min(longestRest, next.size / bytesPerMillisecondOfRest);
    });
    const stopWatching = this.access.watch(read, () => reads.changed());
    showing.following = {
      stop: () => {
        stopWatching();
        reads.stop();
      },
      refresh: () => {
        refreshed = true;
        void reads.now();
      },
    };
    await reads.now();
    if (!current()) {
      return;
    }
    await this.postTabSize(page, showing, tabSizeFile);
  }

  async postTabSize(page: Page, showing: Showing, file: string): Promise<void> {
    const tabSize = await this.access.fileTabSize(file);
    if (this.pages.shown.get(page) === showing) {
      postTool.viewer(page, {
        type: 'tabSize',
        tab: showing.tab,
        ...(tabSize && { tabSize }),
      });
    }
  }

  async readBytes(
    page: Page,
    message: Extract<ViewerToHost, { type: 'readBytes' }>,
  ): Promise<void> {
    const viewing = this.pages.shown.get(page)?.viewing;
    const { tab, request, start, length } = message;
    if (
      viewing === undefined ||
      viewing.tab !== tab ||
      !Number.isSafeInteger(request) ||
      !Number.isSafeInteger(start) ||
      start < 0 ||
      !Number.isInteger(length) ||
      length < 0 ||
      length > maxBytesAsked
    ) {
      return;
    }
    if (start >= viewing.size || length === 0) {
      postTool.viewer(page, {
        type: 'bytes',
        tab,
        request,
        start,
        data: [],
      });
      return;
    }
    const boundedLength = Math.min(length, viewing.size - start);
    const { blocks } = viewing;
    try {
      const data = await readingFile(viewing.file, (read) =>
        blocks.reader(read)(start, boundedLength),
      );
      postTool.viewer(page, {
        type: 'bytes',
        tab,
        request,
        start,
        data: [...data],
      });
    } catch (error) {
      if (this.pages.shown.get(page)?.viewing === viewing) {
        postTool.viewer(page, {
          type: 'viewing',
          tab,
          size: undefined,
          error: strings.textFile.couldNotRead(viewing.file, reasonOf(error)),
        });
      }
    }
  }

  async readText(
    page: Page,
    { tab, request, encoding }: Extract<ViewerToHost, { type: 'readText' }>,
  ): Promise<void> {
    const viewing = this.pages.shown.get(page)?.viewing;
    if (
      viewing === undefined ||
      viewing.tab !== tab ||
      !Number.isSafeInteger(request) ||
      !isTextEncoding(encoding)
    ) {
      return;
    }
    const read =
      viewing.size > maxColoredBytes
        ? undefined
        : await readWithinLimit(viewing.file, maxColoredBytes).catch(
            () => undefined,
          );
    const bytes = read?.bytes;
    const text =
      bytes === undefined
        ? undefined
        : new TextDecoder(encoding, { ignoreBOM: true }).decode(bytes);
    const lineStarts =
      bytes !== undefined &&
      text !== undefined &&
      encoding === 'utf-8' &&
      text.includes('\ufffd')
        ? lineStartsIn(bytes, codingOf(encoding))
        : undefined;
    postTool.viewer(page, {
      type: 'text',
      tab,
      request,
      text,
      ...(lineStarts !== undefined && { lineStarts }),
    });
  }

  async readLineStarts(
    page: Page,
    {
      tab,
      request,
      encoding,
    }: Extract<ViewerToHost, { type: 'readLineStarts' }>,
  ): Promise<void> {
    const viewing = this.pages.shown.get(page)?.viewing;
    if (
      viewing === undefined ||
      viewing.tab !== tab ||
      !Number.isSafeInteger(request) ||
      !isTextEncoding(encoding)
    ) {
      return;
    }
    const bytes =
      viewing.size > maxLineIndexBytes
        ? undefined
        : await readWithinLimit(viewing.file, maxLineIndexBytes)
            .then((read) => read.bytes)
            .catch(() => undefined);
    postTool.viewer(page, {
      type: 'lineStarts',
      tab,
      request,
      size: bytes?.length ?? viewing.size,
      starts: bytes && lineStartsIn(bytes, codingOf(encoding)),
    });
  }

  async readRows(
    page: Page,
    message: Extract<ViewerToHost, { type: 'readRows' }>,
  ): Promise<void> {
    const viewing = this.pages.shown.get(page)?.viewing;
    const { request, anchor, exact, before, after, least, encoding } = message;
    const counts = [before, after, least].every(
      (count) => Number.isInteger(count) && count >= 0 && count <= maxRowsAsked,
    );
    if (
      viewing === undefined ||
      viewing.tab !== message.tab ||
      !Number.isSafeInteger(request) ||
      !Number.isSafeInteger(anchor) ||
      anchor < 0 ||
      typeof exact !== 'boolean' ||
      !isTextEncoding(encoding) ||
      !counts
    ) {
      return;
    }
    const { size, blocks } = viewing;
    try {
      const [earlier, later] = await readingFile(
        viewing.file,
        async (direct) => {
          const read = blocks.reader(direct);
          const coding = codingOf(encoding);
          const start = exact
            ? Math.min(anchor, size)
            : await rowStartAt(read, Math.min(anchor, size), coding);
          const budget = {
            least,
            bytes: readBudgetBytes,
            floor: Math.ceil(least / 3),
          };
          return Promise.all([
            rowsBefore(read, size, start, before, coding, budget),
            rowsFrom(read, size, start, after, coding, budget),
          ]);
        },
      );
      postTool.viewer(page, {
        type: 'rows',
        tab: viewing.tab,
        request,
        size,
        rows: [...earlier, ...later],
        anchorIndex: earlier.length,
      });
    } catch (error) {
      if (this.pages.shown.get(page)?.viewing === viewing) {
        postTool.viewer(page, {
          type: 'viewing',
          tab: viewing.tab,
          size: undefined,
          error: strings.textFile.couldNotRead(viewing.file, reasonOf(error)),
        });
      }
    }
  }
}
