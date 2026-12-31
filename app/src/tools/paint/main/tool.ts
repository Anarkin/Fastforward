import * as path from 'node:path';
import type { Size } from '../../../lib/shared/geometry';
import { TabOpener } from '../../../lib/main/tabOpener';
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
import { hasEdits } from '../shared/canvas';
import {
  paintPrefsSchema,
  readPaintPrefs,
  type PaintPrefs,
} from '../shared/prefs';
import { paintToHostDecoder, viewVersion } from '../shared/protocol';
import { clipboardImageDigest, copyTabImage, pasteIntoTab } from './clipboard';
import { postTabPainting, servePaintedImage, ServedBaseCache } from './images';
import {
  saveInPlace,
  saveToFolder,
  saveUnsavedNow,
  type HeldCapture,
  type PaintAccess,
  type PaintSaveHost,
} from './saving';
import {
  madeFolder,
  nextSavePath,
  timestampFileName,
  timestampStem,
} from '../../../lib/main/saveFolder';
import { PaintSessions } from './sessions';

export type { PaintAccess } from './saving';

const prefsKey = 'prefs';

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
  private readonly opener = new TabOpener<Page, 'paint', HeldCapture>(
    'paint',
    () => this.shell,
    (tabId) => this.captures.has(tabId),
    (tabId, entry) => {
      this.captures.set(tabId, entry);
    },
  );
  private readonly sessions = new PaintSessions();
  private readonly revisions = new Map<string, number>();
  private readonly lastVersions = new Map<string, string>();
  private readonly onDisk = new Map<string, string>();
  private readonly servedBases = new ServedBaseCache();
  private readonly reloading = new Map<string, number>();
  private readonly turns = new Map<string, Promise<unknown>>();
  private readonly savePathTurns = new Map<string, Promise<unknown>>();
  private readonly reservedSavePaths = new Set<string>();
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
    const prefs = this.savedPrefs();
    if (prefs !== undefined) {
      postTool.paint(page, { type: 'prefs', prefs });
    }
  }

  private savedPrefs(): PaintPrefs | undefined {
    const raw = this.access.store?.get(prefsKey);
    return raw === undefined ? undefined : readPaintPrefs(raw);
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
      onDisk: this.onDisk,
      clearServedBase: (tabId) => {
        this.servedBases.delete(tabId);
      },
      rememberServedBase: (tabId, base) => {
        this.servedBases.remember(
          tabId,
          base,
          new Set(this.shown.values()),
          (evicted) => this.bumpRevision(evicted),
        );
      },
      bumpRevision: (tabId) => this.bumpRevision(tabId),
      reserveSavePath: (folder, extension, options) =>
        this.reserveSavePath(folder, extension, options),
      postTabsToAll: () => this.postTabsToAll(),
      pagesShowing: (tabId) => this.pagesShowing(tabId),
      watchFile: (tabId, file) => this.watchFile(tabId, file),
      postPainting: (page, tabId, reset = false) =>
        this.postPainting(page, tabId, false, false, reset),
    };
  }

  async openCapture(bytes: Uint8Array): Promise<void> {
    const page = this.shell.openingPage?.() ?? this.shell.page();
    if (page === undefined) {
      return;
    }
    await this.openHeld(page, { bytes, ...this.stamped() });
  }

  async newTab(page: Page): Promise<void> {
    const { blankImage } = this.access;
    if (blankImage === undefined) {
      return;
    }
    let made: Uint8Array | undefined;
    await this.openHeld(page, {
      ...this.stamped(),
      unsized: true,
      get bytes() {
        made ??= blankImage();
        return made;
      },
    });
  }

  private async sizeBlank(
    page: Page,
    tabId: string,
    size: Size,
  ): Promise<void> {
    const capture = this.captures.get(tabId);
    const bytes =
      capture?.unsized === true ? this.access.blankImage?.(size) : undefined;
    if (capture === undefined || bytes === undefined) {
      return;
    }
    this.captures.set(tabId, {
      bytes,
      stem: capture.stem,
      name: capture.name,
    });
    await this.postPainting(page, tabId);
  }

  private stamped(): Pick<HeldCapture, 'stem' | 'name'> {
    const at = (this.access.now ?? (() => new Date()))();
    return { stem: timestampStem(at), name: timestampFileName('png', at) };
  }

  private openHeld(page: Page, entry: HeldCapture): Promise<void> {
    return this.opener.open(page, undefined, entry, () => this.postTabsToAll());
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
    const capture = this.captures.get(tab.id) ?? this.opener.takeFor(page, tab);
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
      ...(capture?.unsized === true && { unsized: true }),
    });
    await this.inTurn(tab.id, () =>
      this.shown.get(page) === tab.id
        ? this.postPainting(page, tab.id)
        : Promise.resolve(),
    );
  }

  private async postPainting(
    page: Page,
    tabId: string,
    refresh = false,
    fromWatch = false,
    reset = false,
  ): Promise<void> {
    if (reset) {
      this.reloading.set(tabId, (this.reloading.get(tabId) ?? 0) + 1);
    }
    try {
      await postTabPainting({
        access: this.access,
        shell: this.shell,
        shown: this.shown,
        captures: this.captures,
        sessions: this.sessions,
        servedBases: this.servedBases,
        revisions: this.revisions,
        lastVersions: this.lastVersions,
        onDisk: this.onDisk,
        paintTabOf: (id) => this.paintTabOf(id),
        captureDisplayPath: (capture) => this.captureDisplayPath(capture),
        page,
        tabId,
        refresh,
        fromWatch,
        reset,
      });
    } finally {
      if (reset) {
        const remaining = (this.reloading.get(tabId) ?? 1) - 1;
        if (remaining > 0) {
          this.reloading.set(tabId, remaining);
        } else {
          this.reloading.delete(tabId);
        }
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

  preload(): Promise<void> {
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
    this.onDisk.delete(tab.id);
    this.reloading.delete(tab.id);
    this.unwatchHidden(tab.id);
  }

  async receive(page: Page, raw: unknown): Promise<void> {
    const message = paintToHostDecoder.decode(raw);
    if (message === undefined) {
      return;
    }
    if (message.type === 'setPrefs') {
      for (const each of this.shell.pages()) {
        if (each !== page) {
          postTool.paint(each, { type: 'prefs', prefs: message.prefs });
        }
      }
      await this.access.store?.update(
        prefsKey,
        paintPrefsSchema.encode(message.prefs),
      );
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
    const held =
      this.shell.holds(page, message.tab) ||
      (message.type === 'syncObjects' &&
        this.shell.releasing?.(page, message.tab) === true);
    if (!held || this.paintTabOf(message.tab) === undefined) {
      return;
    }
    switch (message.type) {
      case 'refresh':
        await this.inTurn(message.tab, () =>
          this.postPainting(page, message.tab, true),
        );
        return;
      case 'syncObjects': {
        if (this.reloading.has(message.tab)) {
          return;
        }
        if (!this.sessions.withinRunBudget(message.tab, message.objects)) {
          this.shell.notice(page, {
            level: 'error',
            message: strings.paint.limitReached,
          });
          if (this.shell.holds(page, message.tab)) {
            await this.inTurn(message.tab, () =>
              this.postPainting(page, message.tab, false, false, true),
            );
          }
          return;
        }
        const dirtyBefore = this.sessions.isDirty(message.tab);
        const session = this.sessions.ensure(message.tab);
        if (
          hasEdits(message) &&
          session.baseBytes === undefined &&
          !this.captures.has(message.tab)
        ) {
          const served = this.servedBases.get(message.tab);
          if (served !== undefined) {
            this.servedBases.delete(message.tab);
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
        session.canvas = message.canvas;
        session.revision = message.revision;
        if (!hasEdits(message) && !this.sessions.isDirty(message.tab)) {
          if (
            session.baseBytes !== undefined &&
            session.baseType !== undefined
          ) {
            this.servedBases.remember(
              message.tab,
              {
                bytes: session.baseBytes,
                type: session.baseType,
                version:
                  session.baseVersion ?? this.lastVersions.get(message.tab),
              },
              new Set(this.shown.values()),
              (evicted) => this.bumpRevision(evicted),
            );
          }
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
      case 'sizeBlank':
        await this.inTurn(message.tab, () =>
          this.sizeBlank(page, message.tab, {
            width: message.width,
            height: message.height,
          }),
        );
        return;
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
                message.overwrite === true,
              ),
        );
        return;
      case 'readAgain':
        await this.inTurn(message.tab, async () => {
          this.sessions.delete(message.tab);
          this.servedBases.delete(message.tab);
          this.postTabsToAll();
          await this.postPainting(page, message.tab, true, false, true);
        });
        return;
      case 'limitReached':
        this.shell.notice(page, {
          level: 'error',
          message: strings.paint.limitReached,
        });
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

  private bumpRevision(tabId: string): void {
    this.revisions.set(tabId, (this.revisions.get(tabId) ?? 0) + 1);
  }

  private savePathKey(candidate: string): string {
    const resolved = path.resolve(candidate);
    return process.platform === 'win32' || process.platform === 'darwin'
      ? resolved.toLowerCase()
      : resolved;
  }

  private isSavePathTaken(candidate: string): boolean {
    const key = this.savePathKey(candidate);
    if (this.reservedSavePaths.has(key)) {
      return true;
    }
    return this.shell
      .tabs()
      .some(
        (each) =>
          each.root !== undefined && this.savePathKey(each.root) === key,
      );
  }

  private reserveSavePath(
    folder: string,
    extension: string,
    options: { readonly stem?: string; readonly at?: Date },
  ): Promise<{ readonly path: string; readonly release: () => void }> {
    return inQueue(this.savePathTurns, 'savePath', async () => {
      const ensureFolder = this.access.ensureFolder ?? madeFolder;
      await ensureFolder(folder);
      const target = await nextSavePath(folder, extension, {
        ...options,
        ...(this.access.exists !== undefined && { exists: this.access.exists }),
        taken: (candidate) => this.isSavePathTaken(candidate),
      });
      const key = this.savePathKey(target);
      this.reservedSavePaths.add(key);
      let released = false;
      return {
        path: target,
        release: () => {
          if (!released) {
            released = true;
            this.reservedSavePaths.delete(key);
          }
        },
      };
    });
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
      onEvictBase: (tabId) => this.bumpRevision(tabId),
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
      const capture = this.captures.get(tab.id);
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
      this.opener.clear();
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
          ...(capture.unsized === true && { unsized: true }),
        });
        void this.inTurn(tabId, () =>
          this.shown.get(page) === tabId
            ? this.postPainting(page, tabId)
            : Promise.resolve(),
        );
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
    this.opener.clear();
    this.sessions.clear();
    this.servedBases.clear();
    this.revisions.clear();
    this.lastVersions.clear();
    this.onDisk.clear();
    this.reloading.clear();
    this.turns.clear();
    this.savePathTurns.clear();
    this.reservedSavePaths.clear();
    this.watching.forEach(({ stop }) => stop());
    this.watching.clear();
  }
}
