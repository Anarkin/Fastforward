import * as path from 'node:path';
import { randomBytes } from 'node:crypto';
import { isObject } from '../../../lib/main/json';
import type { RecoveryCopies } from '../../../lib/main/recoveryCopies';
import { realTimer, type Timer } from '../../../lib/main/timer';
import { hasCode } from '../../../lib/shared/errors';
import { reasonOf } from '../../../lib/main/reasons';
import type { Sentence } from '../../../lib/shared/sentences';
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
import { EditedBoard } from './edited';
import { dropOf } from './edits';
import { fileIn, nodeFilesOf, vaultOf, type FileAccess } from './nodeFiles';
import { boardOf } from './reading';
import { TitleCache } from './titleCache';

export interface CanvasAccess {
  readonly sizeOf: (file: string) => Promise<number>;
  readonly readFile: (file: string) => Promise<Buffer>;
  readonly saveFile: (file: string, bytes: Uint8Array) => Promise<unknown>;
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

const recoveryKey = (tab: string) => `canvas ${tab}`;

function recoveredText(copy: unknown, file: string): string | undefined {
  return isObject(copy) && copy.file === file && typeof copy.text === 'string'
    ? copy.text
    : undefined;
}

export const maxBoardBytes = 50 * 1024 * 1024;

function pointsElsewhere(held: Held, id: string): boolean {
  const read = held.board.read();
  const node =
    read.kind === 'board'
      ? read.board.nodes.find((each) => each.id === id)
      : undefined;
  return node?.type === 'file' || node?.type === 'link';
}

interface Held {
  readonly file: string;
  readonly board: EditedBoard;
  made: boolean;
  written?: string | undefined;
  toldChange?: string | undefined;
}

const newBoard = '{}';

type Read =
  | { readonly held: Held; readonly skipped: number }
  | { readonly error: Sentence };

const hexId = () => randomBytes(8).toString('hex');

export class CanvasTool implements Tool {
  readonly viewVersion = viewVersion;
  private shell: ShellAccess = unattachedShell;
  private readonly shown = new Map<Page, string>();
  private readonly toldSkipped = new Set<string>();
  private readonly held = new Map<string, Held>();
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
    const before = this.shown.get(page);
    this.shown.set(page, tab.id);
    if (before !== undefined && before !== tab.id) {
      this.unwatchHidden(before);
    }
    this.watched(tab.id, file);
    postTool.canvas(page, { type: 'show', tab: tab.id, file });
    const kept = this.held.get(tab.id);
    if (kept?.file === file && kept.board.changed()) {
      this.postBoard(page, tab.id);
      this.postNodes(page, tab.id);
      await this.inTurn(tab.id, () => this.changedOutside(tab.id, file));
      return;
    }
    await this.inTurn(tab.id, async () => {
      if (this.shown.get(page) !== tab.id) {
        return;
      }
      const read = await this.read(file);
      if (this.shown.get(page) !== tab.id) {
        return;
      }
      const current = this.held.get(tab.id);
      if (
        current?.file === file &&
        (current.board.changed() ||
          ('held' in read && read.held.board.text() === current.board.text()))
      ) {
        this.postBoard(page, tab.id);
        this.postNodes(page, tab.id);
        return;
      }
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
        return;
      }
      const hadRecovered = this.hasRecovered(tab.id, file);
      const recovered = recoveredText(
        this.access.recovery?.take(recoveryKey(tab.id)),
        file,
      );
      const brought =
        recovered !== undefined && read.held.board.recover(recovered);
      this.held.set(tab.id, read.held);
      this.remember(tab.id, read.held);
      this.postBoard(page, tab.id);
      this.postNodes(page, tab.id);
      if (brought) {
        this.shell.postTabs(page);
        this.shell.notice(page, {
          level: 'info',
          message: strings.editor.recovered(file),
        });
      } else if (hadRecovered) {
        this.shell.postTabs(page);
      }
      if (read.skipped > 0 && !this.toldSkipped.has(tab.id)) {
        this.toldSkipped.add(tab.id);
        this.shell.notice(page, {
          level: 'info',
          message: strings.canvas.skipped(file, read.skipped),
        });
      }
    });
  }

  private async read(file: string): Promise<Read> {
    try {
      const size = await this.access.sizeOf(file).catch((error: unknown) => {
        if (hasCode(error, 'ENOENT')) {
          return undefined;
        }
        throw error;
      });
      if (size === undefined) {
        return {
          held: { file, board: new EditedBoard(newBoard), made: true },
          skipped: 0,
        };
      }
      if (size > maxBoardBytes) {
        return { error: strings.canvas.tooLarge(file) };
      }
      const text = (await this.access.readFile(file)).toString();
      const read = boardOf(text);
      switch (read.kind) {
        case 'board': {
          const board = new EditedBoard(text);
          return {
            held: { file, board, made: false, written: board.text() },
            skipped: read.skipped,
          };
        }
        case 'notJson':
          return { error: strings.canvas.notJson(file) };
        case 'notBoard':
          return { error: strings.canvas.notBoard(file) };
        default:
          return read satisfies never;
      }
    } catch (error) {
      return { error: strings.textFile.couldNotRead(file, reasonOf(error)) };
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

  private unwatchHidden(tab: string): void {
    if (![...this.shown.values()].includes(tab)) {
      this.watching.get(tab)?.stop();
      this.watching.delete(tab);
    }
  }

  private async changedOutside(tab: string, file: string): Promise<void> {
    const held = this.held.get(tab);
    if (held?.file !== file) {
      return;
    }
    const read = await this.read(file);
    const onDisk = 'error' in read ? undefined : read.held.board.text();
    if (
      'error' in read ||
      onDisk === held.board.text() ||
      onDisk === held.written
    ) {
      return;
    }
    if (this.held.get(tab) !== held) {
      return;
    }
    const pages = [...this.shown]
      .filter(([, shown]) => shown === tab)
      .map(([page]) => page);
    if (held.board.changed()) {
      if (held.toldChange === onDisk || pages.length === 0) {
        return;
      }
      held.toldChange = onDisk;
      for (const page of pages) {
        this.shell.notice(page, {
          level: 'info',
          message: strings.editor.changedOutside(file),
        });
      }
      return;
    }
    this.held.set(tab, read.held);
    for (const page of pages) {
      this.postBoard(page, tab, { reloaded: true });
      this.postNodes(page, tab);
    }
  }

  shows(page: Page, tab: Tab): boolean {
    return this.shown.get(page) === tab.id;
  }

  hide(page: Page): void {
    const tab = this.shown.get(page);
    if (this.shown.delete(page)) {
      postTool.canvas(page, { type: 'hide' });
    }
    if (tab !== undefined) {
      this.unwatchHidden(tab);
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
    this.unwatchHidden(tab);
  }

  private hasRecovered(tab: string, file: string): boolean {
    return (
      recoveredText(this.access.recovery?.peek(recoveryKey(tab)), file) !==
      undefined
    );
  }

  private remember(tab: string, held: Held): void {
    if (held.board.changed()) {
      this.access.recovery?.keep(recoveryKey(tab), () => ({
        file: held.file,
        text: held.board.text(),
      }));
    } else {
      this.access.recovery?.drop(recoveryKey(tab));
    }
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
          pointsElsewhere(held, edit.id)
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
        await this.save(page, tab);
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
    held: Held,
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

  private save(page: Page, tab: string, file?: string): Promise<boolean> {
    return this.inTurn(tab, () => this.saveNow(page, tab, file));
  }

  private async saveNow(
    page: Page,
    tab: string,
    file?: string,
  ): Promise<boolean> {
    let held = this.held.get(tab);
    if (held === undefined) {
      if (file === undefined || !this.hasRecovered(tab, file)) {
        return false;
      }
      const loading = {};
      this.loadingRecovery.set(tab, loading);
      let read: Read;
      let cancelled = false;
      try {
        read = await this.read(file);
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
        const recovered = recoveredText(
          this.access.recovery?.take(recoveryKey(tab)),
          file,
        );
        if (recovered === undefined || !read.held.board.recover(recovered)) {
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
    const checkpoint = held.board.checkpoint();
    try {
      await this.access.saveFile(
        held.file,
        new TextEncoder().encode(checkpoint.text),
      );
    } catch (error) {
      if (this.held.get(tab) !== held) {
        return false;
      }
      this.shell.notice(page, {
        level: 'error',
        message:
          this.access.readOnly?.(error) === true
            ? strings.canvas.readOnly(held.file)
            : strings.canvas.couldNotSave(held.file, reasonOf(error)),
      });
      return false;
    }
    if (this.held.get(tab) !== held) {
      return false;
    }
    held.written = checkpoint.text;
    held.board.saved(checkpoint);
    held.made = false;
    this.remember(tab, held);
    this.postBoard(page, tab);
    this.shell.postTabs(page);
    return true;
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
                  ...(this.unsaved.has(tab) && { unsaved: true }),
                },
              ],
            ],
      ),
    );
  }

  readonly unsaved: ToolUnsaved = {
    has: (tab) => {
      if (this.held.get(tab.id)?.board.changed() === true) {
        return true;
      }
      return tab.root !== undefined && this.hasRecovered(tab.id, tab.root);
    },
    save: (page, tab) => this.save(page, tab.id, tab.root),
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
    discard: (tab) => {
      this.forget(tab.id);
    },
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

  newTab(): Promise<void> {
    return Promise.resolve();
  }

  reloadSettings(): void {
    this.gridChange += 1;
    this.postSettingsToAll(this.showsGrid());
  }

  private showsGrid(): boolean {
    return this.access.showsGrid?.() ?? false;
  }

  private postSettings(page: Page, showGrid = this.showsGrid()): void {
    postTool.canvas(page, {
      type: 'settings',
      showGrid,
    });
  }

  private postSettingsToAll(showGrid: boolean): void {
    for (const page of this.shell.pages()) {
      this.postSettings(page, showGrid);
    }
  }

  quit(): void {
    this.shown.clear();
    for (const { stop } of this.watching.values()) {
      stop();
    }
    this.watching.clear();
  }
}
