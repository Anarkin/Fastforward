import { type CommanderToWebview } from '../shared/protocol';
import { remapperOf, remapRelative } from '../shared/renamePlan';
import type { Side } from '../shared/sides';
import {
  createChangeFilesSession,
  initialDatesForm,
  type ChangeFilesSession,
} from './changeFilesState';
import type { CommanderSource } from './state';
import { dialogSlots } from './parkedDialogs';
import { reduceView } from './view';

function withoutDialogsOf(
  state: CommanderSource,
  tab: string,
): Partial<CommanderSource> {
  const cleared: Record<string, undefined> = {};
  for (const slot of dialogSlots) {
    if (state[slot]?.tab === tab) {
      cleared[slot] = undefined;
    }
  }
  return cleared;
}

function withoutChangeFiles(
  changeFiles: ReadonlyMap<string, ChangeFilesSession>,
  tab: string,
): ReadonlyMap<string, ChangeFilesSession> {
  if (!changeFiles.has(tab)) {
    return changeFiles;
  }
  const next = new Map(changeFiles);
  next.delete(tab);
  return next;
}

export function readingKey(tab: string | undefined, side: Side): string {
  return `${tab ?? ''} ${side}`;
}

export function received(
  state: CommanderSource,
  message: CommanderToWebview,
): Partial<CommanderSource> {
  switch (message.type) {
    case 'drives':
      return { drives: message.drives };
    case 'transfer':
      return { transfer: message.view };
    case 'askPassword':
      return {
        askingPassword: {
          ask: message.ask,
          name: message.name,
          wrong: message.wrong,
        },
      };
    case 'cancelPassword':
      return state.askingPassword?.ask === message.ask
        ? { askingPassword: undefined }
        : {};
    case 'askUpdate':
      return {
        askingUpdate: {
          ask: message.ask,
          name: message.name,
          archive: message.archive,
        },
      };
    case 'cancelUpdate':
      return state.askingUpdate?.ask === message.ask
        ? { askingUpdate: undefined }
        : {};
    case 'askEmptyBin':
      return {
        askingEmptyBin: {
          ask: message.ask,
          summary: message.summary,
        },
      };
    case 'cancelEmptyBin':
      return state.askingEmptyBin?.ask === message.ask
        ? { askingEmptyBin: undefined }
        : {};
    case 'askExisting': {
      const { tab, side, folder, names, target, move, existing } = message;
      return {
        transferring: { tab, side, folder, names, target, move, existing },
      };
    }
    case 'reading': {
      const readingSides = new Map(state.readingSides);
      const key = readingKey(message.tab, message.side);
      const reads = (readingSides.get(key) ?? 0) + (message.reading ? 1 : -1);
      if (reads > 0) {
        readingSides.set(key, reads);
      } else {
        readingSides.delete(key);
      }
      return { readingSides };
    }
    case 'flatFiles': {
      const view = reduceView(state.view, {
        type: 'flatProgress',
        tab: message.tab,
        side: message.side,
        walk: message.walk,
        progress: message.progress,
      });
      return view === state.view ? state : { view };
    }
    case 'searchFiles': {
      const view = reduceView(state.view, {
        type: 'searchProgress',
        tab: message.tab,
        side: message.side,
        walk: message.walk,
        progress: message.progress,
      });
      return view === state.view ? state : { view };
    }
    case 'show':
    case 'hide': {
      const view = reduceView(state.view, message);
      return {
        ...(view !== state.view && { view }),
        ...(message.type === 'hide' || message.tab !== state.view.tab
          ? { askingEmptyBin: undefined }
          : {}),
      };
    }
    case 'closed': {
      const view = reduceView(state.view, message);
      return {
        ...withoutDialogsOf(state, message.tab),
        ...(state.view.tab === message.tab && { askingEmptyBin: undefined }),
        view,
        noAccess: withoutNoAccess(state.noAccess, message.tab),
        changeFiles: withoutChangeFiles(state.changeFiles, message.tab),
      };
    }
    case 'changeFilesOpened': {
      const existing = state.changeFiles.get(message.tab);
      const next = new Map(state.changeFiles);
      if (
        message.restore === true &&
        existing !== undefined &&
        existing.folder === message.folder &&
        existing.side === message.side
      ) {
        const byRelative = new Map(
          message.items.map((item) => [item.relative, item]),
        );
        const seen = new Set<string>();
        const merged = [];
        for (const old of existing.items) {
          const fresh = byRelative.get(old.relative);
          if (fresh !== undefined && !seen.has(fresh.relative)) {
            seen.add(fresh.relative);
            merged.push(fresh);
          }
        }
        for (const fresh of message.items) {
          if (!seen.has(fresh.relative)) {
            seen.add(fresh.relative);
            merged.push(fresh);
          }
        }
        const selectedRelative =
          existing.selectedRelative !== undefined &&
          merged.some((item) => item.relative === existing.selectedRelative)
            ? existing.selectedRelative
            : merged[0]?.relative;
        next.set(message.tab, {
          ...existing,
          items: merged,
          existingRelatives:
            message.existingRelatives ?? existing.existingRelatives,
          selectedRelative,
          recent: message.recent,
          recentImages: message.recentImages ?? existing.recentImages,
          canUndo: message.canUndo,
          mediaLoading: message.mediaLoading,
          progress: message.progress,
          dates: existing.datesTouched
            ? existing.dates
            : initialDatesForm(merged),
        });
        return { changeFiles: next };
      }
      next.set(
        message.tab,
        createChangeFilesSession({
          tab: message.tab,
          side: message.side,
          folder: message.folder,
          activeTab: message.initialTab,
          items: message.items,
          existingRelatives: message.existingRelatives,
          recent: message.recent,
          recentImages: message.recentImages,
          lastImageConfig: message.lastImageConfig,
          canUndo: message.canUndo,
          mediaLoading: message.mediaLoading,
          progress: message.progress,
        }),
      );
      return { changeFiles: next };
    }
    case 'changeFilesMedia': {
      const current = state.changeFiles.get(message.tab);
      if (current === undefined) {
        return {};
      }
      const nextItems = current.items.map((item) => {
        const media = message.media[item.relative];
        return media === undefined ? item : { ...item, media };
      });
      const next = new Map(state.changeFiles);
      next.set(message.tab, {
        ...current,
        mediaLoading: false,
        items: nextItems,
        dates: current.datesTouched
          ? current.dates
          : initialDatesForm(nextItems),
      });
      return { changeFiles: next };
    }
    case 'changeFilesUpdated': {
      const current = state.changeFiles.get(message.tab);
      if (current === undefined) {
        return {};
      }
      const platform = state.view.platform;
      const renamed = message.renamed ?? [];
      const byRelative = new Map(
        message.items.map((item) => [item.relative, item]),
      );
      const remap = remapperOf(renamed, platform);
      const seen = new Set<string>();
      const nextItems = [];
      for (const old of current.items) {
        const fresh = byRelative.get(remap(old.relative));
        if (fresh !== undefined && !seen.has(fresh.relative)) {
          seen.add(fresh.relative);
          nextItems.push(fresh);
        }
      }
      for (const fresh of message.items) {
        if (!seen.has(fresh.relative)) {
          seen.add(fresh.relative);
          nextItems.push(fresh);
        }
      }
      const selectedRelative =
        current.selectedRelative === undefined
          ? nextItems[0]?.relative
          : renamed.length > 0
            ? remapRelative(current.selectedRelative, renamed, platform)
            : current.selectedRelative;
      const next = new Map(state.changeFiles);
      next.set(message.tab, {
        ...current,
        items: nextItems,
        existingRelatives:
          message.existingRelatives ?? current.existingRelatives,
        selectedRelative: nextItems.some(
          (item) => item.relative === selectedRelative,
        )
          ? selectedRelative
          : nextItems[0]?.relative,
        recent: message.recent,
        recentImages: message.recentImages ?? current.recentImages,
        canUndo: message.canUndo,
        fresh: false,
      });
      return { changeFiles: next };
    }
    case 'changeImageRenderRequest':
      return {};
    case 'changeFilesProgress': {
      const current = state.changeFiles.get(message.tab);
      if (current === undefined) {
        return {};
      }
      const next = new Map(state.changeFiles);
      next.set(message.tab, {
        ...current,
        progress: message.progress,
      });
      return { changeFiles: next };
    }
    case 'changeFilesClosed':
      return {
        changeFiles: withoutChangeFiles(state.changeFiles, message.tab),
      };
    case 'noAccess':
      return {
        noAccess: new Map(state.noAccess).set(message.tab, {
          tab: message.tab,
          side: message.side,
          folder: message.folder,
          asAdministrator: message.asAdministrator,
        }),
      };
    default: {
      const view = reduceView(state.view, message);
      return view === state.view ? state : { view };
    }
  }
}

export const noAccessShown = ({ noAccess, view }: CommanderSource) =>
  view.tab === undefined ? undefined : noAccess.get(view.tab);

export function withoutNoAccess(
  noAccess: CommanderSource['noAccess'],
  tab: string | undefined,
): CommanderSource['noAccess'] {
  if (tab === undefined || !noAccess.has(tab)) {
    return noAccess;
  }
  const left = new Map(noAccess);
  left.delete(tab);
  return left;
}

export function released(
  state: CommanderSource,
  tab: string,
): Partial<CommanderSource> {
  return {
    ...withoutDialogsOf(state, tab),
    view: reduceView(state.view, { type: 'released', tab }),
    noAccess: withoutNoAccess(state.noAccess, tab),
    changeFiles: withoutChangeFiles(state.changeFiles, tab),
  };
}
