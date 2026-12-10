import { byteOrderMarkOf } from '../../../components/encodings/shared/byteOrderMarks';
import type { FileTabSize } from '../../../lib/shared/tabSize';
import { fs } from '../../../lib/main/files';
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
import { sampledVersion } from '../../../lib/main/fileVersions';
import {
  lineStartsIn,
  readBudgetBytes,
  rowsBefore,
  rowsFrom,
  rowStartAt,
} from '../../../components/viewer/main/textRows';
import { codingOf } from '../../../components/encodings/main/textCodings';
import {
  firstBytes,
  isUtf8,
  looksBinary,
  utf16Order,
} from '../../../components/encodings/main/encodingDetection';
import { blockCache, readingFile } from '../../../lib/main/fileBlocks';
import { reasonOf } from '../../../lib/main/reasons';
import type { ViewerPages } from './pages';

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
    private readonly viewed: (tab: string, file: string) => void,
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
    const stats = await fs.promises.stat(read, { bigint: true });
    const hidden = await this.hiddenParts(file);
    const size = Number(stats.size);
    const version = await sampledVersion(read, stats);
    const first = await firstBytes(read);
    const binary = looksBinary(first);
    const detected =
      byteOrderMarkOf(first) ??
      utf16Order(first) ??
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
  ): Promise<void> {
    const showing = this.pages.shown.get(page);
    if (showing === undefined) {
      return;
    }
    const asked = ++showing.viewingsAsked;
    const current = () =>
      this.pages.shown.get(page) === showing &&
      showing.viewingsAsked === asked &&
      showing.tab === tab;
    let initial: Awaited<ReturnType<Viewers['inspect']>>;
    try {
      initial = await this.inspect(file, read);
    } catch (error) {
      if (current()) {
        postTool.viewer(page, {
          type: 'viewing',
          tab,
          size: undefined,
          error: strings.textFile.couldNotRead(file, reasonOf(error)),
        });
      }
      return;
    }
    if (!current()) {
      return;
    }
    let refreshes = 0;
    let reads = 0;
    let forceVersion = false;
    const readAgain = (refreshed: boolean) => {
      const readNumber = ++reads;
      if (refreshed) {
        forceVersion = true;
      }
      void this.inspect(file, read).then(
        (next) => {
          if (
            readNumber === reads &&
            showing.viewing === viewing &&
            this.pages.shown.get(page) === showing
          ) {
            const forced = forceVersion;
            forceVersion = false;
            viewing.blocks.forget();
            viewing.size = next.size;
            viewing.binary = next.binary;
            postTool.viewer(page, {
              type: 'viewing',
              tab,
              size: next.size,
              version: forced ? `${next.version} ${++refreshes}` : next.version,
              binary: next.binary,
              hidden: next.hidden,
              ...(next.detected !== undefined && { detected: next.detected }),
            });
          }
        },
        (error: unknown) => {
          if (
            readNumber === reads &&
            showing.viewing === viewing &&
            this.pages.shown.get(page) === showing
          ) {
            forceVersion = false;
            postTool.viewer(page, {
              type: 'viewing',
              tab,
              size: undefined,
              error: strings.textFile.couldNotRead(file, reasonOf(error)),
            });
          }
        },
      );
    };
    const viewing = {
      tab,
      file: read,
      size: initial.size,
      binary: initial.binary,
      blocks: blockCache(),
      stop: this.access.watch(read, () => readAgain(false)),
      refresh: () => readAgain(true),
    };
    showing.finding?.abort();
    showing.finding = undefined;
    showing.viewing = viewing;
    this.viewed(tab, file);
    postTool.viewer(page, {
      type: 'viewing',
      tab,
      size: initial.size,
      version: initial.version,
      binary: initial.binary,
      hidden: initial.hidden,
      ...(initial.detected !== undefined && { detected: initial.detected }),
    });
    const tabSize = await this.access.fileTabSize(file);
    if (current()) {
      postTool.viewer(page, {
        type: 'tabSize',
        tab,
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
    const { blocks } = viewing;
    try {
      const data = await readingFile(viewing.file, (read) =>
        blocks.reader(read)(start, length),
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
    const text =
      viewing.size > maxColoredBytes
        ? undefined
        : await fs.promises
            .readFile(viewing.file)
            .then((bytes) =>
              new TextDecoder(encoding, { ignoreBOM: true }).decode(bytes),
            )
            .catch(() => undefined);
    postTool.viewer(page, { type: 'text', tab, request, text });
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
        : await fs.promises.readFile(viewing.file).catch(() => undefined);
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
          const budget = { least, bytes: readBudgetBytes };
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
