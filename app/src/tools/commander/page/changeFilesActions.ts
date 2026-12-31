import {
  defaultRenameConfig,
  planAttributeChanges,
  planDateChanges,
} from '../shared/changeFiles';
import { defaultImageConfig, planImageChanges } from '../shared/imagePlan';
import { planRenames } from '../shared/renamePlan';
import {
  clampedInteger,
  dateActionOfForm,
  imageInputErrors,
  imageNumberBounds,
  imagesTextOf,
  renameNumberBounds,
  renameTextOf,
  reorderItems,
  sortChangeItemsBy,
  strictInteger,
  type ChangeFilesSession,
} from './changeFilesState';
import type { StoreParts } from './dialogActions';
import type { CommanderActions } from './state';

type ChangeFilesActions = Pick<
  CommanderActions,
  | 'openChangeFiles'
  | 'closeChangeFiles'
  | 'setChangeTab'
  | 'updateChangeRename'
  | 'updateChangeRenameText'
  | 'resetChangeRename'
  | 'applyChangeRename'
  | 'undoChangeRename'
  | 'askSaveRenamePreset'
  | 'keepPresetTyped'
  | 'saveRenamePreset'
  | 'cancelSaveRenamePreset'
  | 'removeRenamePreset'
  | 'askSaveImagePreset'
  | 'saveImagePreset'
  | 'removeImagePreset'
  | 'updateChangeDates'
  | 'applyChangeDates'
  | 'updateChangeAttributes'
  | 'applyChangeAttributes'
  | 'updateChangeImages'
  | 'updateChangeImagesText'
  | 'resetChangeImages'
  | 'applyChangeImages'
  | 'stopChangeFiles'
  | 'reorderChangeItem'
  | 'sortChangeItems'
  | 'selectChangeItem'
  | 'setChangeShare'
>;

export function changeFilesActions({
  set,
  get,
  post,
  onTab,
  onPane,
}: StoreParts): ChangeFilesActions {
  const updateChangeSession = (
    change: (session: ChangeFilesSession) => ChangeFilesSession,
  ) => {
    const { tab } = get().view;
    if (tab === undefined) {
      return;
    }
    set((state) => {
      const current = state.changeFiles.get(tab);
      if (current === undefined) {
        return state;
      }
      const next = new Map(state.changeFiles);
      next.set(tab, change(current));
      return { changeFiles: next };
    });
  };

  return {
    openChangeFiles: (side, names, initialTab = 'rename') => {
      if (names.length === 0) {
        return;
      }
      onPane(side, (tab, folder) =>
        post({
          type: 'openChangeFiles',
          tab,
          side,
          folder,
          names,
          initialTab,
        }),
      );
    },
    closeChangeFiles: () =>
      onTab((tab) => post({ type: 'closeChangeFiles', tab })),
    setChangeTab: (activeTab) =>
      updateChangeSession((session) => ({
        ...session,
        activeTab,
        fresh: false,
      })),
    updateChangeRename: (change) =>
      updateChangeSession((session) => {
        const rename = { ...session.rename, ...change };
        return {
          ...session,
          rename,
          renameText: {
            counterStart:
              change.counterStart === undefined
                ? session.renameText.counterStart
                : String(rename.counterStart),
            counterStep:
              change.counterStep === undefined
                ? session.renameText.counterStep
                : String(rename.counterStep),
            counterDigits:
              change.counterDigits === undefined
                ? session.renameText.counterDigits
                : String(rename.counterDigits),
          },
          fresh: false,
        };
      }),
    updateChangeRenameText: (change) =>
      updateChangeSession((session) => {
        const renameText = { ...session.renameText, ...change };
        return {
          ...session,
          renameText,
          rename: {
            ...session.rename,
            counterStart: clampedInteger(
              renameText.counterStart,
              session.rename.counterStart,
              ...renameNumberBounds.counterStart,
            ),
            counterStep: clampedInteger(
              renameText.counterStep,
              session.rename.counterStep,
              ...renameNumberBounds.counterStep,
            ),
            counterDigits: clampedInteger(
              renameText.counterDigits,
              session.rename.counterDigits,
              ...renameNumberBounds.counterDigits,
            ),
          },
          fresh: false,
        };
      }),
    resetChangeRename: () =>
      updateChangeSession((session) => ({
        ...session,
        rename: defaultRenameConfig,
        renameText: renameTextOf(defaultRenameConfig),
        fresh: false,
      })),
    applyChangeRename: () => {
      const { tab, platform } = get().view;
      const session =
        tab === undefined ? undefined : get().changeFiles.get(tab);
      if (session === undefined || session.progress !== undefined) {
        return;
      }
      const plan = planRenames(
        session.items,
        session.folder,
        session.rename,
        platform,
        !session.mediaLoading,
      );
      if (
        plan.errorCount > 0 ||
        plan.loadingCount > 0 ||
        plan.renameCount === 0
      ) {
        return;
      }
      const pairs = plan.items
        .filter((item) => item.status === 'rename')
        .map((item) => ({ from: item.relative, to: item.newRelative }));
      post({
        type: 'applyChangeRename',
        tab: session.tab,
        pairs,
        config: session.rename,
      });
    },
    undoChangeRename: () =>
      onTab((tab) => post({ type: 'undoChangeRename', tab })),
    askSaveRenamePreset: () =>
      updateChangeSession((session) => ({
        ...session,
        askingPreset: { kind: 'rename' },
      })),
    keepPresetTyped: (typed) =>
      updateChangeSession((session) =>
        session.askingPreset === undefined
          ? session
          : { ...session, askingPreset: { ...session.askingPreset, typed } },
      ),
    saveRenamePreset: (name) => {
      const { tab } = get().view;
      const session =
        tab === undefined ? undefined : get().changeFiles.get(tab);
      if (session === undefined) {
        return;
      }
      const trimmed = name.trim();
      if (trimmed === '') {
        return;
      }
      post({
        type: 'saveRenamePreset',
        preset: { name: trimmed, ...session.rename },
      });
      updateChangeSession((current) => ({
        ...current,
        askingPreset: undefined,
      }));
    },
    cancelSaveRenamePreset: () =>
      updateChangeSession((session) => ({
        ...session,
        askingPreset: undefined,
      })),
    removeRenamePreset: (name) => post({ type: 'removeRenamePreset', name }),
    askSaveImagePreset: () =>
      updateChangeSession((session) => ({
        ...session,
        askingPreset: { kind: 'images' },
      })),
    saveImagePreset: (name) => {
      const { tab } = get().view;
      const session =
        tab === undefined ? undefined : get().changeFiles.get(tab);
      if (session === undefined) {
        return;
      }
      const trimmed = name.trim();
      if (trimmed === '') {
        return;
      }
      post({
        type: 'saveImagePreset',
        preset: { name: trimmed, ...session.images },
      });
      updateChangeSession((current) => ({
        ...current,
        askingPreset: undefined,
      }));
    },
    removeImagePreset: (name) => post({ type: 'removeImagePreset', name }),
    updateChangeDates: (change) =>
      updateChangeSession((session) => ({
        ...session,
        datesTouched: true,
        dates: { ...session.dates, ...change },
      })),
    applyChangeDates: () => {
      const { tab } = get().view;
      const session =
        tab === undefined ? undefined : get().changeFiles.get(tab);
      if (session === undefined || session.progress !== undefined) {
        return;
      }
      const action = dateActionOfForm(session.dates);
      const plan = planDateChanges(
        session.items,
        session.dates.targets,
        action,
        session.dates.offsetMinutes,
        session.mediaLoading,
      );
      if (plan.some((item) => item.status === 'loadingMedia')) {
        return;
      }
      post({
        type: 'applyChangeDates',
        tab: session.tab,
        relatives: session.items.map((item) => item.relative),
        targets: session.dates.targets,
        action,
        offsetMinutes: session.dates.offsetMinutes,
      });
    },
    updateChangeAttributes: (change) =>
      updateChangeSession((session) => ({
        ...session,
        attributes: { ...session.attributes, ...change },
      })),
    applyChangeAttributes: () => {
      const { tab, platform } = get().view;
      const session =
        tab === undefined ? undefined : get().changeFiles.get(tab);
      if (session === undefined || session.progress !== undefined) {
        return;
      }
      const plan = planAttributeChanges(
        session.items,
        session.attributes,
        platform,
      );
      const relatives = plan
        .filter((item) => item.changed)
        .map((item) => item.relative);
      if (relatives.length === 0) {
        return;
      }
      post({
        type: 'applyChangeAttributes',
        tab: session.tab,
        relatives,
        changes: session.attributes,
      });
    },
    updateChangeImages: (change) =>
      updateChangeSession((session) => {
        const images = { ...session.images, ...change };
        return {
          ...session,
          images,
          imagesText: {
            width: Object.hasOwn(change, 'width')
              ? images.width === undefined
                ? ''
                : String(images.width)
              : session.imagesText.width,
            height: Object.hasOwn(change, 'height')
              ? images.height === undefined
                ? ''
                : String(images.height)
              : session.imagesText.height,
            percent:
              change.percent === undefined
                ? session.imagesText.percent
                : String(images.percent),
            quality:
              change.quality === undefined
                ? session.imagesText.quality
                : String(images.quality),
          },
        };
      }),
    updateChangeImagesText: (change) =>
      updateChangeSession((session) => {
        const imagesText = { ...session.imagesText, ...change };
        const parsedWidth =
          imagesText.width.trim() === ''
            ? undefined
            : strictInteger(imagesText.width, ...imageNumberBounds.width);
        const parsedHeight =
          imagesText.height.trim() === ''
            ? undefined
            : strictInteger(imagesText.height, ...imageNumberBounds.height);
        const parsedPercent = strictInteger(
          imagesText.percent,
          ...imageNumberBounds.percent,
        );
        const parsedQuality = strictInteger(
          imagesText.quality,
          ...imageNumberBounds.quality,
        );
        return {
          ...session,
          imagesText,
          images: {
            ...session.images,
            width:
              imagesText.width.trim() === ''
                ? undefined
                : (parsedWidth ?? session.images.width),
            height:
              imagesText.height.trim() === ''
                ? undefined
                : (parsedHeight ?? session.images.height),
            percent: parsedPercent ?? session.images.percent,
            quality: parsedQuality ?? session.images.quality,
          },
        };
      }),
    resetChangeImages: () =>
      updateChangeSession((session) => ({
        ...session,
        images: defaultImageConfig,
        imagesText: imagesTextOf(defaultImageConfig),
      })),
    applyChangeImages: () => {
      const { tab, platform } = get().view;
      const session =
        tab === undefined ? undefined : get().changeFiles.get(tab);
      if (
        session === undefined ||
        session.progress !== undefined ||
        session.mediaLoading ||
        imageInputErrors(session.imagesText, session.images).any
      ) {
        return;
      }
      const plan = planImageChanges(
        session.items,
        session.images,
        platform,
        false,
        new Set(session.existingRelatives),
      );
      if (
        plan.loadingCount > 0 ||
        plan.errorCount > 0 ||
        plan.processCount === 0
      ) {
        return;
      }
      post({
        type: 'applyChangeImages',
        tab: session.tab,
        relatives: session.items.map((item) => item.relative),
        config: session.images,
      });
    },
    stopChangeFiles: () =>
      onTab((tab) => post({ type: 'stopChangeFiles', tab })),
    reorderChangeItem: (from, to) =>
      updateChangeSession((session) =>
        session.progress !== undefined
          ? session
          : {
              ...session,
              items: reorderItems(session.items, from, to),
              sortBy: 'none',
            },
      ),
    sortChangeItems: (by) =>
      updateChangeSession((session) => {
        if (session.progress !== undefined) {
          return session;
        }
        const descending =
          session.sortBy === by ? !session.sortDescending : false;
        return {
          ...session,
          items: sortChangeItemsBy(
            session.items,
            by,
            descending,
            get().view.platform,
          ),
          sortBy: by,
          sortDescending: descending,
        };
      }),
    selectChangeItem: (relative) =>
      updateChangeSession((session) => ({
        ...session,
        selectedRelative: relative,
      })),
    setChangeShare: (share) =>
      updateChangeSession((session) => ({
        ...session,
        share,
      })),
  };
}
