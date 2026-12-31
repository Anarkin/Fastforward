import * as path from 'node:path';
import { fs } from '../../../lib/main/files';
import { isAllowedPath } from '../../../lib/main/paths';
import { isMissing } from '../../../lib/main/missing';
import { isUnknownArray } from '../../../lib/shared/objects';
import { strings } from '../../../lib/shared/strings';
import type { Page } from '../../../shell/main/toolContract';
import { parentFolder, isDrop, type CommanderToHost } from '../shared/protocol';
import { otherSide, sides as bothSides, type Side } from '../shared/sides';
import { folderKey } from '../shared/paths';
import type { ConnectTransfer, TransferAsk, Transfers } from './transfers';
import { type ActiveSearch, type Pane, type Sides } from './sides';
import { listedIn, withoutDescendants } from './listedEntries';
import { parentOf } from './folderPaths';
import type { ArchiveAccess } from './archives';
import type {
  ArchiveTransferCommands,
  TransferCommandsHost,
} from './archiveTransferCommands';
import { refusedTargetOnDisk } from './transferTargets';
import { nameProblem } from '../shared/names';

export interface TransferCommandsAccess {
  readonly archives?: ArchiveAccess;
  readonly platform: NodeJS.Platform;
  readonly remove?: (file: string) => Promise<void>;
  readonly connectTransfer: ConnectTransfer;
  readonly clipboardFiles?: {
    readonly read: () => Promise<readonly string[]>;
  };
}

function validDroppedPath(
  file: unknown,
  platform: NodeJS.Platform,
): file is string {
  if (!isAllowedPath(file, () => true, process.platform)) {
    return false;
  }
  const segments = file.split(process.platform === 'win32' ? /[/\\]+/ : /\/+/);
  if (segments.some((segment) => segment === '.' || segment === '..')) {
    return false;
  }
  const name = path.parse(file).base;
  return name !== '' && nameProblem(name, platform) === undefined;
}

function relativeUnder(
  root: string,
  target: string,
  platform: NodeJS.Platform,
): string | undefined {
  const rootKey = folderKey(root, platform);
  const targetKey = folderKey(target, platform);
  const prefix = rootKey.endsWith(path.sep) ? rootKey : `${rootKey}${path.sep}`;
  if (!targetKey.startsWith(prefix) || targetKey.length <= prefix.length) {
    return undefined;
  }
  return path.relative(root, target);
}

export class TransferCommands {
  constructor(
    private readonly access: TransferCommandsAccess,
    private readonly sides: Sides,
    private readonly archiveTransferCommands: ArchiveTransferCommands,
    private readonly transfers: Transfers,
    private readonly host: TransferCommandsHost,
  ) {}

  dropped(page: Page, files: unknown, message: unknown): Promise<void> {
    const shown = isDrop(message)
      ? this.sides.diskPane(page, message.tab, message.side, message.folder)
      : undefined;
    if (
      shown === undefined ||
      !isDrop(message) ||
      !Array.isArray(files) ||
      files.length === 0 ||
      !files.every((file: unknown) =>
        validDroppedPath(file, this.access.platform),
      )
    ) {
      return Promise.resolve();
    }
    const { folder } = shown.pane;
    const { into, move } = message;
    const target =
      into === undefined
        ? folder
        : into === parentFolder
          ? parentOf(folder)
          : listedIn(shown.pane, into)?.folder === true
            ? path.join(folder, into)
            : undefined;
    if (target === undefined) {
      return Promise.resolve();
    }
    if (shown.pane.elevated === true) {
      this.host.refuse(page, strings.commander.transferAsAdministrator);
      return Promise.resolve();
    }
    const sources: readonly string[] = files;
    return this.startTransfer(page, {
      plan: { sources, target, move },
      folder: path.dirname(sources[0]),
      names: sources.map((source) => path.basename(source)),
    });
  }

  async transfer(
    page: Page,
    {
      tab,
      side,
      folder,
      names,
      target,
      move,
      existing,
    }: Extract<CommanderToHost, { type: 'transfer' }>,
  ): Promise<void> {
    const shown = this.sides.namingPane(page, tab, side, folder);
    const other =
      shown && this.sides.panes.get(shown.tab)?.[otherSide(shown.side)];
    if (
      shown === undefined ||
      other === undefined ||
      other.folder !== target ||
      !isUnknownArray(names) ||
      names.length === 0 ||
      !names.every(
        (name): name is string =>
          typeof name === 'string' && listedIn(shown.pane, name) !== undefined,
      ) ||
      typeof move !== 'boolean'
    ) {
      return;
    }
    if (shown.pane.elevated === true || other.elevated === true) {
      this.host.refuse(page, strings.commander.transferAsAdministrator);
      return;
    }
    const selected = withoutDescendants(
      shown.pane,
      names,
      this.access.platform,
    );
    if (other.archive !== undefined) {
      if (shown.pane.archive === undefined) {
        await this.archiveTransferCommands.transferIn(
          page,
          shown,
          other,
          selected,
          move,
          existing,
        );
      } else {
        void this.host
          .shell()
          .track(
            this.archiveTransferCommands.transferBetween(
              page,
              shown,
              other,
              selected,
              move,
              existing,
            ),
          );
      }
      return;
    }
    if (shown.pane.archive !== undefined) {
      void this.host
        .shell()
        .track(
          this.archiveTransferCommands.transferOut(
            page,
            shown.pane,
            target,
            selected,
            move,
          ),
        );
      return;
    }
    await this.startTransfer(page, {
      plan: {
        sources: selected.map((name) => path.join(shown.pane.folder, name)),
        target,
        move,
      },
      folder: shown.pane.folder,
      names: selected,
    });
  }

  private async startTransfer(page: Page, ask: TransferAsk): Promise<void> {
    const { sources, target, move } = ask.plan;
    const refused = await refusedTargetOnDisk(
      sources,
      target,
      this.access.platform,
      !move,
    );
    if (refused !== undefined) {
      this.host.refuse(page, refused);
      return;
    }
    this.transfers.start(ask);
  }

  async copyAs(
    page: Page,
    {
      tab,
      side,
      folder,
      name,
      target,
      to,
    }: Extract<CommanderToHost, { type: 'copyAs' }>,
  ): Promise<void> {
    const shown = this.sides.namingPane(page, tab, side, folder);
    const other =
      shown && this.sides.panes.get(shown.tab)?.[otherSide(shown.side)];
    if (
      shown === undefined ||
      other === undefined ||
      other.folder !== target ||
      typeof name !== 'string' ||
      listedIn(shown.pane, name) === undefined ||
      typeof to !== 'string' ||
      to !== path.basename(to) ||
      nameProblem(to, this.access.platform) !== undefined
    ) {
      return;
    }
    if (shown.pane.elevated === true || other.elevated === true) {
      this.host.refuse(page, strings.commander.transferAsAdministrator);
      return;
    }
    if (shown.pane.archive !== undefined || other.archive !== undefined) {
      this.host.refuse(page, strings.commander.copyAsInArchive);
      return;
    }
    await this.startTransfer(page, {
      plan: {
        sources: [path.join(shown.pane.folder, name)],
        target,
        move: false,
        as: to,
      },
      folder: shown.pane.folder,
      names: [name],
    });
  }

  async paste(
    page: Page,
    { tab, side, folder }: Extract<CommanderToHost, { type: 'paste' }>,
  ): Promise<void> {
    const shown = this.sides.diskPane(page, tab, side, folder);
    const { clipboardFiles } = this.access;
    if (shown === undefined || clipboardFiles === undefined) {
      return;
    }
    if (shown.pane.elevated === true) {
      this.host.refuse(page, strings.commander.transferAsAdministrator);
      return;
    }
    const sources = (await clipboardFiles.read()).filter((source) => {
      if (
        !isAllowedPath(
          source,
          (server) => this.sides.allowsShare(server),
          process.platform,
        )
      ) {
        return false;
      }
      const name = path.parse(source).base;
      return (
        name !== '' && nameProblem(name, this.access.platform) === undefined
      );
    });
    const [first] = sources;
    if (first === undefined) {
      this.host.shell().notice(page, {
        level: 'info',
        message: strings.commander.nothingToPaste,
      });
      return;
    }
    await this.startTransfer(page, {
      plan: { sources, target: shown.pane.folder, move: false },
      folder: path.dirname(first),
      names: sources.map((source) => path.basename(source)),
    });
  }

  transferred(ask: TransferAsk): void {
    for (const [page, showing] of this.sides.shown) {
      this.transferredIn(page, showing.tab, ask);
    }
    const candidates = [
      ...(ask.archive === undefined ? [] : [ask.archive.file]),
      ...(this.access.archives?.within(ask.folder) === undefined
        ? []
        : [ask.folder]),
    ];
    if (candidates.length > 0) {
      this.host.releaseArchives(candidates);
    }
  }

  private transferredIn(
    page: Page,
    tab: string,
    { plan, folder, names, archive }: TransferAsk,
  ): void {
    const panes = this.sides.panes.get(tab);
    if (panes === undefined) {
      return;
    }
    const key = (each: string) => folderKey(each, this.access.platform);
    for (const side of archive === undefined ? [] : bothSides) {
      const pane = panes[side];
      const inside = this.access.archives?.within(pane.folder);
      if (
        archive === undefined ||
        inside === undefined ||
        key(inside.archive.file) !== key(archive.file)
      ) {
        continue;
      }
      if (pane.flat === undefined && pane.search === undefined) {
        void this.host
          .shell()
          .track(
            this.host.list(
              page,
              tab,
              side,
              pane.folder,
              'show',
              undefined,
              key(pane.folder) === key(folder) ? archive.select : undefined,
            ),
          );
      } else if (pane.flat !== undefined) {
        pane.flat.tree.changedAll();
      } else if (pane.search !== undefined) {
        this.host.refreshSearch?.(page, tab, side, pane);
      }
    }
    for (const side of bothSides) {
      const pane = panes[side];
      const { flat, search } = pane;
      const targetHere = key(pane.folder) === key(plan.target);
      const targetUnder = relativeUnder(
        pane.folder,
        plan.target,
        this.access.platform,
      );
      const movedRelative = plan.move
        ? plan.sources.flatMap((source) => {
            const rel = relativeUnder(
              pane.folder,
              source,
              this.access.platform,
            );
            return rel === undefined ? [] : [rel];
          })
        : [];
      const movedHere =
        plan.move &&
        (key(pane.folder) === key(folder) ||
          plan.sources.some(
            (source) => key(path.dirname(source)) === key(pane.folder),
          ));
      if (flat === undefined && search === undefined) {
        if (!movedHere && !targetHere) {
          continue;
        }
        const copied =
          plan.as !== undefined && targetHere ? plan.as : undefined;
        void this.host
          .shell()
          .track(
            this.host.list(
              page,
              tab,
              side,
              pane.folder,
              'show',
              undefined,
              copied,
            ),
          );
        continue;
      }
      if (search !== undefined) {
        if (pane.archive !== undefined) {
          if (
            (movedHere || targetHere) &&
            (archive === undefined || key(pane.archive) !== key(archive.file))
          ) {
            this.host.refreshSearch?.(page, tab, side, pane);
          }
        } else if (plan.move) {
          const toCheck =
            movedRelative.length > 0
              ? movedRelative
              : key(pane.folder) === key(folder)
                ? names
                : [];
          if (toCheck.length > 0) {
            void this.host
              .shell()
              .track(
                this.removeGoneSearched(
                  tab,
                  side,
                  pane,
                  search,
                  pane.folder,
                  toCheck,
                ),
              );
          }
        }
        continue;
      }
      if (flat !== undefined) {
        if (plan.move) {
          const changed =
            movedRelative.length > 0
              ? movedRelative
              : key(pane.folder) === key(folder)
                ? names
                : [];
          for (const name of changed) {
            flat.tree.changed(name);
          }
        }
        if (targetHere) {
          for (const source of plan.sources) {
            flat.tree.changed(plan.as ?? path.basename(source));
          }
        } else if (targetUnder !== undefined) {
          for (const source of plan.sources) {
            flat.tree.changed(
              path.join(targetUnder, plan.as ?? path.basename(source)),
            );
          }
        }
      }
    }
  }

  private async removeGoneSearched(
    tab: string,
    side: Side,
    pane: Pane,
    search: ActiveSearch,
    folder: string,
    names: readonly string[],
  ): Promise<void> {
    const gone: string[] = [];
    await Promise.all(
      names.map(async (name) => {
        try {
          await fs.promises.lstat(path.join(folder, name));
        } catch (error) {
          if (isMissing(error)) {
            gone.push(name);
          }
        }
      }),
    );
    if (pane.search === search && gone.length > 0) {
      this.host.removeSearched?.(tab, side, pane, gone);
    }
  }
}
