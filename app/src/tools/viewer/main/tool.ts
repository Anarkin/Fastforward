import { inThread, type PatternSearch } from '../../../lib/main/patternSearch';
import type { Search } from '../../../lib/shared/searchOptions';
import type { FileTabSize } from '../../../lib/shared/tabSize';
import {
  viewerToHostDecoder,
  viewVersion,
  type CopiedAs,
} from '../shared/protocol';
import * as path from 'node:path';
import type { TextEncoding } from '../../../components/encodings/shared/textEncodings';
import {
  postTool,
  unattachedShell,
  type Page,
  type ShellAccess,
  type Tab,
  type TabName,
  type Tool,
} from '../../../shell/main/toolContract';
import type { FileHistoryListed } from '../../../components/versions/shared/versions';
import type { WatchFolder } from '../../../lib/main/watch';
import { ViewerPages, type Showing } from './pages';
import { Viewers } from './viewers';
import { ViewerFind } from './find';
import { ViewedPdfPlaces } from './viewedPdfPlaces';
import type { PdfPlaceStore } from './pdfPlaces';
import { ViewerMessages } from './messages';
import { wholeCopy } from '../../../components/viewer/main/wholeCopies';
import { Serving, type VersionCopy } from './serving';
import { strings } from '../../../lib/shared/strings';
import { shortHash } from '../../../lib/shared/hashes';
import type { FileVersion } from '../../../shell/main/savedTabs';
import { fs } from '../../../lib/main/files';
import { sameRoot } from '../../../lib/main/paths';
import { reasonOf } from '../../../lib/main/reasons';
import type { Reach } from '../../../lib/main/webReach';
import { MarkdownWebImages, webImage } from './webImages';

export interface ViewerAccess {
  readonly copy: (text: string) => void;
  readonly codePage: () => Promise<TextEncoding>;
  readonly fileTabSize: (file: string) => Promise<FileTabSize | undefined>;
  readonly watch: WatchFolder;
  readonly pdfPlaces: PdfPlaceStore;
  readonly hiddenParts: (file: string) => Promise<readonly boolean[]>;
  readonly editViewed: (
    page: Page,
    file: string,
    at: { readonly byte: number; readonly encoding?: TextEncoding },
  ) => Promise<void>;
  readonly closed: (file: string) => void;
  readonly versionCopy: (file: string, rev: string) => Promise<VersionCopy>;
  readonly fileHistory: (
    file: string,
  ) => Promise<FileHistoryListed | undefined>;
  readonly compareHistory: (
    page: Page,
    file: string,
    rev: string | undefined,
  ) => Promise<void>;
  readonly patterns?: PatternSearch;
  readonly webReach?: Reach;
  readonly viewedFiles?: string;
}

export class ViewerTool implements Tool {
  readonly viewVersion = viewVersion;
  private shell: ShellAccess = unattachedShell;
  private readonly pages = new ViewerPages();
  private readonly pdfPlaces: ViewedPdfPlaces;
  private readonly viewers: Viewers;
  private readonly messages: ViewerMessages;
  private readonly serving: Serving;
  private readonly webImages = new MarkdownWebImages();
  private readonly copies = new Map<
    string,
    { readonly root: string; readonly rev: string; readonly file: string }
  >();
  private readonly listed = new Map<string, FileHistoryListed>();
  private readonly starts = new Map<
    string,
    { readonly byte: number; readonly encoding?: TextEncoding }
  >();
  private readonly searches = new Map<string, Search>();

  constructor(private readonly access: ViewerAccess) {
    this.pdfPlaces = new ViewedPdfPlaces(access, this.pages);
    this.viewers = new Viewers(
      access,
      this.pages,
      (file) => access.hiddenParts(file),
      (page, tab, file, version) =>
        this.pdfPlaces.viewed(page, tab, file, version),
    );
    this.messages = new ViewerMessages({
      pages: this.pages,
      viewers: this.viewers,
      find: new ViewerFind(this.pages, access.patterns ?? inThread, (page) =>
        this.shell.notice(page, {
          level: 'error',
          message: strings.find.tooSlow,
        }),
      ),
      pdfPlaces: this.pdfPlaces,
      editViewed: (page, tab, at) => this.editViewed(page, tab, at),
      editTabSizeSource: (page, tab) => this.editTabSizeSource(page, tab),
      chooseVersion: (page, tab, rev) => this.chooseVersion(page, tab, rev),
      compareVersions: (page, tab) => this.compareVersions(page, tab),
      refresh: (page, tab) => this.refresh(page, tab),
      copyWhole: (page, as, encoding) => this.copyWhole(page, as, encoding),
    });
    this.serving = new Serving(
      () => this.shell.tabs(),
      (tab) => this.copyFileOf(tab),
      (file, rev) => access.versionCopy(file, rev),
      access.viewedFiles,
    );
  }

  attach(shell: ShellAccess): void {
    this.shell = shell;
  }

  ready(): void {}

  async show(page: Page, tab: Tab): Promise<void> {
    this.pages.stopShowing(page);
    for (const [other, showing] of this.pages.shown) {
      if (showing.tab === tab.id) {
        this.pages.stopShowing(other);
        postTool.viewer(other, { type: 'hide' });
      }
    }
    if (tab.root === undefined) {
      return;
    }
    const showing: Showing = { tab: tab.id };
    this.pages.shown.set(page, showing);
    if (tab.version === undefined || this.copyFileOf(tab) === undefined) {
      this.copies.delete(tab.id);
    }
    const start =
      tab.version === undefined ? this.takeStart(tab.root) : undefined;
    const search =
      tab.version === undefined ? this.takeSearch(tab.root) : undefined;
    postTool.viewer(page, {
      type: 'show',
      tab: tab.id,
      file: tab.root,
      ...(tab.version !== undefined && { version: tab.version.rev }),
      ...(start !== undefined && { at: start.byte }),
      ...(start?.encoding !== undefined && { encoding: start.encoding }),
      ...(search !== undefined && { search }),
    });
    const read =
      tab.version === undefined
        ? tab.root
        : await this.copyOf(page, showing, tab.root, tab.version);
    if (this.pages.shown.get(page) !== showing) {
      return;
    }
    if (read !== undefined) {
      if (tab.version !== undefined) {
        this.copies.set(tab.id, {
          root: tab.root,
          rev: tab.version.rev,
          file: read,
        });
      }
      await this.viewers.startViewing(
        page,
        tab.id,
        tab.root,
        read,
        tab.version?.file ?? tab.root,
      );
      if (this.pages.shown.get(page) !== showing) {
        return;
      }
    } else if (tab.version !== undefined) {
      this.copies.delete(tab.id);
    }
    await this.listVersions(page, showing, tab.version?.file ?? tab.root);
  }

  async viewEdited(
    page: Page,
    file: string,
    start: { readonly byte: number; readonly encoding?: TextEncoding },
  ): Promise<void> {
    if (!this.shell.shows('viewer', file)) {
      this.takeStart(file);
      this.starts.set(file, start);
    }
    await this.shell.open(page, 'viewer', [file], true);
  }

  private takeStart(
    file: string,
  ): { readonly byte: number; readonly encoding?: TextEncoding } | undefined {
    for (const [key, start] of this.starts) {
      if (sameRoot(key, file)) {
        this.starts.delete(key);
        return start;
      }
    }
    return undefined;
  }

  async viewFound(page: Page, file: string, search: Search): Promise<void> {
    this.takeSearch(file);
    this.searches.set(file, search);
    await this.shell.open(page, 'viewer', [file], true);
  }

  private takeSearch(file: string): Search | undefined {
    for (const [key, search] of this.searches) {
      if (sameRoot(key, file)) {
        this.searches.delete(key);
        return search;
      }
    }
    return undefined;
  }

  private async listVersions(
    page: Page,
    showing: Showing,
    file: string,
  ): Promise<void> {
    const [history, onDisk] = await Promise.all([
      this.access.fileHistory(file).catch(() => undefined),
      fs.promises.stat(file).then(
        (stats) => stats.isFile(),
        () => false,
      ),
    ]);
    if (this.pages.shown.get(page) !== showing) {
      return;
    }
    if (history === undefined || history.versions.length === 0) {
      if (this.listed.delete(showing.tab)) {
        postTool.viewer(page, {
          type: 'versions',
          tab: showing.tab,
          versions: [],
          staged: false,
          changed: false,
          onDisk,
        });
      }
      return;
    }
    this.listed.set(showing.tab, history);
    postTool.viewer(page, {
      type: 'versions',
      tab: showing.tab,
      versions: history.versions,
      staged: history.staged,
      changed: history.changed,
      onDisk,
    });
  }

  private async refresh(page: Page, id: string): Promise<void> {
    const showing = this.pages.shown.get(page);
    if (showing?.tab !== id) {
      return;
    }
    const tab = this.shell.tabs().find((each) => each.id === id);
    if (tab?.version === undefined) {
      showing.following?.refresh();
      if (tab?.root !== undefined) {
        await Promise.all([
          this.viewers.postTabSize(page, showing, tab.root),
          this.listVersions(page, showing, tab.root),
        ]);
      }
    } else {
      await this.show(page, tab);
    }
  }

  private compareVersions(page: Page, id: string): Promise<void> {
    const tab = this.shell.tabs().find((each) => each.id === id);
    return tab?.root === undefined
      ? Promise.resolve()
      : this.access.compareHistory(
          page,
          tab.version?.file ?? tab.root,
          tab.version?.rev,
        );
  }

  private async chooseVersion(
    page: Page,
    id: string,
    rev: string | undefined,
  ): Promise<void> {
    const tab = this.shell.tabs().find((each) => each.id === id);
    const listed = this.listed.get(id);
    if (tab?.root === undefined || listed === undefined) {
      return;
    }
    const file = tab.version?.file ?? tab.root;
    const chosen =
      rev === undefined
        ? { root: file, version: undefined }
        : rev === 'index'
          ? listed.staged
            ? { root: file, version: { rev, file } }
            : undefined
          : listed.versions
              .filter((each) => each.rev === rev && !each.gone)
              .map((each) => ({ root: each.path, version: { rev, file } }))
              .at(0);
    if (chosen === undefined) {
      return;
    }
    this.shell.setVersion(id, chosen.root, chosen.version);
    const { version: _was, ...kept } = tab;
    await this.show(page, {
      ...kept,
      root: chosen.root,
      ...(chosen.version !== undefined && { version: chosen.version }),
    });
  }

  private async copyOf(
    page: Page,
    showing: Showing,
    file: string,
    version: FileVersion,
  ): Promise<string | undefined> {
    const copy = await this.access
      .versionCopy(file, version.rev)
      .catch((): VersionCopy => ({ kind: 'missing' }));
    if (this.pages.shown.get(page) !== showing) {
      return undefined;
    }
    if (copy.kind === 'file') {
      return copy.file;
    }
    postTool.viewer(page, {
      type: 'viewing',
      tab: showing.tab,
      size: undefined,
      error:
        copy.kind === 'tooLarge'
          ? strings.diff.viewTooLarge(file)
          : strings.diff.viewMissing(file),
    });
    return undefined;
  }

  shows(page: Page, tab: Tab): boolean {
    return this.pages.shown.get(page)?.tab === tab.id;
  }

  hide(page: Page): void {
    if (this.pages.shown.has(page)) {
      this.pages.stopShowing(page);
      postTool.viewer(page, { type: 'hide' });
    }
  }

  preload(): Promise<void> {
    return Promise.resolve();
  }

  closed(page: Page, tab: Tab): void {
    postTool.viewer(page, { type: 'closed', tab: tab.id });
    for (const [shownIn, showing] of this.pages.shown) {
      if (showing.tab === tab.id) {
        this.pages.stopShowing(shownIn);
      }
    }
    this.copies.delete(tab.id);
    this.listed.delete(tab.id);
    this.pdfPlaces.closed(tab.id);
    if (tab.root !== undefined) {
      this.access.closed(tab.root);
    }
  }

  receive(page: Page, raw: unknown): Promise<void> {
    const message = viewerToHostDecoder.decode(raw);
    return message === undefined
      ? Promise.resolve()
      : this.messages.receive(page, message);
  }

  refreshShown(): Promise<void> {
    return Promise.resolve();
  }

  names(tabs: readonly Tab[]): ReadonlyMap<string, TabName> {
    return new Map(
      tabs.flatMap((tab): [string, TabName][] =>
        tab.root === undefined
          ? []
          : [
              [
                tab.id,
                {
                  name: path.basename(tab.root),
                  ...(tab.version !== undefined &&
                    (tab.version.rev === 'index'
                      ? { folder: strings.versions.staged }
                      : {
                          folder: shortHash(tab.version.rev),
                          folderNamed: true as const,
                        })),
                },
              ],
            ],
      ),
    );
  }

  pathOf(tab: Tab): string | undefined {
    return tab.root;
  }

  visited(): void {}

  open(): Promise<void> {
    return Promise.resolve();
  }

  newTab(): Promise<void> {
    return Promise.resolve();
  }

  reloadSettings(): void {}

  quit(): void {
    for (const page of this.pages.shown.keys()) {
      this.pages.stopShowing(page);
    }
    this.copies.clear();
    this.listed.clear();
    this.starts.clear();
    this.searches.clear();
    this.pdfPlaces.clear();
  }

  file(url: URL, range: string | null): Promise<Response> {
    return this.serving.file(url, range);
  }

  private copyFileOf(tab: Tab): string | undefined {
    if (tab.root === undefined || tab.version === undefined) {
      return undefined;
    }
    const entry = this.copies.get(tab.id);
    return entry !== undefined &&
      entry.root === tab.root &&
      entry.rev === tab.version.rev
      ? entry.file
      : undefined;
  }

  webImage(url: URL): Promise<Response> {
    const reach = this.access.webReach;
    return reach === undefined
      ? Promise.resolve(new Response(strings.errors.notFound, { status: 404 }))
      : webImage(url, reach, async (tab, address) => {
          const viewer = this.shell
            .tabs()
            .find((each) => each.id === tab && each.tool === 'viewer');
          if (viewer?.root === undefined) {
            return false;
          }
          const read =
            viewer.version === undefined
              ? viewer.root
              : this.copyFileOf(viewer);
          if (read === undefined) {
            return false;
          }
          return this.webImages.references(viewer.root, read, address);
        });
  }

  private async editViewed(
    page: Page,
    tab: string,
    at: { readonly byte: number; readonly encoding?: TextEncoding },
  ): Promise<void> {
    const viewed = this.shell
      .tabs()
      .find((each) => each.id === tab && each.tool === 'viewer');
    if (viewed?.root === undefined) {
      return;
    }
    if (viewed.version !== undefined) {
      this.shell.notice(page, {
        level: 'error',
        message: strings.viewer.versionNotEdited(viewed.root),
      });
      return;
    }
    await this.access.editViewed(page, viewed.root, at);
  }

  private async editTabSizeSource(page: Page, tab: string): Promise<void> {
    const showing = this.pages.shown.get(page);
    const viewed = this.shell
      .tabs()
      .find((each) => each.id === tab && each.tool === 'viewer');
    if (showing?.tab !== tab || viewed?.root === undefined) {
      return;
    }
    const source = (
      await this.access.fileTabSize(viewed.version?.file ?? viewed.root)
    )?.file;
    if (source !== undefined && this.pages.shown.get(page) === showing) {
      await this.access.editViewed(page, source, { byte: 0 });
    }
  }

  private async copyWhole(
    page: Page,
    as: CopiedAs,
    encoding: TextEncoding,
  ): Promise<void> {
    const viewing = this.pages.shown.get(page)?.viewing;
    if (viewing === undefined) {
      return;
    }
    let copied: Awaited<ReturnType<typeof wholeCopy>>;
    try {
      copied = await wholeCopy(viewing.file, viewing.size, as, encoding);
    } catch (error) {
      this.shell.notice(page, {
        level: 'error',
        message: strings.textFile.couldNotRead(viewing.file, reasonOf(error)),
      });
      return;
    }
    if (copied.kind === 'copied') {
      this.access.copy(copied.text);
      return;
    }
    this.shell.notice(page, {
      level: 'error',
      message: strings.viewer.tooLargeToCopy(
        copied.megabytes,
        copied.most,
        copied.as,
      ),
    });
  }
}
