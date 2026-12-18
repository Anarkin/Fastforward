import * as path from 'node:path';
import { postTool, type Page } from '../../../shell/main/toolContract';
import { type CommanderToHost } from '../shared/protocol';
import { isSide } from '../shared/sides';
import { heldColumns, isColumnWidths } from '../shared/columnWidths';
import { isSort } from '../shared/sorts';
import {
  shownBookmarks,
  withBookmark,
  withoutBookmark,
  type BookmarkSystem,
} from './bookmarks';
import { heldBox } from '../shared/thumbnails';
import type { Sides } from './sides';
import type { CommanderAccess } from './access';
import type { RenamePreset } from '../shared/changeFiles';
import type { ImagePreset } from '../shared/imagePlan';

export type SettingsCommandsAccess = Pick<
  CommanderAccess,
  | 'settings'
  | 'saveColumns'
  | 'saveSorts'
  | 'saveShowHidden'
  | 'saveBookmarks'
  | 'saveRenamePresets'
  | 'saveImagePresets'
  | 'defaultColumns'
  | 'elevate'
  | 'platform'
  | 'gitMissing'
>;

export class SettingsCommands {
  constructor(
    private readonly access: SettingsCommandsAccess,
    private readonly sides: Sides,
    private readonly pages: () => readonly Page[] = () => [],
  ) {}

  async columns(
    page: Page,
    message: Extract<CommanderToHost, { type: 'columns' }>,
  ): Promise<void> {
    if (isColumnWidths(message.columns)) {
      const { extension, size, date } = message.columns;
      await this.access.saveColumns({ extension, size, date });
      this.postAll(page);
    }
  }

  async sort(
    page: Page,
    message: Extract<CommanderToHost, { type: 'sort' }>,
  ): Promise<void> {
    if (isSide(message.side) && isSort(message.sort)) {
      const { column, descending, groupByColor } = message.sort;
      await this.access.saveSorts({
        ...this.access.settings().sort,
        [message.side]: { column, descending, groupByColor },
      });
      this.postAll(page);
    }
  }

  async showHidden(
    page: Page,
    message: Extract<CommanderToHost, { type: 'showHidden' }>,
  ): Promise<void> {
    if (typeof message.shown === 'boolean') {
      await this.access.saveShowHidden(message.shown);
      this.postAll(page);
    }
  }

  addBookmark(
    page: Page,
    message: Extract<CommanderToHost, { type: 'addBookmark' }>,
  ): Promise<void> | undefined {
    const shown = this.sides.diskPane(
      page,
      message.tab,
      message.side,
      message.folder,
    );
    return shown === undefined
      ? undefined
      : this.saveBookmarks(page, (stored, system) =>
          withBookmark(stored, shown.pane.folder, system),
        );
  }

  removeBookmark(
    page: Page,
    message: Extract<CommanderToHost, { type: 'removeBookmark' }>,
  ): Promise<void> | undefined {
    const { folder } = message;
    return typeof folder === 'string'
      ? this.saveBookmarks(page, (stored, system) =>
          withoutBookmark(stored, folder, system),
        )
      : undefined;
  }

  async saveRenamePreset(page: Page, preset: RenamePreset): Promise<void> {
    if (this.access.saveRenamePresets === undefined) {
      return;
    }
    const name = preset.name.trim();
    if (name === '') {
      return;
    }
    const normalized: RenamePreset = { ...preset, name };
    const stored = this.access.settings().renamePresets;
    const key = name.toLowerCase();
    const index = stored.findIndex((each) => each.name.toLowerCase() === key);
    const next =
      index === -1
        ? [...stored, normalized]
        : stored.map((each, at) => (at === index ? normalized : each));
    await this.access.saveRenamePresets(next);
    this.postAll(page);
  }

  async removeRenamePreset(page: Page, name: string): Promise<void> {
    if (this.access.saveRenamePresets === undefined) {
      return;
    }
    const stored = this.access.settings().renamePresets;
    const key = name.trim().toLowerCase();
    const next = stored.filter((each) => each.name.toLowerCase() !== key);
    if (next.length !== stored.length) {
      await this.access.saveRenamePresets(next);
      this.postAll(page);
    }
  }

  async saveImagePreset(page: Page, preset: ImagePreset): Promise<void> {
    if (this.access.saveImagePresets === undefined) {
      return;
    }
    const name = preset.name.trim();
    if (name === '') {
      return;
    }
    const normalized: ImagePreset = { ...preset, name };
    const stored = this.access.settings().imagePresets;
    const key = name.toLowerCase();
    const index = stored.findIndex((each) => each.name.toLowerCase() === key);
    const next =
      index === -1
        ? [...stored, normalized]
        : stored.map((each, at) => (at === index ? normalized : each));
    await this.access.saveImagePresets(next);
    this.postAll(page);
  }

  async removeImagePreset(page: Page, name: string): Promise<void> {
    if (this.access.saveImagePresets === undefined) {
      return;
    }
    const stored = this.access.settings().imagePresets;
    const key = name.trim().toLowerCase();
    const next = stored.filter((each) => each.name.toLowerCase() !== key);
    if (next.length !== stored.length) {
      await this.access.saveImagePresets(next);
      this.postAll(page);
    }
  }

  postAll(fallback?: Page): void {
    const pages = this.pages();
    for (const each of pages) {
      this.post(each);
    }
    if (fallback !== undefined && !pages.includes(fallback)) {
      this.post(fallback);
    }
  }

  post(page: Page): void {
    const {
      showHidden,
      sort,
      columns,
      thumbnailSize,
      fileColors,
      bookmarks,
      renamePresets,
      imagePresets,
    } = this.access.settings();
    postTool.commander(page, {
      type: 'settings',
      showHidden,
      sort,
      columns: heldColumns(columns),
      defaultColumns: this.access.defaultColumns(),
      canElevate: this.access.elevate !== undefined,
      platform: this.access.platform,
      thumbnailSize: heldBox(thumbnailSize),
      fileColors,
      bookmarks: shownBookmarks(bookmarks, this.bookmarkSystem),
      renamePresets,
      imagePresets,
      ...(this.access.gitMissing?.() === true && { gitMissing: true }),
    });
  }

  private get bookmarkSystem(): BookmarkSystem {
    return { paths: path, platform: this.access.platform };
  }

  private async saveBookmarks(
    page: Page,
    change: (
      stored: readonly string[],
      system: BookmarkSystem,
    ) => readonly string[],
  ): Promise<void> {
    const stored = this.access.settings().bookmarks;
    const changed = change(stored, this.bookmarkSystem);
    if (changed !== stored) {
      await this.access.saveBookmarks(changed);
      this.postAll(page);
    }
  }
}
