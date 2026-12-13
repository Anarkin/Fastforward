import * as path from 'node:path';
import { strings } from '../../../lib/shared/strings';
import type { Page, ShellAccess } from '../../../shell/main/toolContract';
import type { CommanderToHost } from '../shared/protocol';
import { type Sides } from './sides';
import { binTrims } from './trashJob';
import { listedIn, withoutDescendants } from './listedEntries';
import type { ArchiveCopies } from './archiveCopies';
import type { CommanderAccess } from './access';

export type SystemCommandsAccess = Pick<
  CommanderAccess,
  'clipboardFiles' | 'startDrag' | 'shellMenu' | 'platform'
>;

export interface SystemCommandsHost {
  readonly shell: () => ShellAccess;
}

export class SystemCommands {
  constructor(
    private readonly access: SystemCommandsAccess,
    private readonly sides: Sides,
    private readonly copies: ArchiveCopies,
    private readonly host: SystemCommandsHost,
  ) {}

  private listedFiles(
    page: Page,
    tab: unknown,
    side: unknown,
    folder: unknown,
    names: unknown,
  ): string[] | undefined {
    const shown = this.sides.diskPane(page, tab, side, folder);
    if (
      shown === undefined ||
      !Array.isArray(names) ||
      names.length === 0 ||
      !names.every(
        (name: unknown): name is string =>
          typeof name === 'string' && listedIn(shown.pane, name) !== undefined,
      )
    ) {
      return undefined;
    }
    const selected = withoutDescendants(
      shown.pane,
      names,
      this.access.platform,
    );
    return selected.map((name) => path.join(shown.pane.folder, name));
  }

  async copyToClipboard(
    page: Page,
    {
      tab,
      side,
      folder,
      names,
    }: Extract<CommanderToHost, { type: 'copyToClipboard' }>,
  ): Promise<void> {
    const shown = this.sides.namingPane(page, tab, side, folder);
    if (
      shown?.pane.archive !== undefined &&
      Array.isArray(names) &&
      names.length > 0 &&
      names.every(
        (name: unknown): name is string =>
          typeof name === 'string' && listedIn(shown.pane, name) !== undefined,
      )
    ) {
      const copies = await this.copies.copiesIn(
        page,
        shown.pane,
        withoutDescendants(shown.pane, names, this.access.platform),
      );
      if (copies !== undefined) {
        await this.access.clipboardFiles?.write(copies);
      }
      return;
    }
    const files = this.listedFiles(page, tab, side, folder, names);
    if (files !== undefined) {
      await this.access.clipboardFiles?.write(files);
    }
  }

  async drag(
    page: Page,
    { tab, side, folder, names }: Extract<CommanderToHost, { type: 'drag' }>,
  ): Promise<void> {
    const files = this.listedFiles(page, tab, side, folder, names);
    if (files !== undefined) {
      await this.access.startDrag?.(files);
    }
  }

  async shellMenu(
    page: Page,
    {
      tab,
      side,
      folder,
      names,
      x,
      y,
    }: Extract<CommanderToHost, { type: 'shellMenu' }>,
  ): Promise<void> {
    const shown = this.sides.diskPane(page, tab, side, folder);
    if (
      shown === undefined ||
      !Array.isArray(names) ||
      !names.every(
        (name: unknown) => listedIn(shown.pane, name) !== undefined,
      ) ||
      !Number.isFinite(x) ||
      !Number.isFinite(y)
    ) {
      return;
    }
    if (new Set(names.map((name: string) => path.dirname(name))).size > 1) {
      this.host.shell().notice(page, {
        level: 'error',
        message: strings.commander.menuOfOneFolder,
      });
      return;
    }
    const files: string[] =
      names.length === 0
        ? [shown.pane.folder]
        : names.map((name: string) => path.join(shown.pane.folder, name));
    const trimmed = files.find((file) => binTrims(file, this.access.platform));
    if (trimmed !== undefined) {
      this.host.shell().notice(page, {
        level: 'error',
        message: strings.commander.menuTrims(trimmed),
      });
      return;
    }
    await this.access.shellMenu?.(files, { x, y });
  }
}
