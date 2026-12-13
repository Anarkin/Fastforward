import * as path from 'node:path';
import { randomBytes } from 'node:crypto';
import type { RecoveryCopies } from '../../../lib/main/recoveryCopies';
import type { SaveFolderAccess } from '../../../lib/main/saveFolder';
import { openFreshFile } from '../../../shell/main/freshFiles';
import { realTimer, type Timer } from '../../../lib/main/timer';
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
import { isWebLink } from '../../../lib/shared/webLinks';
import {
  canvasToHostDecoder,
  viewVersion,
  type CanvasDrop,
  type NodeFile,
} from '../shared/protocol';
import { dropOf, pointsElsewhere } from './edits';
import { fileIn, nodeFilesOf, vaultOf, type FileAccess } from './nodeFiles';
import {
  applyRecoveredBoard,
  boardStampOf,
  hasRecoveredBoard,
  keepBoardCopy,
  markBoardAsOnDisk,
  markBoardOutside,
  markBoardSaved,
  needsOverwriteApproval,
  readBoardFile,
  recoveryKey,
  saveFailureMessage,
  type BoardFileRead,
  type HeldBoard,
} from './recovery';
import { TitleCache } from './titleCache';

export interface CanvasAccess extends SaveFolderAccess {
  readonly sizeOf: (file: string) => Promise<number>;
  readonly readFile: (file: string) => Promise<Buffer>;
  readonly saveFile: (file: string, bytes: Uint8Array) => Promise<unknown>;
  readonly stampOf?: (file: string) => Promise<string | undefined>;
  readonly showsGrid?: () => boolean;
  readonly saveShowGrid?: (shown: boolean) => Promise<void>;
  readonly readOnly?: (error: unknown) => boolean;
  readonly newId?: () => string;
  readonly watch?: (file: string, onChange: () => void) => () => void;
  readonly titleOf?: (url: string) => Promise<string | undefined>;
  readonly files?: FileAccess;
  readonly recovery?: RecoveryCopies;
  readonly timer?: Timer;
}

const typedNodesWait = 500;

export const maxBoardBytes = 50 * 1024 * 1024;

const hexId = () => randomBytes(8).toString('hex');

export class CanvasTool implements Tool {
  readonly viewVersion = viewVersion;
  private shell: ShellAccess = unattachedShell;
  private readonly shown = new Map<Page, string>();
  private readonly toldSkipped = new Set<string>();
  private readonly held = new Map<string, HeldBoard>();
  private readonly typedNodes = new Map<string, () => void>();
  private readonly titles: TitleCache | undefined;
  private readonly turns = new Map<string, Promise<unknown>>();
  private readonly loadingRecovery = new Map<string, object>();
  private readonly filesReads = new Map<string, number>();
  private readonly postedFiles = new Set<string>();
  private gridChange = 0;
  private readonly watching = new Map<
    string,
    { readonly file: string; readonly stop: () => void }
  >();

  constructor(private readonly access: CanvasAccess) {
    this.titles =
      access.titleOf === undefined ? undefined : new TitleCache(access.titleOf);
  }

  attach(shell: ShellAccess): void {
    this.shell = shell;
  }

  ready(page: Page): void {
    this.postSettings(page);
  }

  async show(page: Page, tab: Tab): Promise<void> {
    for (const [other, shown] of this.shown) {
      if (shown === tab.id && other !== page) {
        this.shown.delete(other);
        postTool.canvas(other, { type: 'hide' });
      }
    }
    const file = tab.root;
    if (file === undefined) {
      return;
    }
    this.shown.set(page, tab.id);
    this.watched(tab.id, file);
    postTool.canvas(page, { type: 'show', tab: tab.id, file });
    const kept = this.held.get(tab.id);
    if (kept?.file === file && kept.board.changed()) {
      this.postBoard(page, tab.id);
      this.postNodes(page, tab.id);
      this.tellOpenedNotices(page, kept);
      await this.inTurn(tab.id, () => this.changedOutside(tab.id, file));
      return;
    }
    await this.inTurn(tab.id, async () => {
      if (this.shown.get(page) !== tab.id) {
        return;
      }
      const read = await readBoardFile(this.access, file, maxBoardBytes);
      if (this.shown.get(page) !== tab.id) {
        return;
      }
      const current = this.held.get(tab.id);
      if (
        current?.file === file &&
        (current.board.changed() ||
          ('held' in read &&
            read.held.stamp === current.stamp &&
            read.held.board.text() === current.board.text()))
      ) {
        this.postBoard(page, tab.id);
        this.postNodes(page, tab.id);
        if ('held' in read && !current.board.changed()) {
          this.tellSkipped(page, tab.id, read.skipped);
        }
        return;
      }
      const wasUnsaved = this.unsaved.has(tab);
      if ('error' in read) {
        this.held.delete(tab.id);
        this.filesReads.delete(tab.id);
        this.postedFiles.delete(tab.id);
        postTool.canvas(page, {
          type: 'board',
          tab: tab.id,
          file,
          error: read.error,
        });
        if (wasUnsaved !== this.unsaved.has(tab)) {
          this.shell.postTabs(page);
        }
        return;
      }
      const brought = applyRecoveredBoard(
        this.access.recovery,
        tab.id,
        file,
        read.held,
      );
      this.held.set(tab.id, read.held);
      keepBoardCopy(this.access.recovery, tab.id, read.held);
      this.postBoard(page, tab.id);
      this.postNodes(page, tab.id);
      if (wasUnsaved || read.held.made) {
        this.shell.postTabs(page);
      }
      if (brought) {
        this.tellOpenedNotices(page, read.held);
      }
      this.tellSkipped(page, tab.id, read.skipped);
    });
  }

  private tellSkipped(page: Page, tab: string, skipped: number): void {
    const file = this.held.get(tab)?.file;
    if (file !== undefined && skipped > 0 && !this.toldSkipped.has(tab)) {
      this.toldSkipped.add(tab);
      this.shell.notice(page, {
        level: 'info',
        message: strings.canvas.skipped(file, skipped),
      });
    }
  }

  private postBoard(
    page: Page,
    tab: string,
    options: {
      readonly made?: string | undefined;
      readonly reloaded?: true;
    } = {},
  ): void {
    const held = this.held.get(tab);
    const read = held?.board.read();
    if (held === undefined || read?.kind !== 'board') {
      return;
    }
    postTool.canvas(page, {
      type: 'board',
      tab,
      file: held.file,
      board: read.board,
      ...(held.board.changed() && { changed: true }),
      ...(held.made && { newFile: true }),
      ...(options.made !== undefined && { made: options.made }),
      ...(options.reloaded === true && { reloaded: true }),
    });
  }

  private postNodesOnceTyped(page: Page, tab: string): void {
    this.typedNodes.get(tab)?.();
    this.typedNodes.set(
      tab,
      (this.access.timer ?? realTimer)(() => {
        this.typedNodes.delete(tab);
        this.postNodes(page, tab);
      }, typedNodesWait),
    );
  }

  private postNodes(page: Page, tab: string): void {
    this.postTitles(page, tab);
    void this.postFiles(page, tab);
  }

  private async postFiles(page: Page, tab: string): Promise<void> {
    const held = this.held.get(tab);
    const read = held?.board.read();
    const access = this.access.files;
    if (held === undefined || access === undefined || read?.kind !== 'board') {
      return;
    }
    const request = (this.filesReads.get(tab) ?? 0) + 1;
    this.filesReads.set(tab, request);
    let files: Record<string, NodeFile>;
    try {
      files = await nodeFilesOf(held.file, read.board, access);
    } catch {
      return;
    }
    if (
      this.held.get(tab) !== held ||
      this.filesReads.get(tab) !== request ||
      this.shown.get(page) !== tab
    ) {
      return;
    }
    if (Object.keys(files).length > 0) {
      this.postedFiles.add(tab);
      postTool.canvas(page, { type: 'files', tab, files });
    } else if (this.postedFiles.delete(tab)) {
      postTool.canvas(page, { type: 'files', tab, files });
    }
  }

  private postTitles(page: Page, tab: string): void {
    const titles = this.titles;
    const read = this.held.get(tab)?.board.read();
    if (titles === undefined || read?.kind !== 'board') {
      return;
    }
    const urls = new Set(
      read.board.nodes.flatMap((node) =>
        node.type === 'link' && isWebLink(node.url) ? [node.url] : [],
      ),
    );
    for (const url of urls) {
      void titles.read(url).then((title) => {
        if (title !== undefined && this.shown.get(page) === tab) {
          postTool.canvas(page, { type: 'titles', titles: { [url]: title } });
        }
      });
    }
  }

  private watched(tab: string, file: string): void {
    const watch = this.access.watch;
    if (watch === undefined || this.watching.get(tab)?.file === file) {
      return;
    }
    this.watching.get(tab)?.stop();
    this.watching.set(tab, {
      file,
      stop: watch(
        file,
        () => void this.inTurn(tab, () => this.changedOutside(tab, file)),
      ),
    });
  }

  private pagesShowing(tab: string): Page[] {
    return [...this.shown]
      .filter(([, shown]) => shown === tab)
      .map(([page]) => page);
  }

  private tellChangedOutside(pages: readonly Page[], file: string): void {
    for (const page of pages) {
      this.shell.notice(page, {
        level: 'info',
        message: strings.editor.changedOutside(file),
      });
    }
  }

  private tellOpenedNotices(page: Page, held: HeldBoard): void {
    if (held.recovered === true) {
      held.recovered = false;
      this.shell.notice(page, {
        level: 'info',
        message: strings.editor.recovered(held.file),
      });
    }
    if (held.untoldOutside === true) {
      held.untoldOutside = false;
      this.tellChangedOutside([page], held.file);
    }
  }

  private async changedOutside(tab: string, file: string): Promise<void> {
    const held = this.held.get(tab);
    if (held?.file !== file) {
      return;
    }
    const read = await readBoardFile(this.access, file, maxBoardBytes);
    if (this.held.get(tab) !== held) {
      return;
    }
    const pages = this.pagesShowing(tab);
    if ('error' in read) {
      if (!held.board.changed()) {
        return;
      }
      const currentStamp = await boardStampOf(this.access, file, maxBoardBytes);
      if (this.held.get(tab) !== held || currentStamp === held.stamp) {
        return;
      }
      if (markBoardOutside(held, currentStamp, pages.length > 0)) {
        this.tellChangedOutside(pages, file);
      }
      return;
    }
    if (read.held.stamp === held.stamp) {
      markBoardAsOnDisk(held);
      return;
    }
    if (held.board.changed()) {
      if (markBoardOutside(held, read.held.stamp, pages.length > 0)) {
        this.tellChangedOutside(pages, file);
      }
      return;
    }
    this.held.set(tab, read.held);
    for (const page of pages) {
      this.postBoard(page, tab, { reloaded: true });
      this.postNodes(page, tab);
      this.tellSkipped(page, tab, read.skipped);
    }
    if (read.held.made !== held.made) {
      for (const page of this.shell.pages()) {
        if (this.shell.holds(page, tab)) {
          this.shell.postTabs(page);
        }
      }
    }
  }

  shows(page: Page, tab: Tab): boolean {
    return this.shown.get(page) === tab.id;
  }

  hide(page: Page): void {
    if (this.shown.delete(page)) {
      postTool.canvas(page, { type: 'hide' });
    }
  }

  preload(): Promise<void> {
    return Promise.resolve();
  }

  closed(page: Page, tab: Tab): void {
    postTool.canvas(page, { type: 'closed', tab: tab.id });
    this.forget(tab.id);
  }

  private forget(tab: string): void {
    for (const [shownIn, shown] of this.shown) {
      if (shown === tab) {
        this.shown.delete(shownIn);
      }
    }
    this.toldSkipped.delete(tab);
    this.loadingRecovery.delete(tab);
    this.filesReads.delete(tab);
    this.postedFiles.delete(tab);
    this.held.delete(tab);
    this.typedNodes.get(tab)?.();
    this.typedNodes.delete(tab);
    this.access.recovery?.drop(recoveryKey(tab));
    this.watching.get(tab)?.stop();
    this.watching.delete(tab);
  }

  private remember(tab: string, held: HeldBoard): void {
    keepBoardCopy(this.access.recovery, tab, held);
  }

  async receive(page: Page, raw: unknown): Promise<void> {
    const message = canvasToHostDecoder.decode(raw);
    if (message === undefined) {
      return;
    }
    if (message.type === 'showGrid') {
      const change = ++this.gridChange;
      const saving = this.access.saveShowGrid?.(message.shown);
      const posted = this.showsGrid();
      for (const each of this.shell.pages()) {
        if (each !== page || posted !== message.shown) {
          this.postSettings(each, posted);
        }
      }
      try {
        await saving;
      } finally {
        const current = this.showsGrid();
        if (this.gridChange === change && current !== posted) {
          this.postSettingsToAll(current);
        }
      }
      return;
    }
    if (!this.shell.holds(page, message.tab)) {
      return;
    }
    const { tab } = message;
    const held = this.held.get(tab);
    if (held === undefined) {
      return;
    }
    const wasChanged = held.board.changed();
    switch (message.type) {
      case 'edit': {
        const { edit } = message;
        const done = held.board.apply(edit, this.access.newId ?? hexId);
        if (done !== undefined) {
          this.postBoard(page, tab, { made: done.made });
        } else if (edit.kind === 'place' || edit.kind === 'reroute') {
          this.postBoard(page, tab);
        }
        if (done !== undefined && edit.kind === 'link') {
          this.postNodes(page, tab);
        } else if (
          done !== undefined &&
          edit.kind === 'delete' &&
          (this.postedFiles.has(tab) || this.filesReads.has(tab))
        ) {
          void this.postFiles(page, tab);
        } else if (
          done !== undefined &&
          edit.kind === 'text' &&
          pointsElsewhere(held.board, edit.id)
        ) {
          this.postNodesOnceTyped(page, tab);
        }
        break;
      }
      case 'undo':
        if (held.board.undo()) {
          this.postBoard(page, tab);
          this.postNodes(page, tab);
        }
        break;
      case 'redo':
        if (held.board.redo()) {
          this.postBoard(page, tab);
          this.postNodes(page, tab);
        }
        break;
      case 'save':
        await this.save(page, tab, {
          overwriteChanged: message.overwriteChanged === true,
        });
        return;
      case 'reload':
        await this.reload(page, tab);
        return;
      case 'placeFiles':
        await this.dropped(page, message.files, { tab, box: message.box });
        return;
      default:
        return message satisfies never;
    }
    this.remember(tab, held);
    if (held.board.changed() !== wasChanged) {
      this.shell.postTabs(page);
    }
  }

  async dropped(page: Page, files: unknown, message: unknown): Promise<void> {
    const drop = dropOf(files, message);
    const held = drop === undefined ? undefined : this.held.get(drop.tab);
    const access = this.access.files;
    if (
      drop === undefined ||
      held === undefined ||
      access === undefined ||
      !this.shell.holds(page, drop.tab)
    ) {
      return;
    }
    await this.inTurn(drop.tab, () =>
      this.droppedNow(page, drop, held, access),
    );
  }

  private async droppedNow(
    page: Page,
    drop: CanvasDrop & { readonly files: readonly string[] },
    held: HeldBoard,
    access: FileAccess,
  ): Promise<void> {
    if (this.held.get(drop.tab) !== held) {
      return;
    }
    const root = await vaultOf(held.file, access.isFolder);
    if (this.held.get(drop.tab) !== held) {
      return;
    }
    const inside = drop.files.flatMap((file) => fileIn(root, file) ?? []);
    const outside = drop.files.filter(
      (file) => fileIn(root, file) === undefined,
    );
    if (outside.length > 0) {
      this.shell.notice(page, {
        level: 'info',
        message: strings.canvas.outsideVault(outside, root),
      });
    }
    if (inside.length === 0) {
      return;
    }
    const wasChanged = held.board.changed();
    const { box } = drop;
    const done = held.board.apply(
      {
        kind: 'files',
        files: inside.map((file, at) => ({
          file,
          box: { ...box, y: box.y + at * box.height },
        })),
      },
      this.access.newId ?? hexId,
    );
    if (done === undefined) {
      return;
    }
    this.postBoard(page, drop.tab, { made: done.made });
    this.postNodes(page, drop.tab);
    this.remember(drop.tab, held);
    if (held.board.changed() !== wasChanged) {
      this.shell.postTabs(page);
    }
  }

  private inTurn<T>(tab: string, work: () => Promise<T>): Promise<T> {
    const before = this.turns.get(tab) ?? Promise.resolve();
    const next = before.then(work, work);
    this.turns.set(tab, next);
    const done = () => {
      if (this.turns.get(tab) === next) {
        this.turns.delete(tab);
      }
    };
    void next.then(done, done);
    return next;
  }

  private reload(page: Page, tab: string): Promise<void> {
    return this.inTurn(tab, async () => {
      const held = this.held.get(tab);
      if (held === undefined) {
        return;
      }
      const read = await readBoardFile(this.access, held.file, maxBoardBytes);
      if (this.held.get(tab) !== held) {
        return;
      }
      if ('error' in read) {
        this.shell.notice(page, { level: 'error', message: read.error });
        return;
      }
      this.held.set(tab, read.held);
      this.remember(tab, read.held);
      for (const shownPage of this.pagesShowing(tab)) {
        this.postBoard(shownPage, tab, { reloaded: true });
        this.postNodes(shownPage, tab);
      }
      this.shell.postTabs(page);
    });
  }

  private save(
    page: Page,
    tab: string,
    options: {
      readonly file?: string | undefined;
      readonly overwriteChanged?: boolean;
    } = {},
  ): Promise<boolean> {
    return this.inTurn(tab, () => this.saveNow(page, tab, options));
  }

  private async saveNow(
    page: Page,
    tab: string,
    options: {
      readonly file?: string | undefined;
      readonly overwriteChanged?: boolean;
    } = {},
  ): Promise<boolean> {
    let held = this.held.get(tab);
    if (held === undefined) {
      const { file } = options;
      if (
        file === undefined ||
        !hasRecoveredBoard(this.access.recovery, tab, file)
      ) {
        return false;
      }
      const loading = {};
      this.loadingRecovery.set(tab, loading);
      let read: BoardFileRead;
      let cancelled = false;
      try {
        read = await readBoardFile(this.access, file, maxBoardBytes);
      } finally {
        cancelled = this.loadingRecovery.get(tab) !== loading;
        if (!cancelled) {
          this.loadingRecovery.delete(tab);
        }
      }
      if (cancelled) {
        return false;
      }
      if ('error' in read) {
        this.shell.notice(page, { level: 'error', message: read.error });
        return false;
      }
      held = this.held.get(tab);
      if (held === undefined) {
        if (!applyRecoveredBoard(this.access.recovery, tab, file, read.held)) {
          this.access.recovery?.drop(recoveryKey(tab));
          this.shell.postTabs(page);
          return true;
        }
        held = read.held;
        this.held.set(tab, held);
        this.remember(tab, held);
      }
    }
    if (!held.board.changed() && !held.made) {
      return true;
    }
    const onDisk = await boardStampOf(this.access, held.file, maxBoardBytes);
    if (this.held.get(tab) !== held) {
      return false;
    }
    if (
      needsOverwriteApproval(held, onDisk, options.overwriteChanged === true)
    ) {
      if (this.shown.get(page) === tab) {
        postTool.canvas(page, { type: 'askChangedOnDisk', tab });
      } else {
        this.shell.notice(page, {
          level: 'error',
          message: strings.editor.askedInTab(held.file),
        });
      }
      return false;
    }
    const checkpoint = held.board.checkpoint();
    const bytes = new TextEncoder().encode(checkpoint.text);
    try {
      await this.access.saveFile(held.file, bytes);
    } catch (error) {
      if (this.held.get(tab) !== held) {
        return false;
      }
      this.shell.notice(page, {
        level: 'error',
        message: saveFailureMessage(held.file, error, this.access.readOnly),
      });
      return false;
    }
    if (this.held.get(tab) !== held) {
      return false;
    }
    markBoardSaved(held, checkpoint, bytes);
    this.remember(tab, held);
    this.postBoard(page, tab);
    this.shell.postTabs(page);
    return true;
  }

  refreshShown(): Promise<void> {
    return Promise.resolve();
  }

  names(tabs: readonly Tab[]): ReadonlyMap<string, TabName> {
    const shown = new Map<string, TabName>();
    for (const tab of tabs) {
      if (tab.root !== undefined) {
        const name = path.basename(tab.root);
        shown.set(
          tab.id,
          this.unsaved.has(tab) ? { name, unsaved: true } : { name },
        );
      }
    }
    return shown;
  }

  readonly unsaved: ToolUnsaved = {
    has: (tab) => {
      const held = this.held.get(tab.id);
      if (held?.board.changed() === true || held?.made === true) {
        return true;
      }
      return (
        tab.root !== undefined &&
        hasRecoveredBoard(this.access.recovery, tab.id, tab.root)
      );
    },
    save: (page, tab) => this.save(page, tab.id, { file: tab.root }),
    discardAll: () => {
      const tabs = this.shell
        .tabs()
        .filter((tab) => tab.tool === 'canvas')
        .map((tab) => tab.id);
      for (const tab of new Set([
        ...this.held.keys(),
        ...this.loadingRecovery.keys(),
        ...tabs,
      ])) {
        this.forget(tab);
      }
    },
    discard: (tab) => this.forget(tab.id),
  };

  pathOf(tab: Tab): string | undefined {
    return tab.root;
  }

  visited(): void {}

  open(page: Page, files: readonly string[]): Promise<void> {
    const [file] = files;
    return file === undefined
      ? Promise.resolve()
      : this.shell.open(page, 'canvas', [file], true);
  }

  newTab(page: Page): Promise<void> {
    return openFreshFile(this.shell, page, this.access, 'canvas', 'canvas');
  }

  reloadSettings(): void {
    this.gridChange += 1;
    this.postSettingsToAll(this.showsGrid());
  }

  private showsGrid(): boolean {
    return this.access.showsGrid?.() ?? false;
  }

  private postSettings(page: Page, showGrid = this.showsGrid()): void {
    postTool.canvas(page, { type: 'settings', showGrid });
  }

  private postSettingsToAll(showGrid: boolean): void {
    for (const page of this.shell.pages()) {
      this.postSettings(page, showGrid);
    }
  }

  quit(): void {
    this.shown.clear();
    this.typedNodes.forEach((cancel) => cancel());
    this.typedNodes.clear();
    this.watching.forEach(({ stop }) => stop());
    this.watching.clear();
  }
}
