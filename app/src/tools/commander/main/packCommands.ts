import { isAllowedPath } from '../../../lib/main/paths';
import * as path from 'node:path';
import { isUnknownArray } from '../../../lib/shared/objects';
import { strings } from '../../../lib/shared/strings';
import type { Page } from '../../../shell/main/toolContract';
import type { CommanderToHost } from '../shared/protocol';
import { itemHoldingArchive } from './transferTargets';
import { archiveJob, archiveTests } from './archiveJobs';
import { hasArchiveTarget } from './packing';
import {
  firstVolumeOf,
  isPackFormat,
  isPackLevel,
  isZipCipher,
  packPasswordProblem,
  smallestVolume,
} from '../shared/packing';
import type { PackPlan } from './archiveReader';
import type { Transfers } from './transfers';
import { nameProblem } from '../shared/names';
import { type Sides } from './sides';
import { listedIn, withoutDescendants } from './listedEntries';
import type { ArchivePasswords } from './archivePasswords';
import type { TransferCommandsHost } from './archiveTransferCommands';
import type { TransferCommandsAccess } from './transferCommands';

export class PackCommands {
  constructor(
    private readonly access: TransferCommandsAccess,
    private readonly sides: Sides,
    private readonly passwords: ArchivePasswords,
    private readonly transfers: Transfers,
    private readonly host: Pick<TransferCommandsHost, 'shell' | 'refuse'>,
  ) {}

  testArchives(
    page: Page,
    {
      tab,
      side,
      folder,
      names,
    }: Extract<CommanderToHost, { type: 'testArchives' }>,
  ): void {
    const shown = this.sides.diskPane(page, tab, side, folder);
    const { archives } = this.access;
    if (
      shown === undefined ||
      archives === undefined ||
      !isUnknownArray(names) ||
      !names.every(
        (name): name is string =>
          typeof name === 'string' && listedIn(shown.pane, name) !== undefined,
      )
    ) {
      return;
    }
    const files = names.filter(
      (name) => listedIn(shown.pane, name)?.folder === false,
    );
    if (files.length === 0) {
      return;
    }
    if (shown.pane.elevated === true) {
      this.host.refuse(page, strings.commander.testAsAdministrator);
      return;
    }
    const paths = files.map((name) => path.join(shown.pane.folder, name));
    this.transfers.start(
      {
        plan: { sources: paths, target: shown.pane.folder, move: false },
        folder: shown.pane.folder,
        names: files,
        archive: { job: 'test', file: paths[0] ?? '', at: shown.pane.folder },
      },
      archiveTests(paths, async (file, options) => {
        const aborted = () => options.signal?.aborted === true;
        for (;;) {
          const tested = await archives.test(file, options);
          if (aborted()) {
            throw options.signal?.reason;
          }
          if (tested.kind !== 'refused' || tested.needsPassword !== true) {
            return tested;
          }
          const target =
            this.host.shell().current(page) ?? this.host.shell().page();
          if (
            target === undefined ||
            !(await this.passwords.passwordGiven(
              target,
              file,
              archives.hasPassword(file),
              options.signal,
            ))
          ) {
            if (aborted()) {
              throw options.signal?.reason;
            }
            return {
              kind: 'refused',
              reason: strings.commander.noPasswordGiven,
            };
          }
        }
      }),
    );
  }

  async pack(
    page: Page,
    {
      tab,
      side,
      folder,
      names,
      archive,
      format,
      level,
      password,
      encryptNames,
      zipCipher,
      volumeBytes,
      test,
      replace,
    }: Extract<CommanderToHost, { type: 'pack' }>,
  ): Promise<void> {
    const shown = this.sides.diskPane(page, tab, side, folder);
    const { archives, platform } = this.access;
    if (
      shown === undefined ||
      archives === undefined ||
      !Array.isArray(names) ||
      names.length === 0 ||
      !names.every(
        (name: unknown) => listedIn(shown.pane, name) !== undefined,
      ) ||
      typeof archive !== 'string' ||
      !isAllowedPath(
        archive,
        (server) => this.sides.allowsShare(server),
        process.platform,
      ) ||
      nameProblem(path.basename(archive), platform) !== undefined ||
      !isPackFormat(format) ||
      !isPackLevel(level) ||
      (password !== undefined &&
        (typeof password !== 'string' ||
          packPasswordProblem(password, format) !== undefined)) ||
      (encryptNames !== undefined && typeof encryptNames !== 'boolean') ||
      (zipCipher !== undefined && !isZipCipher(zipCipher)) ||
      (volumeBytes !== undefined &&
        (!Number.isSafeInteger(volumeBytes) || volumeBytes < smallestVolume)) ||
      (test !== undefined && typeof test !== 'boolean') ||
      (replace !== undefined && typeof replace !== 'boolean')
    ) {
      return;
    }
    if (shown.pane.elevated === true) {
      this.host.shell().notice(page, {
        level: 'error',
        message: strings.commander.packAsAdministrator,
      });
      return;
    }
    const sourceFolder = shown.pane.folder;
    const selected = withoutDescendants(shown.pane, names, platform);
    const first = volumeBytes === undefined ? archive : firstVolumeOf(archive);
    const into = await itemHoldingArchive(
      sourceFolder,
      selected,
      volumeBytes === undefined ? [archive] : [archive, first],
      platform,
      volumeBytes === undefined ? undefined : archive,
    );
    if (into !== undefined) {
      this.host.shell().notice(page, {
        level: 'error',
        message: strings.commander.intoItself(path.join(sourceFolder, into)),
      });
      return;
    }
    if (
      replace !== true &&
      (await hasArchiveTarget(archive, volumeBytes, platform))
    ) {
      this.host.shell().notice(page, {
        level: 'error',
        message: strings.commander.archiveThereKept(archive),
      });
      return;
    }
    const current = this.sides.diskPane(page, tab, side, sourceFolder);
    if (
      current === undefined ||
      current.pane !== shown.pane ||
      current.pane.elevated === true
    ) {
      return;
    }
    const plan: PackPlan = {
      folder: sourceFolder,
      items: selected,
      archive,
      format,
      level,
      ...(password !== undefined && { password }),
      ...(encryptNames !== undefined && { encryptNames }),
      ...(zipCipher !== undefined && { zipCipher }),
      ...(volumeBytes !== undefined && { volumeBytes }),
      ...(test !== undefined && { test }),
      replace: replace === true,
    };
    this.transfers.start(
      {
        plan: {
          sources: [archive],
          target: path.dirname(archive),
          move: false,
        },
        folder: sourceFolder,
        names: selected,
        archive: { job: 'pack', file: archive },
      },
      archiveJob(path.basename(archive), (options) =>
        archives.pack(plan, options),
      ),
    );
  }
}
