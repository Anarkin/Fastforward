import * as path from 'node:path';
import { fs } from '../../../lib/main/files';
import { maxImageSize } from '../../../lib/shared/images';
import { isPaintFile, paintImageType } from '../../../lib/shared/paintFiles';
import { reasonOf } from '../../../lib/main/reasons';
import {
  nextSavePath,
  timestampFileName,
  timestampStem,
} from '../../../lib/main/saveFolder';
import type { WatchFolder } from '../../../lib/main/watch';
import { strings } from '../../../lib/shared/strings';
import {
  postTool,
  unattachedShell,
  type Page,
  type ShellAccess,
  type Tab,
  type TabName,
  type Tool,
  type ToolUnsaved,
} from '../../../shell/main/toolContract';
import { paintedTabOf } from '../shared/images';
import { paintToHostDecoder, viewVersion } from '../shared/protocol';

interface HeldCapture {
  readonly bytes: Uint8Array;
  readonly stem: string;
  readonly name: string;
}

export interface PaintAccess {
  readonly realSize: () => boolean;
  readonly saveRealSize: (realSize: boolean) => Promise<void>;
  readonly saveFolder: () => string;
  readonly saveFile: (file: string, bytes: Uint8Array) => Promise<unknown>;
  readonly copyImage?: (
    bytes: Uint8Array,
    options?: { readonly sanitize?: boolean },
  ) => Promise<void> | void;
  readonly ensureFolder?: (folder: string) => Promise<void>;
  readonly readFile?: (file: string) => Promise<Buffer>;
  readonly statFile?: (file: string) => Promise<{
    readonly isFile: boolean;
    readonly size: number;
    readonly version: string;
  }>;
  readonly exists?: (file: string) => Promise<boolean>;
  readonly watch?: WatchFolder;
  readonly hiddenParts?: (file: string) => Promise<readonly boolean[]>;
  readonly now?: () => Date;
}

const notFound = () => new Response(null, { status: 404 });

async function defaultStatFile(file: string): Promise<{
  readonly isFile: boolean;
  readonly size: number;
  readonly version: string;
}> {
  const stats = await fs.promises.stat(file, { bigint: true });
  return {
    isFile: stats.isFile(),
    size: Number(stats.size),
    version: `${stats.ino}:${stats.mtimeNs}:${stats.size}`,
  };
}

export class PaintTool implements Tool {
  readonly viewVersion = viewVersion;
  private shell: ShellAccess = unattachedShell;
  private readonly shown = new Map<Page, string>();
  private readonly captures = new Map<string, HeldCapture>();
  private readonly pendingCaptures: HeldCapture[] = [];
  private readonly revisions = new Map<string, number>();
  private readonly turns = new Map<string, Promise<unknown>>();
  private readonly watching = new Map<
    string,
    { readonly file: string; readonly stop: () => void }
  >();
  private realSizeChange = 0;

  constructor(private readonly access: PaintAccess) {}

  attach(shell: ShellAccess): void {
    this.shell = shell;
  }

  ready(page: Page): void {
    this.postSettings(page);
  }

  private paintTabOf(tabId: string): Tab | undefined {
    return this.shell
      .tabs()
      .find((each) => each.id === tabId && each.tool === 'paint');
  }

  async openCapture(bytes: Uint8Array): Promise<void> {
    const page = this.shell.openingPage?.() ?? this.shell.page();
    if (page === undefined) {
      return;
    }
    const at = (this.access.now ?? (() => new Date()))();
    const entry: HeldCapture = {
      bytes,
      stem: timestampStem(at),
      name: timestampFileName('png', at),
    };
    this.pendingCaptures.push(entry);
    try {
      await this.shell.open(page, 'paint', [undefined], false);
      if (this.pendingCaptures.includes(entry)) {
        const unbound = this.shell
          .tabs()
          .findLast(
            (each) =>
              each.tool === 'paint' &&
              each.root === undefined &&
              !this.captures.has(each.id),
          );
        if (unbound !== undefined) {
          const index = this.pendingCaptures.indexOf(entry);
          if (index !== -1) {
            this.pendingCaptures.splice(index, 1);
          }
          this.captures.set(unbound.id, entry);
        }
      }
    } finally {
      const stale = this.pendingCaptures.indexOf(entry);
      if (stale !== -1) {
        this.pendingCaptures.splice(stale, 1);
      }
    }
    for (const each of this.shell.pages()) {
      this.shell.postTabs(each);
    }
  }

  private bindPendingCapture(tab: Tab): HeldCapture | undefined {
    const existing = this.captures.get(tab.id);
    if (existing !== undefined) {
      return existing;
    }
    if (tab.root !== undefined) {
      return undefined;
    }
    const pending = this.pendingCaptures.shift();
    if (pending !== undefined) {
      this.captures.set(tab.id, pending);
    }
    return pending;
  }

  private captureDisplayPath(capture: HeldCapture): string {
    return path.join(this.access.saveFolder(), capture.name);
  }

  async show(page: Page, tab: Tab): Promise<void> {
    for (const [other, shownTab] of this.shown) {
      if (shownTab === tab.id && other !== page) {
        this.shown.delete(other);
        postTool.paint(other, { type: 'hide' });
      }
    }
    const capture = this.bindPendingCapture(tab);
    const file =
      tab.root ??
      (capture === undefined ? undefined : this.captureDisplayPath(capture));
    if (file === undefined) {
      return;
    }
    const before = this.shown.get(page);
    this.shown.set(page, tab.id);
    if (before !== undefined && before !== tab.id) {
      this.unwatchHidden(before);
    }
    if (tab.root !== undefined) {
      this.watchFile(tab.id, tab.root);
    }
    postTool.paint(page, {
      type: 'show',
      tab: tab.id,
      file,
      ...(capture !== undefined && { unsaved: true }),
    });
    await this.postPainting(page, tab.id);
  }

  private bumpRevision(tabId: string): number {
    const next = (this.revisions.get(tabId) ?? 0) + 1;
    this.revisions.set(tabId, next);
    return next;
  }

  private async postPainting(
    page: Page,
    tabId: string,
    refresh = false,
  ): Promise<void> {
    const capture = this.captures.get(tabId);
    if (capture !== undefined) {
      const file = this.captureDisplayPath(capture);
      const revision = refresh
        ? this.bumpRevision(tabId)
        : (this.revisions.get(tabId) ?? 0);
      if (this.shown.get(page) !== tabId) {
        return;
      }
      postTool.paint(page, {
        type: 'painting',
        tab: tabId,
        file,
        unsaved: true,
        size: capture.bytes.byteLength,
        version: `capture:${revision}:${capture.bytes.byteLength}`,
      });
      return;
    }
    const tab = this.paintTabOf(tabId);
    const file = tab?.root;
    if (file === undefined) {
      return;
    }
    const revision = refresh
      ? this.bumpRevision(tabId)
      : (this.revisions.get(tabId) ?? 0);
    const hiddenPromise =
      this.access.hiddenParts?.(file).catch(() => []) ?? Promise.resolve([]);
    if (!isPaintFile(file)) {
      const hidden = await hiddenPromise;
      if (this.shown.get(page) === tabId) {
        postTool.paint(page, {
          type: 'painting',
          tab: tabId,
          file,
          hidden,
          error: strings.paint.unsupportedFormat(file),
        });
      }
      return;
    }
    const statFile = this.access.statFile ?? defaultStatFile;
    try {
      const [stats, hidden] = await Promise.all([
        statFile(file),
        hiddenPromise,
      ]);
      if (this.shown.get(page) !== tabId) {
        return;
      }
      if (!stats.isFile) {
        postTool.paint(page, {
          type: 'painting',
          tab: tabId,
          file,
          hidden,
          error: strings.editor.folder(file),
        });
        return;
      }
      if (stats.size > maxImageSize) {
        postTool.paint(page, {
          type: 'painting',
          tab: tabId,
          file,
          size: stats.size,
          hidden,
          error: strings.paint.tooLarge(file, maxImageSize / 1024 / 1024),
        });
        return;
      }
      postTool.paint(page, {
        type: 'painting',
        tab: tabId,
        file,
        size: stats.size,
        version: `${stats.version}:${revision}`,
        hidden,
      });
    } catch (error) {
      const hidden = await hiddenPromise;
      if (this.shown.get(page) === tabId) {
        postTool.paint(page, {
          type: 'painting',
          tab: tabId,
          file,
          hidden,
          error: strings.paint.couldNotRead(file, reasonOf(error)),
        });
      }
    }
  }

  private watchFile(tabId: string, file: string): void {
    const { watch } = this.access;
    if (watch === undefined || this.watching.get(tabId)?.file === file) {
      return;
    }
    this.watching.get(tabId)?.stop();
    const stop = watch(file, () => {
      for (const page of this.pagesShowing(tabId)) {
        void this.postPainting(page, tabId);
      }
    });
    this.watching.set(tabId, { file, stop });
  }

  private unwatchHidden(tabId: string): void {
    if (![...this.shown.values()].includes(tabId)) {
      this.watching.get(tabId)?.stop();
      this.watching.delete(tabId);
    }
  }

  private pagesShowing(tabId: string): Page[] {
    return [...this.shown]
      .filter(([, shownTab]) => shownTab === tabId)
      .map(([page]) => page);
  }

  shows(page: Page, tab: Tab): boolean {
    return this.shown.get(page) === tab.id;
  }

  hide(page: Page): void {
    const tabId = this.shown.get(page);
    if (this.shown.delete(page)) {
      postTool.paint(page, { type: 'hide' });
    }
    if (tabId !== undefined) {
      this.unwatchHidden(tabId);
    }
  }

  preload(_page: Page, tab: Tab): Promise<void> {
    this.bindPendingCapture(tab);
    return Promise.resolve();
  }

  closed(page: Page, tab: Tab): void {
    postTool.paint(page, { type: 'closed', tab: tab.id });
    for (const [shownPage, shownTab] of this.shown) {
      if (shownTab === tab.id) {
        this.shown.delete(shownPage);
      }
    }
    this.captures.delete(tab.id);
    this.revisions.delete(tab.id);
    this.unwatchHidden(tab.id);
  }

  async receive(page: Page, raw: unknown): Promise<void> {
    const message = paintToHostDecoder.decode(raw);
    if (message === undefined) {
      return;
    }
    if (message.type === 'setRealSize') {
      const change = ++this.realSizeChange;
      const saving = this.access.saveRealSize(message.realSize);
      const posted = this.access.realSize();
      for (const each of this.shell.pages()) {
        if (each !== page || posted !== message.realSize) {
          this.postSettings(each, posted);
        }
      }
      try {
        await saving;
      } finally {
        const current = this.access.realSize();
        if (this.realSizeChange === change && current !== posted) {
          this.postSettingsToAll(current);
        }
      }
      return;
    }
    if (
      !this.shell.holds(page, message.tab) ||
      this.paintTabOf(message.tab) === undefined
    ) {
      return;
    }
    switch (message.type) {
      case 'refresh':
        await this.postPainting(page, message.tab, true);
        return;
      case 'saveToFolder':
        await this.saveToFolder(page, message.tab);
        return;
      case 'copyImage':
        await this.copyToClipboard(page, message.tab, message.png);
        return;
      default:
        return message satisfies never;
    }
  }

  private inTurn<T>(tabId: string, work: () => Promise<T>): Promise<T> {
    const before = this.turns.get(tabId) ?? Promise.resolve();
    const next = before.then(work, work);
    this.turns.set(tabId, next);
    const done = () => {
      if (this.turns.get(tabId) === next) {
        this.turns.delete(tabId);
      }
    };
    void next.then(done, done);
    return next;
  }

  private saveToFolder(page: Page, tabId: string): Promise<boolean> {
    return this.inTurn(tabId, () => this.saveToFolderNow(page, tabId));
  }

  private async saveToFolderNow(page: Page, tabId: string): Promise<boolean> {
    const ensureFolder =
      this.access.ensureFolder ??
      (async (folder: string) => {
        await fs.promises.mkdir(folder, { recursive: true });
      });
    const readFile =
      this.access.readFile ?? ((file: string) => fs.promises.readFile(file));
    const capture = this.captures.get(tabId);
    if (capture !== undefined) {
      const folder = this.access.saveFolder();
      let target = path.join(folder, capture.name);
      try {
        await ensureFolder(folder);
        target = await nextSavePath(folder, 'png', {
          stem: capture.stem,
          ...(this.access.exists !== undefined && {
            exists: this.access.exists,
          }),
        });
        await this.access.saveFile(target, capture.bytes);
      } catch (error) {
        this.shell.notice(page, {
          level: 'error',
          message: strings.paint.couldNotSave(target, reasonOf(error)),
        });
        return false;
      }
      if (this.captures.get(tabId) !== capture) {
        return false;
      }
      this.captures.delete(tabId);
      this.shell.setRoot(tabId, target);
      for (const each of this.shell.pages()) {
        this.shell.postTabs(each);
      }
      const pages = this.pagesShowing(tabId);
      if (pages.length > 0) {
        this.watchFile(tabId, target);
      }
      for (const shownPage of pages) {
        postTool.paint(shownPage, { type: 'show', tab: tabId, file: target });
        await this.postPainting(shownPage, tabId);
      }
      this.shell.notice(page, {
        level: 'info',
        message: strings.paint.savedTo(target),
      });
      return true;
    }

    const tab = this.paintTabOf(tabId);
    const source = tab?.root;
    if (source === undefined) {
      return false;
    }
    if (!isPaintFile(source)) {
      this.shell.notice(page, {
        level: 'error',
        message: strings.paint.unsupportedFormat(source),
      });
      return false;
    }
    let bytes: Buffer;
    try {
      bytes = await readFile(source);
    } catch (error) {
      this.shell.notice(page, {
        level: 'error',
        message: strings.paint.couldNotRead(source, reasonOf(error)),
      });
      return false;
    }
    if (bytes.byteLength > maxImageSize) {
      this.shell.notice(page, {
        level: 'error',
        message: strings.paint.tooLarge(source, maxImageSize / 1024 / 1024),
      });
      return false;
    }
    const extension = path.extname(source).slice(1).toLowerCase() || 'png';
    const folder = this.access.saveFolder();
    const at = (this.access.now ?? (() => new Date()))();
    let target = path.join(folder, timestampFileName(extension, at));
    try {
      await ensureFolder(folder);
      target = await nextSavePath(folder, extension, {
        at,
        ...(this.access.exists !== undefined && { exists: this.access.exists }),
      });
      await this.access.saveFile(target, bytes);
    } catch (error) {
      this.shell.notice(page, {
        level: 'error',
        message: strings.paint.couldNotSave(target, reasonOf(error)),
      });
      return false;
    }
    this.shell.setRoot(tabId, target);
    const pages = this.pagesShowing(tabId);
    if (pages.length > 0) {
      this.watchFile(tabId, target);
    }
    for (const shownPage of pages) {
      postTool.paint(shownPage, { type: 'show', tab: tabId, file: target });
      await this.postPainting(shownPage, tabId);
    }
    this.shell.notice(page, {
      level: 'info',
      message: strings.paint.savedTo(target),
    });
    return true;
  }

  private async copyToClipboard(
    page: Page,
    tabId: string,
    pngOverride?: Uint8Array,
  ): Promise<void> {
    if (this.access.copyImage === undefined) {
      return;
    }
    const tab = this.paintTabOf(tabId);
    if (tab === undefined) {
      return;
    }
    const capture = this.captures.get(tabId);
    const source = tab.root;
    const label =
      source ??
      (capture !== undefined ? this.captureDisplayPath(capture) : tabId);
    try {
      if (capture !== undefined) {
        await this.access.copyImage(capture.bytes);
        return;
      }
      if (source === undefined || !isPaintFile(source)) {
        return;
      }
      if (
        pngOverride !== undefined &&
        pngOverride.byteLength > 0 &&
        /\.(?:webp|bmp)$/i.test(source)
      ) {
        await this.access.copyImage(pngOverride, { sanitize: true });
        return;
      }
      const readFile =
        this.access.readFile ??
        ((target: string) => fs.promises.readFile(target));
      const bytes = await readFile(source);
      if (bytes.byteLength <= maxImageSize) {
        await this.access.copyImage(bytes);
      }
    } catch (error) {
      this.shell.notice(page, {
        level: 'error',
        message: strings.paint.couldNotCopy(label, reasonOf(error)),
      });
    }
  }

  async image(url: URL): Promise<Response> {
    const tabId = paintedTabOf(url);
    const tab = tabId === undefined ? undefined : this.paintTabOf(tabId);
    if (tab === undefined) {
      return notFound();
    }
    const capture = this.captures.get(tab.id);
    if (capture !== undefined) {
      return new Response(new Uint8Array(capture.bytes), {
        headers: { 'content-type': 'image/png', 'cache-control': 'no-store' },
      });
    }
    const file = tab.root;
    const type = file === undefined ? undefined : paintImageType(file);
    if (file === undefined || type === undefined || !path.isAbsolute(file)) {
      return notFound();
    }
    const statFile = this.access.statFile ?? defaultStatFile;
    const readFile =
      this.access.readFile ??
      ((target: string) => fs.promises.readFile(target));
    try {
      const stats = await statFile(file);
      if (!stats.isFile) {
        return notFound();
      }
      if (stats.size > maxImageSize) {
        return new Response(null, { status: 413 });
      }
      const body = await readFile(file);
      return new Response(new Uint8Array(body), {
        headers: { 'content-type': type, 'cache-control': 'no-store' },
      });
    } catch {
      return notFound();
    }
  }

  async refreshShown(page: Page): Promise<void> {
    const tabId = this.shown.get(page);
    if (tabId !== undefined) {
      await this.postPainting(page, tabId, true);
    }
  }

  names(tabs: readonly Tab[]): ReadonlyMap<string, TabName> {
    const shown = new Map<string, TabName>();
    for (const tab of tabs) {
      const capture = this.bindPendingCapture(tab);
      if (capture !== undefined) {
        shown.set(tab.id, { name: capture.name, unsaved: true });
      } else if (tab.root !== undefined) {
        shown.set(tab.id, { name: path.basename(tab.root) });
      }
    }
    return shown;
  }

  readonly unsaved: ToolUnsaved = {
    has: (tab) => this.captures.has(tab.id),
    save: (page, tab) =>
      this.inTurn(
        tab.id,
        async () =>
          !this.captures.has(tab.id) || this.saveToFolderNow(page, tab.id),
      ),
    discardAll: () => {
      this.captures.clear();
      this.pendingCaptures.length = 0;
    },
    discard: (tab) => {
      this.captures.delete(tab.id);
    },
  };

  pathOf(tab: Tab): string | undefined {
    return (
      tab.root ??
      (this.captures.has(tab.id) ? this.access.saveFolder() : undefined)
    );
  }

  visited(): void {}

  open(page: Page, files: readonly string[]): Promise<void> {
    const [file] = files;
    if (file === undefined) {
      return Promise.resolve();
    }
    if (!isPaintFile(file)) {
      this.shell.notice(page, {
        level: 'error',
        message: strings.paint.unsupportedFormat(file),
      });
      return Promise.resolve();
    }
    return this.shell.open(page, 'paint', [file], true);
  }

  newTab(): Promise<void> {
    return Promise.resolve();
  }

  reloadSettings(): void {
    this.realSizeChange += 1;
    this.postSettingsToAll(this.access.realSize());
    for (const [page, tabId] of this.shown) {
      const capture = this.captures.get(tabId);
      if (capture !== undefined) {
        postTool.paint(page, {
          type: 'show',
          tab: tabId,
          file: this.captureDisplayPath(capture),
          unsaved: true,
        });
        void this.postPainting(page, tabId);
      }
    }
  }

  private postSettings(page: Page, realSize = this.access.realSize()): void {
    postTool.paint(page, { type: 'settings', realSize });
  }

  private postSettingsToAll(realSize: boolean): void {
    for (const page of this.shell.pages()) {
      this.postSettings(page, realSize);
    }
  }

  quit(): void {
    this.shown.clear();
    this.watching.forEach(({ stop }) => stop());
    this.watching.clear();
  }
}
