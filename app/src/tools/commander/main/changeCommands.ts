import type { Sentence } from '../../../lib/shared/sentences';
import { postTool, type Page } from '../../../shell/main/toolContract';
import type {
  ChangeFileInfo,
  ChangeProgress,
  RenamePair,
} from '../shared/changeFiles';
import type { CommanderToHost } from '../shared/protocol';
import { remapperOf } from '../shared/renamePaths';
import type { CommanderAccess } from './access';
import {
  applyUndoCompletion,
  batchRenameNotice,
  executeBatchRename,
  invertedPairs,
} from './batchRename';
import {
  actionableDatePlan,
  changeAttributesNotice,
  changeDatesNotice,
  runChangeAttributes,
  runChangeDates,
} from './changeDatesAttributes';
import { ChangeImageBroker } from './changeImageBroker';
import { changeImagesNotice, runChangeImages } from './changeImages';
import {
  applyMediaRead,
  createChangeSession,
  inspectOpenItems,
  listExistingRelatives,
  mediaFilePaths,
  openChangeTargets,
  orderedSessionItems,
  readChangeHistory,
  refreshChangeSession,
  refreshRenamedPanes,
  remapSessionItems,
  saveImageConfigHistory,
  saveRecentRename,
  validateRenamePairs,
  type ChangePaneRefresher,
  type ChangeSession,
} from './changeInspection';
import type { Sides } from './sides';

interface ChangeNotice {
  readonly level: 'info' | 'error';
  readonly message: string | Sentence;
}

type ChangeCommandsHost = ChangePaneRefresher;

export class ChangeCommands {
  private readonly sessions = new Map<string, ChangeSession>();
  private readonly openSequence = new Map<string, number>();
  private readonly runningWork = new Set<Promise<void>>();
  private readonly tabWork = new Map<string, Promise<void>>();
  private readonly images = new ChangeImageBroker();
  private disposing: Promise<void> | undefined;

  constructor(
    private readonly access: Pick<
      CommanderAccess,
      'platform' | 'store' | 'renameItem' | 'saveFile' | 'mediaMetadata'
    >,
    private readonly sides: Sides,
    private readonly host: ChangeCommandsHost,
  ) {}

  serveImage(url: URL): Promise<Response> {
    return this.images.serve(url);
  }

  handleImageRendered(
    page: Page,
    message: Extract<CommanderToHost, { type: 'changeImageRendered' }>,
  ): void {
    this.images.handleRendered(page, message);
  }

  cancelPage(page: Page): void {
    const affected = this.images.cancelPage(page);
    for (const [tab, session] of this.sessions) {
      if (affected.has(tab) || (page.disposed && session.page === page)) {
        session.workAbort?.abort();
      }
    }
  }

  private ownsTab(page: Page, tab: string): boolean {
    return this.sides.shown.get(page)?.tab === tab;
  }

  private isSessionBusy(session: ChangeSession): boolean {
    return (
      session.workAbort !== undefined ||
      session.workPromise !== undefined ||
      this.tabWork.has(session.tab)
    );
  }

  busy(): boolean {
    if (this.runningWork.size > 0) {
      return true;
    }
    for (const session of this.sessions.values()) {
      if (this.isSessionBusy(session)) {
        return true;
      }
    }
    return false;
  }

  resend(page: Page): void {
    const showing = this.sides.shown.get(page);
    if (showing === undefined) {
      return;
    }
    this.show(page, showing.tab);
  }

  private readySession(
    page: Page,
    tab: string,
    requireMediaLoaded = false,
  ): ChangeSession | undefined {
    if (!this.ownsTab(page, tab)) {
      return undefined;
    }
    const session = this.sessions.get(tab);
    if (
      session === undefined ||
      this.isSessionBusy(session) ||
      (requireMediaLoaded && session.mediaPending)
    ) {
      return undefined;
    }
    session.page = page;
    return session;
  }

  private postOpened(session: ChangeSession, restore: boolean): void {
    postTool.commander(session.page, {
      type: 'changeFilesOpened',
      tab: session.tab,
      side: session.side,
      folder: session.folder,
      initialTab: session.initialTab,
      items: session.items,
      existingRelatives: session.existingRelatives,
      ...readChangeHistory(this.access.store),
      canUndo: session.undoStack.length > 0,
      mediaLoading: session.mediaPending,
      ...(session.progress !== undefined && { progress: session.progress }),
      ...(restore && { restore: true }),
    });
  }

  show(page: Page, tab: string): void {
    const session = this.sessions.get(tab);
    if (session === undefined || page.disposed) {
      return;
    }
    session.page = page;
    this.postOpened(session, true);
  }

  async open(
    page: Page,
    message: Extract<CommanderToHost, { type: 'openChangeFiles' }>,
  ): Promise<void> {
    if (this.disposing !== undefined) {
      return;
    }
    const shown = this.sides.namingPane(
      page,
      message.tab,
      message.side,
      message.folder,
    );
    if (shown === undefined) {
      return;
    }
    const targets = openChangeTargets(
      shown.pane,
      message.names,
      this.access.platform,
    );
    if (!targets.ok) {
      if (targets.error !== undefined) {
        this.postNotice(page, { level: 'error', message: targets.error });
      }
      return;
    }
    const seq = (this.openSequence.get(message.tab) ?? 0) + 1;
    this.openSequence.set(message.tab, seq);
    this.closeSession(message.tab);

    const folder = shown.pane.folder;
    const stillOpen = () =>
      !page.disposed &&
      this.ownsTab(page, message.tab) &&
      this.openSequence.get(message.tab) === seq &&
      this.sides.namingPane(page, message.tab, message.side, folder)?.pane ===
        shown.pane &&
      shown.pane.archive === undefined &&
      shown.pane.elevated !== true;

    const prior = this.tabWork.get(message.tab);
    if (prior !== undefined) {
      await prior.catch(() => undefined);
      if (!stillOpen()) {
        return;
      }
    }

    const { items, existingRelatives } = await inspectOpenItems(
      folder,
      targets.names,
      this.access.platform,
    );
    if (!stillOpen()) {
      return;
    }
    const mediaPaths = mediaFilePaths(folder, items);
    const mediaLoading =
      mediaPaths.length > 0 && this.access.mediaMetadata !== undefined;

    const session = createChangeSession({
      tab: message.tab,
      side: message.side,
      folder,
      initialTab: message.initialTab,
      page,
      items,
      existingRelatives,
      mediaPending: mediaLoading,
    });
    this.sessions.set(message.tab, session);
    this.postOpened(session, false);

    if (mediaLoading) {
      this.startMediaLoad(session, mediaPaths);
    }
  }

  close(page: Page, tab: string): void {
    if (!this.ownsTab(page, tab)) {
      return;
    }
    this.openSequence.set(tab, (this.openSequence.get(tab) ?? 0) + 1);
    this.closeSession(tab);
    if (!page.disposed) {
      postTool.commander(page, { type: 'changeFilesClosed', tab });
    }
  }

  closeTab(tab: string): void {
    this.openSequence.delete(tab);
    this.closeSession(tab);
  }

  stop(page: Page, tab: string): void {
    if (!this.ownsTab(page, tab)) {
      return;
    }
    this.sessions.get(tab)?.workAbort?.abort();
  }

  quit(): void {
    if (this.disposing !== undefined) {
      return;
    }
    const activeWork: Promise<void>[] = [...this.runningWork];
    for (const [tab, session] of this.sessions) {
      if (session.workPromise !== undefined) {
        activeWork.push(session.workPromise);
      }
      this.closeSession(tab);
    }
    this.openSequence.clear();
    const dispose = this.access.mediaMetadata?.dispose?.();
    this.disposing = Promise.allSettled([
      ...activeWork,
      ...(dispose === undefined ? [] : [dispose]),
    ]).then(() => undefined);
  }

  quitEnded(): Promise<void> {
    return this.disposing ?? Promise.resolve();
  }

  async applyRename(
    page: Page,
    message: Extract<CommanderToHost, { type: 'applyChangeRename' }>,
  ): Promise<void> {
    const session = this.readySession(page, message.tab);
    if (session === undefined) {
      return;
    }
    const validPairs = validateRenamePairs(
      session.items,
      message.pairs,
      this.access.platform,
    );
    if (validPairs === undefined || validPairs.length === 0) {
      return;
    }
    await this.runRename(
      session,
      'rename',
      validPairs,
      'deepestFirst',
      (completed) => {
        session.undoStack.push(completed);
        void this.host
          .shell()
          .track(saveRecentRename(this.access.store, message.config));
      },
    );
  }

  async undoRename(page: Page, tab: string): Promise<void> {
    const session = this.readySession(page, tab);
    const last = session?.undoStack.at(-1);
    if (session === undefined || last === undefined) {
      return;
    }
    await this.runRename(
      session,
      'undo',
      invertedPairs(last),
      'shallowestFirst',
      (done) => applyUndoCompletion(session.undoStack, done),
    );
  }

  private async trackWork(
    session: ChangeSession,
    running: Promise<void>,
    onDone: () => void,
  ): Promise<void> {
    session.workPromise = running;
    this.runningWork.add(running);
    this.tabWork.set(session.tab, running);
    try {
      await running;
    } finally {
      this.runningWork.delete(running);
      if (this.tabWork.get(session.tab) === running) {
        this.tabWork.delete(session.tab);
      }
      if (session.workPromise === running) {
        session.workPromise = undefined;
      }
      onDone();
    }
  }

  private async runRename(
    session: ChangeSession,
    kind: 'rename' | 'undo',
    pairs: readonly RenamePair[],
    order: 'deepestFirst' | 'shallowestFirst',
    onCompleted: (completed: readonly RenamePair[]) => void,
  ): Promise<void> {
    const hadMediaLoad = this.stopMediaLoad(session, false);
    const controller = new AbortController();
    session.workAbort = controller;
    const running = (async () => {
      const result = await executeBatchRename(session.folder, pairs, {
        platform: this.access.platform,
        order,
        ...(this.access.renameItem !== undefined && {
          rename: this.access.renameItem,
        }),
      });
      const stillCurrent = this.sessions.get(session.tab) === session;
      if (stillCurrent && result.completed.length > 0) {
        onCompleted(result.completed);
      }
      this.finishRename(session, kind, result, stillCurrent);
    })();
    await this.trackWork(session, running, () => {
      if (session.workAbort === controller) {
        session.workAbort = undefined;
      }
      if (hadMediaLoad) {
        this.resumeMediaLoad(session);
      }
    });
  }

  private async runSessionWork(
    session: ChangeSession,
    options: {
      readonly pauseMedia: boolean;
      readonly refreshExisting?: boolean;
      readonly run: (signal: AbortSignal) => Promise<{
        readonly touched: readonly string[];
        readonly moved?: readonly RenamePair[];
        readonly reloadMedia: boolean;
        readonly notice?: ChangeNotice;
      }>;
    },
  ): Promise<void> {
    const hadMediaLoad = options.pauseMedia
      ? this.stopMediaLoad(session, false)
      : false;
    const controller = new AbortController();
    let refreshController = controller;
    let reloadedMedia: ReadonlySet<string> | undefined;
    session.workAbort = controller;
    const running = (async () => {
      let notice: ChangeNotice | undefined;
      try {
        const result = await options.run(controller.signal);
        notice = result.notice;
        const moved = result.moved ?? [];
        if (
          this.disposing === undefined &&
          (result.touched.length > 0 || moved.length > 0)
        ) {
          if (controller.signal.aborted) {
            refreshController = new AbortController();
            session.workAbort = refreshController;
          }
          const refreshed = await refreshChangeSession({
            sides: this.sides,
            host: this.host,
            platform: this.access.platform,
            folder: session.folder,
            items: session.items,
            touched: result.touched,
            moved,
            reloadMedia: result.reloadMedia,
            refreshExisting: options.refreshExisting === true,
            mediaMetadata: this.access.mediaMetadata,
            signal: refreshController.signal,
            stillActive: () => this.disposing === undefined,
          });
          reloadedMedia = refreshed.reloaded;
          if (this.sessions.get(session.tab) === session) {
            session.items = refreshed.items;
            if (moved.length > 0) {
              session.undoStack.length = 0;
            }
            if (refreshed.existingRelatives !== undefined) {
              session.existingRelatives = refreshed.existingRelatives;
            }
          }
        }
        this.postUpdated(session, moved);
      } finally {
        if (
          session.workAbort === controller ||
          session.workAbort === refreshController
        ) {
          session.workAbort = undefined;
        }
        this.postProgress(session, undefined);
      }
      this.postNotice(session.page, notice);
    })();
    await this.trackWork(session, running, () => {
      if (hadMediaLoad) {
        this.resumeMediaLoad(session, reloadedMedia);
      }
    });
  }

  async applyDates(
    page: Page,
    message: Extract<CommanderToHost, { type: 'applyChangeDates' }>,
  ): Promise<void> {
    const session = this.readySession(page, message.tab);
    if (session === undefined) {
      return;
    }
    const targets =
      this.access.platform === 'win32'
        ? message.targets
        : { ...message.targets, created: false };
    const ordered = orderedSessionItems(session.items, message.relatives);
    const actionable = actionableDatePlan(
      ordered,
      targets,
      message.action,
      message.offsetMinutes,
      session.mediaPending,
    );
    if (actionable.length === 0) {
      return;
    }
    await this.runSessionWork(session, {
      pauseMedia: true,
      run: async (signal) => {
        const result = await runChangeDates({
          folder: session.folder,
          actionable,
          action: message.action,
          offsetMinutes: message.offsetMinutes,
          platform: this.access.platform,
          mediaMetadata: this.access.mediaMetadata,
          signal,
          onProgress: (progress) => this.postProgress(session, progress),
        });
        const notice = changeDatesNotice(result);
        return {
          touched: result.touched,
          reloadMedia: result.mediaWritten,
          ...(notice !== undefined && { notice }),
        };
      },
    });
  }

  async applyAttributes(
    page: Page,
    message: Extract<CommanderToHost, { type: 'applyChangeAttributes' }>,
  ): Promise<void> {
    const session = this.readySession(page, message.tab);
    if (session === undefined) {
      return;
    }
    const ordered = orderedSessionItems(session.items, message.relatives);
    if (ordered.length === 0) {
      return;
    }
    await this.runSessionWork(session, {
      pauseMedia: true,
      run: async (signal) => {
        const result = await runChangeAttributes({
          folder: session.folder,
          items: ordered,
          changes: message.changes,
          platform: this.access.platform,
          signal,
          onProgress: (progress) => this.postProgress(session, progress),
        });
        const notice = changeAttributesNotice(result);
        return {
          touched: result.touched,
          reloadMedia: false,
          ...(notice !== undefined && { notice }),
        };
      },
    });
  }

  async applyImages(
    page: Page,
    message: Extract<CommanderToHost, { type: 'applyChangeImages' }>,
  ): Promise<void> {
    const session = this.readySession(page, message.tab, true);
    if (session === undefined) {
      return;
    }
    await this.runSessionWork(session, {
      pauseMedia: false,
      refreshExisting: true,
      run: async (signal) => {
        const ordered = orderedSessionItems(session.items, message.relatives);
        if (ordered.length === 0) {
          return { touched: [], reloadMedia: false };
        }
        const existingRelatives = await listExistingRelatives(
          session.folder,
          session.items,
          this.access.platform,
        );
        if (signal.aborted || this.sessions.get(session.tab) !== session) {
          return { touched: [], reloadMedia: false };
        }
        session.existingRelatives = existingRelatives;
        const outcome = await runChangeImages({
          folder: session.folder,
          tab: session.tab,
          page: () => session.page,
          items: ordered,
          existingRelatives,
          config: message.config,
          platform: this.access.platform,
          broker: this.images,
          mediaMetadata: this.access.mediaMetadata,
          ...(this.access.saveFile !== undefined && {
            saveFile: this.access.saveFile,
          }),
          ...(this.access.renameItem !== undefined && {
            renameFile: this.access.renameItem,
          }),
          signal,
          onProgress: (done, total, current) => {
            this.postProgress(session, {
              kind: 'images',
              done,
              total,
              current,
            });
          },
        });
        if (outcome.succeeded > 0) {
          await saveImageConfigHistory(this.access.store, message.config);
        }
        const notice = changeImagesNotice(
          outcome,
          message.config.outputMode === 'copy',
        );
        return {
          touched: outcome.touched,
          moved: outcome.moved,
          reloadMedia: true,
          ...(notice !== undefined && { notice }),
        };
      },
    });
  }

  private postNotice(page: Page, notice: ChangeNotice | undefined): void {
    if (notice !== undefined && !page.disposed) {
      this.host.shell().notice(page, notice);
    }
  }

  private finishRename(
    session: ChangeSession,
    kind: 'rename' | 'undo',
    result: Awaited<ReturnType<typeof executeBatchRename>>,
    stillCurrent: boolean,
  ): void {
    const platform = this.access.platform;
    if (result.moved.length > 0) {
      if (stillCurrent) {
        session.items = remapSessionItems(
          session.items,
          result.moved,
          platform,
        );
        session.existingRelatives = session.existingRelatives.map(
          remapperOf(result.moved, platform),
        );
      }
      if (this.disposing === undefined) {
        refreshRenamedPanes(
          this.sides,
          this.host,
          platform,
          session.folder,
          result.moved,
        );
      }
    }
    if (stillCurrent) {
      this.postUpdated(session, result.moved);
    }
    if (this.disposing !== undefined) {
      return;
    }
    const targetPage = session.page.disposed
      ? this.host.shell().page()
      : session.page;
    if (targetPage !== undefined) {
      this.postNotice(targetPage, batchRenameNotice(kind, result));
    }
  }

  private stopMediaLoad(
    session: ChangeSession,
    clearPending: boolean,
  ): boolean {
    const wasPending = session.mediaPending;
    if (clearPending) {
      session.mediaPending = false;
    }
    const controller = session.mediaAbort;
    if (controller !== undefined) {
      session.mediaAbort = undefined;
      controller.abort();
    }
    return wasPending;
  }

  private finishMediaLoad(
    session: ChangeSession,
    media: Record<string, NonNullable<ChangeFileInfo['media']>>,
  ): void {
    session.mediaAbort = undefined;
    session.mediaPending = false;
    if (!session.page.disposed) {
      postTool.commander(session.page, {
        type: 'changeFilesMedia',
        tab: session.tab,
        media,
      });
    }
  }

  private postUpdated(
    session: ChangeSession,
    renamed?: readonly RenamePair[],
  ): void {
    if (session.page.disposed || this.sessions.get(session.tab) !== session) {
      return;
    }
    postTool.commander(session.page, {
      type: 'changeFilesUpdated',
      tab: session.tab,
      items: session.items,
      existingRelatives: session.existingRelatives,
      ...readChangeHistory(this.access.store),
      canUndo: session.undoStack.length > 0,
      ...(renamed !== undefined && renamed.length > 0 && { renamed }),
    });
  }

  private postProgress(
    session: ChangeSession,
    progress: ChangeProgress | undefined,
  ): void {
    session.progress = progress;
    if (this.sessions.get(session.tab) === session && !session.page.disposed) {
      postTool.commander(session.page, {
        type: 'changeFilesProgress',
        tab: session.tab,
        progress,
      });
    }
  }

  private startMediaLoad(
    session: ChangeSession,
    mediaPaths: readonly string[],
  ): void {
    const mediaMetadata = this.access.mediaMetadata;
    if (mediaMetadata === undefined || mediaPaths.length === 0) {
      return;
    }
    const controller = new AbortController();
    session.mediaAbort = controller;
    void this.host.shell().track(
      mediaMetadata
        .read(mediaPaths, controller.signal)
        .then((read) => {
          if (
            this.sessions.get(session.tab) !== session ||
            session.mediaAbort !== controller
          ) {
            return;
          }
          const applied = applyMediaRead(session.folder, session.items, read);
          session.items = applied.items;
          this.finishMediaLoad(session, applied.byRelative);
        })
        .catch(() => {
          if (
            this.sessions.get(session.tab) === session &&
            session.mediaAbort === controller
          ) {
            this.finishMediaLoad(session, {});
          }
        }),
    );
  }

  private resumeMediaLoad(
    session: ChangeSession,
    skipRelatives?: ReadonlySet<string>,
  ): void {
    if (this.sessions.get(session.tab) !== session || !session.mediaPending) {
      return;
    }
    const mediaPaths = mediaFilePaths(
      session.folder,
      session.items,
      skipRelatives,
    );
    if (mediaPaths.length > 0 && this.access.mediaMetadata !== undefined) {
      this.startMediaLoad(session, mediaPaths);
    } else {
      this.finishMediaLoad(session, {});
    }
  }

  private closeSession(tab: string): void {
    const existing = this.sessions.get(tab);
    if (existing === undefined) {
      return;
    }
    this.stopMediaLoad(existing, true);
    this.images.cancelTab(tab);
    existing.workAbort?.abort();
    this.sessions.delete(tab);
  }
}
