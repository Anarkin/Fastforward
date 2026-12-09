import * as path from 'node:path';
import { strings } from '../../../lib/shared/strings';
import { postTool, type Page } from '../../../shell/main/toolContract';
import {
  isActionableDatePlanItem,
  planDateChanges,
  writeFallbackOffsetOf,
  type ChangeFileInfo,
  type ChangeProgress,
  type ChangeTab,
  type RenameConfig,
  type RenamePair,
} from '../shared/changeFiles';
import { timestampOfDateParts } from '../shared/dateParts';
import { isMediaFile, type MediaInfo } from '../shared/mediaTypes';
import { parentFolder, type CommanderToHost } from '../shared/protocol';
import { isSafeRelative, relativeBaseOf } from '../shared/renamePlan';
import type { Side } from '../shared/sides';
import type { CommanderAccess } from './access';
import { executeBatchRename, invertedPairs } from './batchRename';
import {
  decodeRecent,
  inspectChangeFile,
  isAbortError,
  nextRecentRenames,
  orderedSessionItems,
  recentStoreKey,
  refreshInspectedItems,
  refreshRenamedPanes,
  refreshTouchedPanes,
  remapSessionItems,
  validateRenamePairs,
  type ChangePaneRefresher,
} from './changeInspection';
import { writeFileFlags } from './fileFlags';
import { setFileTimes } from './fileTimes';
import { listedIn } from './listedEntries';
import type { Sides } from './sides';

interface ChangeSession {
  readonly tab: string;
  readonly side: Side;
  readonly folder: string;
  readonly initialTab: ChangeTab;
  page: Page;
  items: ChangeFileInfo[];
  readonly undoStack: (readonly RenamePair[])[];
  mediaAbort: AbortController | undefined;
  workAbort: AbortController | undefined;
  workPromise: Promise<void> | undefined;
  progress: ChangeProgress | undefined;
}

type ChangeCommandsHost = ChangePaneRefresher;

export class ChangeCommands {
  private readonly sessions = new Map<string, ChangeSession>();
  private readonly openSequence = new Map<string, number>();
  private disposing: Promise<void> | undefined;

  constructor(
    private readonly access: Pick<
      CommanderAccess,
      'platform' | 'store' | 'renameItem' | 'mediaMetadata'
    >,
    private readonly sides: Sides,
    private readonly host: ChangeCommandsHost,
  ) {}

  private ownsTab(page: Page, tab: string): boolean {
    return this.sides.shown.get(page)?.tab === tab;
  }

  private isSessionBusy(session: ChangeSession): boolean {
    return session.workAbort !== undefined || session.workPromise !== undefined;
  }

  busy(): boolean {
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

  show(page: Page, tab: string): void {
    const session = this.sessions.get(tab);
    if (session === undefined || page.disposed) {
      return;
    }
    session.page = page;
    const recent = decodeRecent(this.access.store.get(recentStoreKey));
    postTool.commander(page, {
      type: 'changeFilesOpened',
      tab: session.tab,
      side: session.side,
      folder: session.folder,
      initialTab: session.initialTab,
      items: session.items,
      recent,
      canUndo: session.undoStack.length > 0,
      mediaLoading: session.mediaAbort !== undefined,
      ...(session.progress !== undefined && { progress: session.progress }),
      restore: true,
    });
  }

  async open(
    page: Page,
    message: Extract<CommanderToHost, { type: 'openChangeFiles' }>,
  ): Promise<void> {
    const shown = this.sides.namingPane(
      page,
      message.tab,
      message.side,
      message.folder,
    );
    if (shown === undefined) {
      return;
    }
    if (shown.pane.archive !== undefined) {
      this.host.shell().notice(page, {
        level: 'error',
        message: strings.commander.changeFilesInArchive,
      });
      return;
    }
    if (shown.pane.elevated === true) {
      this.host.shell().notice(page, {
        level: 'error',
        message: strings.commander.changeFilesAsAdministrator,
      });
      return;
    }
    const validNames = [
      ...new Set(
        message.names.filter(
          (name) =>
            name !== parentFolder &&
            isSafeRelative(name, this.access.platform) &&
            listedIn(shown.pane, name) !== undefined,
        ),
      ),
    ];
    if (validNames.length === 0) {
      return;
    }
    const seq = (this.openSequence.get(message.tab) ?? 0) + 1;
    this.openSequence.set(message.tab, seq);
    this.closeSession(message.tab);

    const folder = shown.pane.folder;
    const items = await Promise.all(
      validNames.map((relative) =>
        inspectChangeFile(folder, relative, this.access.platform),
      ),
    );
    if (
      page.disposed ||
      !this.ownsTab(page, message.tab) ||
      this.openSequence.get(message.tab) !== seq
    ) {
      return;
    }
    const recent = decodeRecent(this.access.store.get(recentStoreKey));
    const mediaPaths = items
      .filter((item) => !item.folder && isMediaFile(item.name))
      .map((item) => ({
        relative: item.relative,
        full: path.join(folder, item.relative),
      }));
    const mediaLoading =
      mediaPaths.length > 0 && this.access.mediaMetadata !== undefined;

    const session: ChangeSession = {
      tab: message.tab,
      side: message.side,
      folder,
      initialTab: message.initialTab,
      page,
      items,
      undoStack: [],
      mediaAbort: mediaLoading ? new AbortController() : undefined,
      workAbort: undefined,
      workPromise: undefined,
      progress: undefined,
    };
    this.sessions.set(message.tab, session);

    postTool.commander(page, {
      type: 'changeFilesOpened',
      tab: message.tab,
      side: message.side,
      folder,
      initialTab: message.initialTab,
      items,
      recent,
      canUndo: false,
      mediaLoading,
    });

    if (mediaLoading && this.access.mediaMetadata !== undefined) {
      const controller = session.mediaAbort;
      void this.host.shell().track(
        this.access.mediaMetadata
          .read(
            mediaPaths.map((entry) => entry.full),
            controller?.signal,
          )
          .then((read) => {
            if (this.sessions.get(message.tab) !== session) {
              return;
            }
            const byRelative: Record<string, MediaInfo> = {};
            const nextItems = session.items.map((item) => {
              const full = path.join(folder, item.relative);
              const info = read.get(full);
              if (info === undefined) {
                return item;
              }
              byRelative[item.relative] = info;
              return { ...item, media: info };
            });
            session.items = nextItems;
            session.mediaAbort = undefined;
            if (!session.page.disposed) {
              postTool.commander(session.page, {
                type: 'changeFilesMedia',
                tab: message.tab,
                media: byRelative,
              });
            }
          })
          .catch(() => {
            if (this.sessions.get(message.tab) === session) {
              session.mediaAbort = undefined;
              if (!session.page.disposed) {
                postTool.commander(session.page, {
                  type: 'changeFilesMedia',
                  tab: message.tab,
                  media: {},
                });
              }
            }
          }),
      );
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
    this.openSequence.set(tab, (this.openSequence.get(tab) ?? 0) + 1);
    this.closeSession(tab);
  }

  stop(page: Page, tab: string): void {
    if (!this.ownsTab(page, tab)) {
      return;
    }
    this.sessions.get(tab)?.workAbort?.abort();
  }

  quit(): void {
    const activeWork: Promise<void>[] = [];
    for (const [tab, session] of this.sessions) {
      if (session.workPromise !== undefined) {
        activeWork.push(session.workPromise);
      }
      this.closeSession(tab);
    }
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
    if (!this.ownsTab(page, message.tab)) {
      return;
    }
    const session = this.sessions.get(message.tab);
    if (session === undefined || this.isSessionBusy(session)) {
      return;
    }
    session.page = page;
    const platform = this.access.platform;
    const validPairs = validateRenamePairs(
      session.items,
      message.pairs,
      platform,
    );
    if (validPairs === undefined || validPairs.length === 0) {
      return;
    }

    const controller = new AbortController();
    session.workAbort = controller;
    const running = (async () => {
      const result = await executeBatchRename(session.folder, validPairs, {
        platform,
        order: 'deepestFirst',
        ...(this.access.renameItem !== undefined && {
          rename: this.access.renameItem,
        }),
      });
      if (this.sessions.get(session.tab) !== session) {
        return;
      }

      if (result.completed.length > 0) {
        session.undoStack.push(result.completed);
        session.items = remapSessionItems(
          session.items,
          result.completed,
          platform,
        );
        this.recordRecent(message.config);
        refreshRenamedPanes(
          this.sides,
          this.host,
          platform,
          session.folder,
          result.completed,
        );
      }

      const targetPage = session.page;
      if (!targetPage.disposed) {
        const recent = decodeRecent(this.access.store.get(recentStoreKey));
        postTool.commander(targetPage, {
          type: 'changeFilesUpdated',
          tab: session.tab,
          items: session.items,
          recent,
          canUndo: session.undoStack.length > 0,
          ...(result.completed.length > 0 && { renamed: result.completed }),
        });
      }

      if (result.failed.length > 0) {
        this.host.shell().notice(targetPage, {
          level: 'error',
          message: strings.commander.changeRenamePartial(
            result.completed.length,
            result.failed.length,
          ),
        });
      } else if (result.completed.length > 0) {
        this.host.shell().notice(targetPage, {
          level: 'info',
          message: strings.commander.changeRenamedCount(
            result.completed.length,
          ),
        });
      }
    })();
    session.workPromise = running;
    try {
      await running;
    } finally {
      if (session.workAbort === controller) {
        session.workAbort = undefined;
      }
      if (session.workPromise === running) {
        session.workPromise = undefined;
      }
    }
  }

  async undoRename(page: Page, tab: string): Promise<void> {
    if (!this.ownsTab(page, tab)) {
      return;
    }
    const session = this.sessions.get(tab);
    if (
      session === undefined ||
      this.isSessionBusy(session) ||
      session.undoStack.length === 0
    ) {
      return;
    }
    session.page = page;
    const last = session.undoStack.at(-1);
    if (last === undefined) {
      return;
    }
    const platform = this.access.platform;
    const controller = new AbortController();
    session.workAbort = controller;
    const running = (async () => {
      const inverse = invertedPairs(last);
      const result = await executeBatchRename(session.folder, inverse, {
        platform,
        order: 'shallowestFirst',
        ...(this.access.renameItem !== undefined && {
          rename: this.access.renameItem,
        }),
      });
      if (this.sessions.get(session.tab) !== session) {
        return;
      }
      if (result.completed.length > 0) {
        session.undoStack.pop();
        session.items = remapSessionItems(
          session.items,
          result.completed,
          platform,
        );
        refreshRenamedPanes(
          this.sides,
          this.host,
          platform,
          session.folder,
          result.completed,
        );
      }
      const targetPage = session.page;
      if (!targetPage.disposed) {
        const recent = decodeRecent(this.access.store.get(recentStoreKey));
        postTool.commander(targetPage, {
          type: 'changeFilesUpdated',
          tab: session.tab,
          items: session.items,
          recent,
          canUndo: session.undoStack.length > 0,
          ...(result.completed.length > 0 && { renamed: result.completed }),
        });
      }
      if (result.failed.length > 0) {
        this.host.shell().notice(targetPage, {
          level: 'error',
          message: strings.commander.changeUndoPartial(
            result.completed.length,
            result.failed.length,
          ),
        });
      } else if (result.completed.length > 0) {
        this.host.shell().notice(targetPage, {
          level: 'info',
          message: strings.commander.changeUndoneCount(result.completed.length),
        });
      }
    })();
    session.workPromise = running;
    try {
      await running;
    } finally {
      if (session.workAbort === controller) {
        session.workAbort = undefined;
      }
      if (session.workPromise === running) {
        session.workPromise = undefined;
      }
    }
  }

  async applyDates(
    page: Page,
    message: Extract<CommanderToHost, { type: 'applyChangeDates' }>,
  ): Promise<void> {
    if (!this.ownsTab(page, message.tab)) {
      return;
    }
    const session = this.sessions.get(message.tab);
    if (session === undefined || this.isSessionBusy(session)) {
      return;
    }
    session.page = page;
    const ordered = orderedSessionItems(session.items, message.relatives);
    const plan = planDateChanges(
      ordered,
      message.targets,
      message.action,
      message.offsetMinutes,
    );
    const actionable = plan.filter(isActionableDatePlanItem);
    if (actionable.length === 0) {
      return;
    }

    const controller = new AbortController();
    session.workAbort = controller;
    const running = (async () => {
      let succeeded = 0;
      let failed = 0;
      let stopped = false;
      const touched: string[] = [];

      try {
        for (let i = 0; i < actionable.length; i++) {
          if (controller.signal.aborted) {
            stopped = true;
            break;
          }
          const item = actionable[i];
          const full = path.join(session.folder, item.relative);
          const progress: ChangeProgress = {
            kind: 'dates',
            done: i,
            total: actionable.length,
            current: relativeBaseOf(item.relative, this.access.platform),
          };
          session.progress = progress;
          if (!session.page.disposed) {
            postTool.commander(session.page, {
              type: 'changeFilesProgress',
              tab: session.tab,
              progress,
            });
          }
          try {
            const targetDate = item.newDate;
            if (targetDate !== undefined) {
              if (item.writeMedia && this.access.mediaMetadata !== undefined) {
                const offset = writeFallbackOffsetOf(
                  message.action,
                  message.offsetMinutes,
                  targetDate,
                );
                await this.access.mediaMetadata.writeDate(
                  full,
                  targetDate,
                  offset,
                  controller.signal,
                );
              }
              if (item.writeModified || item.writeCreated) {
                const ms = timestampOfDateParts(targetDate);
                await setFileTimes(full, {
                  ...(item.writeModified && { modified: ms }),
                  ...(item.writeCreated && { created: ms }),
                });
              }
            }
            succeeded++;
            touched.push(item.relative);
          } catch (error) {
            if (isAbortError(error) || controller.signal.aborted) {
              stopped = true;
              break;
            }
            failed++;
          }
        }

        if (touched.length > 0 && this.sessions.get(session.tab) === session) {
          const nextItems = await refreshInspectedItems(
            session.folder,
            session.items,
            touched,
            true,
            this.access.platform,
            this.access.mediaMetadata,
          );
          if (this.sessions.get(session.tab) === session) {
            session.items = nextItems;
            refreshTouchedPanes(
              this.sides,
              this.host,
              this.access.platform,
              session.folder,
              touched,
            );
          }
        }

        if (
          !session.page.disposed &&
          this.sessions.get(session.tab) === session
        ) {
          const recent = decodeRecent(this.access.store.get(recentStoreKey));
          postTool.commander(session.page, {
            type: 'changeFilesUpdated',
            tab: session.tab,
            items: session.items,
            recent,
            canUndo: session.undoStack.length > 0,
          });
        }
      } finally {
        session.progress = undefined;
        if (session.workAbort === controller) {
          session.workAbort = undefined;
        }
        if (
          this.sessions.get(session.tab) === session &&
          !session.page.disposed
        ) {
          postTool.commander(session.page, {
            type: 'changeFilesProgress',
            tab: session.tab,
            progress: undefined,
          });
        }
      }

      if (stopped) {
        this.host.shell().notice(session.page, {
          level: 'info',
          message: strings.commander.changeDatesStopped(succeeded),
        });
      } else if (failed > 0) {
        this.host.shell().notice(session.page, {
          level: 'error',
          message: strings.commander.changeDatesPartial(succeeded, failed),
        });
      } else if (succeeded > 0) {
        this.host.shell().notice(session.page, {
          level: 'info',
          message: strings.commander.changeDatesCount(succeeded),
        });
      }
    })();
    session.workPromise = running;
    try {
      await running;
    } finally {
      if (session.workPromise === running) {
        session.workPromise = undefined;
      }
    }
  }

  async applyAttributes(
    page: Page,
    message: Extract<CommanderToHost, { type: 'applyChangeAttributes' }>,
  ): Promise<void> {
    if (!this.ownsTab(page, message.tab)) {
      return;
    }
    const session = this.sessions.get(message.tab);
    if (session === undefined || this.isSessionBusy(session)) {
      return;
    }
    session.page = page;
    const ordered = orderedSessionItems(session.items, message.relatives);
    if (ordered.length === 0) {
      return;
    }
    const controller = new AbortController();
    session.workAbort = controller;
    const running = (async () => {
      let succeeded = 0;
      let failed = 0;
      const touched: string[] = [];

      try {
        for (let i = 0; i < ordered.length; i++) {
          if (controller.signal.aborted) {
            break;
          }
          const item = ordered[i];
          const full = path.join(session.folder, item.relative);
          const progress: ChangeProgress = {
            kind: 'attributes',
            done: i,
            total: ordered.length,
            current: item.name,
          };
          session.progress = progress;
          if (!session.page.disposed) {
            postTool.commander(session.page, {
              type: 'changeFilesProgress',
              tab: session.tab,
              progress,
            });
          }
          try {
            await writeFileFlags(full, message.changes, this.access.platform);
            succeeded++;
            touched.push(item.relative);
          } catch {
            failed++;
          }
        }

        if (touched.length > 0 && this.sessions.get(session.tab) === session) {
          const nextItems = await refreshInspectedItems(
            session.folder,
            session.items,
            touched,
            false,
            this.access.platform,
            this.access.mediaMetadata,
          );
          if (this.sessions.get(session.tab) === session) {
            session.items = nextItems;
            refreshTouchedPanes(
              this.sides,
              this.host,
              this.access.platform,
              session.folder,
              touched,
            );
          }
        }

        if (
          !session.page.disposed &&
          this.sessions.get(session.tab) === session
        ) {
          const recent = decodeRecent(this.access.store.get(recentStoreKey));
          postTool.commander(session.page, {
            type: 'changeFilesUpdated',
            tab: session.tab,
            items: session.items,
            recent,
            canUndo: session.undoStack.length > 0,
          });
        }
      } finally {
        session.progress = undefined;
        if (session.workAbort === controller) {
          session.workAbort = undefined;
        }
        if (
          this.sessions.get(session.tab) === session &&
          !session.page.disposed
        ) {
          postTool.commander(session.page, {
            type: 'changeFilesProgress',
            tab: session.tab,
            progress: undefined,
          });
        }
      }

      if (failed > 0) {
        this.host.shell().notice(session.page, {
          level: 'error',
          message: strings.commander.changeAttributesPartial(succeeded, failed),
        });
      } else if (succeeded > 0) {
        this.host.shell().notice(session.page, {
          level: 'info',
          message: strings.commander.changeAttributesCount(succeeded),
        });
      }
    })();
    session.workPromise = running;
    try {
      await running;
    } finally {
      if (session.workPromise === running) {
        session.workPromise = undefined;
      }
    }
  }

  private recordRecent(config: RenameConfig): void {
    const next = nextRecentRenames(
      this.access.store.get(recentStoreKey),
      config,
    );
    void this.host
      .shell()
      .track(
        this.access.store.update(recentStoreKey, next).catch(() => undefined),
      );
  }

  private closeSession(tab: string): void {
    const existing = this.sessions.get(tab);
    if (existing === undefined) {
      return;
    }
    existing.mediaAbort?.abort();
    existing.workAbort?.abort();
    this.sessions.delete(tab);
  }
}
