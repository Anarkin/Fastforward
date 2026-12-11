import * as path from 'node:path';
import { reasonOf } from '../../../lib/main/reasons';
import { timestampFileName, timestampStem } from '../../../lib/main/saveFolder';
import { maxImageSize } from '../../../lib/shared/images';
import { isPaintFile } from '../../../lib/shared/paintFiles';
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
import { paintToHostDecoder, viewVersion } from '../shared/protocol';
import { clipboardImageDigest, copyTabImage, pasteIntoTab } from './clipboard';
import {
  keepDirtyPainting,
  servePaintedImage,
  ServedBaseCache,
} from './images';
import {
  defaultStatFile,
  saveInPlace,
  saveToFolder,
  saveUnsavedNow,
  type HeldCapture,
  type PaintAccess,
  type PaintSaveHost,
} from './saving';
import { PaintSessions } from './sessions';

export type { PaintAccess } from './saving';

function inQueue<K, T>(
  queues: {
    get(key: K): Promise<unknown> | undefined;
    set(key: K, value: Promise<unknown>): unknown;
    delete(key: K): boolean;
  },
  key: K,
  work: () => Promise<T>,
): Promise<T> {
  const before = queues.get(key) ?? Promise.resolve();
  const next = before.then(work, work);
  queues.set(key, next);
  const done = () => {
    if (queues.get(key) === next) {
      queues.delete(key);
    }
  };
  void next.then(done, done);
  return next;
}

export class PaintTool implements Tool {
  readonly viewVersion = viewVersion;
  private shell: ShellAccess = unattachedShell;
  private readonly shown = new Map<Page, string>();
  private readonly captures = new Map<string, HeldCapture>();
  private readonly pendingCaptures: HeldCapture[] = [];
  private readonly sessions = new PaintSessions();
  private readonly revisions = new Map<string, number>();
  private readonly lastVersions = new Map<string, string>();
  private readonly servedBases = new ServedBaseCache();
  private readonly turns = new Map<string, Promise<unknown>>();
  private readonly watching = new Map<
    string,
    { readonly file: string; readonly stop: () => void }
  >();
  private readonly objectCopyDigests = new WeakMap<Page, string | undefined>();
  private readonly clipboardTurns = new WeakMap<Page, Promise<unknown>>();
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

  private postTabsToAll(): void {
    for (const each of this.shell.pages()) {
      this.shell.postTabs(each);
    }
  }

  private saveHost(): PaintSaveHost {
    return {
      access: this.access,
      shell: () => this.shell,
      sessions: this.sessions,
      captures: this.captures,
      revisions: this.revisions,
      paintTabOf: (tabId) => this.paintTabOf(tabId),
      lastVersion: (tabId) => this.lastVersions.get(tabId),
      clearServedBase: (tabId) => {
        this.servedBases.delete(tabId);
      },
      postTabsToAll: () => this.postTabsToAll(),
      pagesShowing: (tabId) => this.pagesShowing(tabId),
      watchFile: (tabId, file) => this.watchFile(tabId, file),
      postPainting: (page, tabId) => this.postPainting(page, tabId),
    };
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
    this.postTabsToAll();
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

  private keepDirtyPainting(
    page: Page,
    tabId: string,
    file: string,
    hidden: readonly boolean[],
    externalTag: string,
    fromWatch: boolean,
  ): boolean {
    return keepDirtyPainting({
      shell: this.shell,
      sessions: this.sessions,
      revisions: this.revisions,
      lastVersions: this.lastVersions,
      page,
      tabId,
      file,
      hidden,
      externalTag,
      fromWatch,
    });
  }

  private async postPainting(
    page: Page,
    tabId: string,
    refresh = false,
    fromWatch = false,
  ): Promise<void> {
    const capture = this.captures.get(tabId);
    if (capture !== undefined) {
      const file = this.captureDisplayPath(capture);
      const revision = this.revisions.get(tabId) ?? 0;
      if (this.shown.get(page) !== tabId) {
        return;
      }
      const session = this.sessions.get(tabId);
      const version =
        session?.baseVersion ??
        `capture:${revision}:${capture.bytes.byteLength}`;
      this.lastVersions.set(tabId, version);
      postTool.paint(page, {
        type: 'painting',
        tab: tabId,
        file,
        unsaved: true,
        size: capture.bytes.byteLength,
        version,
        objects: session?.objects ?? [],
        revision: session?.revision ?? 0,
        savedRevision: session?.savedRevision ?? 0,
      });
      return;
    }
    const tab = this.paintTabOf(tabId);
    const file = tab?.root;
    if (file === undefined) {
      return;
    }
    const revision =
      refresh && !this.sessions.isDirty(tabId)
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
        if (
          this.keepDirtyPainting(
            page,
            tabId,
            file,
            hidden,
            'not-file',
            fromWatch,
          )
        ) {
          return;
        }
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
        if (
          this.keepDirtyPainting(
            page,
            tabId,
            file,
            hidden,
            `too-large:${stats.size}`,
            fromWatch,
          )
        ) {
          return;
        }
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
      const existing = this.sessions.get(tabId);
      if (fromWatch && existing !== undefined) {
        if (
          existing.lastSavedVersion !== undefined &&
          stats.version === existing.lastSavedVersion
        ) {
          return;
        }
        if (this.sessions.isDirty(tabId)) {
          if (existing.warnedExternalVersion !== stats.version) {
            existing.warnedExternalVersion = stats.version;
            this.shell.notice(page, {
              level: 'info',
              message: strings.editor.changedOutside(file),
            });
          }
          return;
        }
        this.servedBases.delete(tabId);
        this.sessions.delete(tabId);
      } else if (refresh && !this.sessions.isDirty(tabId)) {
        this.servedBases.delete(tabId);
        this.sessions.delete(tabId);
      }
      const session = this.sessions.get(tabId);
      const version =
        session !== undefined &&
        (session.baseBytes !== undefined || this.sessions.isDirty(tabId)) &&
        session.baseVersion !== undefined
          ? session.baseVersion
          : `${stats.version}:${revision}`;
      if (session !== undefined && session.baseVersion === undefined) {
        session.baseVersion = version;
      }
      this.lastVersions.set(tabId, version);
      postTool.paint(page, {
        type: 'painting',
        tab: tabId,
        file,
        size: session?.savedSize ?? stats.size,
        version,
        hidden,
        objects: session?.objects ?? [],
        revision: session?.revision ?? 0,
        savedRevision: session?.savedRevision ?? 0,
      });
    } catch (error) {
      const hidden = await hiddenPromise;
      if (this.shown.get(page) === tabId) {
        if (
          this.keepDirtyPainting(
            page,
            tabId,
            file,
            hidden,
            'unreadable',
            fromWatch,
          )
        ) {
          return;
        }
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
        void this.inTurn(tabId, () =>
          this.postPainting(page, tabId, false, true),
        );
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
    if (page.disposed) {
      this.sessions.cancelRendersForPage(page);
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
    this.sessions.delete(tab.id);
    this.servedBases.delete(tab.id);
    this.revisions.delete(tab.id);
    this.lastVersions.delete(tab.id);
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
        await this.inTurn(message.tab, () =>
          this.postPainting(page, message.tab, true),
        );
        return;
      case 'syncObjects': {
        const dirtyBefore = this.sessions.isDirty(message.tab);
        const session = this.sessions.ensure(message.tab);
        if (
          message.objects.length > 0 &&
          session.baseBytes === undefined &&
          !this.captures.has(message.tab)
        ) {
          const served = this.servedBases.get(message.tab);
          if (served !== undefined) {
            session.baseBytes = served.bytes;
            session.baseType = served.type;
            session.baseVersion ??= served.version;
          }
        }
        this.sessions.shareAssets(
          message.tab,
          message.objects,
          this.heldPaintTabs(page),
        );
        session.objects = message.objects;
        session.revision = message.revision;
        if (
          message.objects.length === 0 &&
          !this.sessions.isDirty(message.tab)
        ) {
          session.baseBytes = undefined;
          session.baseType = undefined;
          session.baseVersion = undefined;
          session.savedSize = undefined;
        }
        if (this.sessions.isDirty(message.tab) !== dirtyBefore) {
          this.postTabsToAll();
        }
        return;
      }
      case 'rendered':
        this.sessions.resolveRender(
          message.tab,
          message.requestId,
          message.bytes,
        );
        return;
      case 'objectCopied':
        await this.inClipboardTurn(page, async () => {
          this.objectCopyDigests.set(
            page,
            await clipboardImageDigest(this.access),
          );
        });
        return;
      case 'paste':
        await this.inClipboardTurn(page, async () => {
          const nextDigest = await pasteIntoTab({
            access: this.access,
            shell: this.shell,
            sessions: this.sessions,
            page,
            tabId: message.tab,
            hasObject: message.hasObject,
            assetId: message.assetId,
            allowedSourceTabs: () => this.heldPaintTabs(page),
            isTabAlive: () =>
              !page.disposed &&
              this.shell.holds(page, message.tab) &&
              this.paintTabOf(message.tab) !== undefined,
            objectCopyDigest: this.objectCopyDigests.get(page),
            x: message.x,
            y: message.y,
          });
          this.objectCopyDigests.set(page, nextDigest);
        });
        return;
      case 'save':
        await this.inTurn(message.tab, () =>
          this.captures.has(message.tab)
            ? saveToFolder(
                this.saveHost(),
                page,
                message.tab,
                message.bytes,
                message.revision,
              )
            : saveInPlace(
                this.saveHost(),
                page,
                message.tab,
                message.bytes,
                message.revision,
              ),
        );
        return;
      case 'saveToFolder':
        await this.inTurn(message.tab, () =>
          saveToFolder(
            this.saveHost(),
            page,
            message.tab,
            message.bytes,
            message.revision,
          ),
        );
        return;
      case 'copyImage':
        await this.inClipboardTurn(page, async () => {
          const tab = this.paintTabOf(message.tab);
          if (tab === undefined || !this.shell.holds(page, message.tab)) {
            return;
          }
          const capture = this.captures.get(tab.id);
          const copied = await copyTabImage({
            access: this.access,
            shell: this.shell,
            sessions: this.sessions,
            capture,
            capturePath:
              capture === undefined
                ? undefined
                : this.captureDisplayPath(capture),
            page,
            tab,
            pngOverride: message.png,
          });
          if (copied) {
            this.objectCopyDigests.delete(page);
          }
        });
        return;
      default:
        return message satisfies never;
    }
  }

  private heldPaintTabs(page: Page): ReadonlySet<string> {
    return new Set(
      this.shell
        .tabs()
        .filter(
          (each) => each.tool === 'paint' && this.shell.holds(page, each.id),
        )
        .map((each) => each.id),
    );
  }

  private inClipboardTurn<T>(page: Page, work: () => Promise<T>): Promise<T> {
    return inQueue(this.clipboardTurns, page, work);
  }

  private inTurn<T>(tabId: string, work: () => Promise<T>): Promise<T> {
    return inQueue(this.turns, tabId, work);
  }

  image(url: URL): Promise<Response> {
    return servePaintedImage({
      url,
      access: this.access,
      sessions: this.sessions,
      captures: this.captures,
      servedBases: this.servedBases,
      shownTabs: () => new Set(this.shown.values()),
      paintTabOf: (tabId) => this.paintTabOf(tabId),
      lastVersion: (tabId) => this.lastVersions.get(tabId),
    });
  }

  async refreshShown(page: Page): Promise<void> {
    const tabId = this.shown.get(page);
    if (tabId !== undefined) {
      await this.inTurn(tabId, () => this.postPainting(page, tabId, true));
    }
  }

  names(tabs: readonly Tab[]): ReadonlyMap<string, TabName> {
    const shown = new Map<string, TabName>();
    for (const tab of tabs) {
      const capture = this.bindPendingCapture(tab);
      if (capture !== undefined) {
        shown.set(tab.id, { name: capture.name, unsaved: true });
      } else if (tab.root !== undefined) {
        shown.set(tab.id, {
          name: path.basename(tab.root),
          ...(this.sessions.isDirty(tab.id) && { unsaved: true }),
        });
      }
    }
    return shown;
  }

  readonly unsaved: ToolUnsaved = {
    has: (tab) => this.captures.has(tab.id) || this.sessions.isDirty(tab.id),
    save: (page, tab) =>
      this.inTurn(tab.id, () => saveUnsavedNow(this.saveHost(), page, tab.id)),
    discardAll: () => {
      this.captures.clear();
      this.pendingCaptures.length = 0;
      this.sessions.clear();
    },
    discard: (tab) => {
      this.captures.delete(tab.id);
      this.sessions.delete(tab.id);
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
    this.captures.clear();
    this.pendingCaptures.length = 0;
    this.sessions.clear();
    this.servedBases.clear();
    this.revisions.clear();
    this.lastVersions.clear();
    this.turns.clear();
    this.watching.forEach(({ stop }) => stop());
    this.watching.clear();
  }
}
