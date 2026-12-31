import * as path from 'node:path';
import { fs } from '../../../lib/main/files';
import { sentencesOf, type Sentence } from '../../../lib/shared/sentences';
import { strings } from '../../../lib/shared/strings';
import {
  postTool,
  type Page,
  type ShellAccess,
} from '../../../shell/main/toolContract';
import { folderKey } from '../shared/paths';
import type { Side } from '../shared/sides';
import { archiveJob } from './archiveJobs';
import {
  arrivingBranch,
  arrivingFromDisk,
  otherKindIn,
  type OtherKind,
} from './archiveKinds';
import { copiedBetween } from './betweenArchives';
import { unpackingFirst } from './unpacking';
import { reasonOf } from '../../../lib/main/reasons';
import type { ConnectTransfer, Transfers } from './transfers';
import type { Listing, Pane, ShownPane } from './sides';
import { archiveItems } from './archiveItems';
import type { ArchivePasswords } from './archivePasswords';
import type { ArchiveCommands } from './archiveCommands';
import { archiveEncrypted } from './archiveChanges';
import type { ArchiveAccess, OpenedArchive } from './archives';
import type { ArchiveBranch } from './archiveTree';
import {
  itemHoldingArchive,
  nameShared,
  refusedTargetInArchives,
} from './transferTargets';
import type { Stock } from './originals';

export interface TransferCommandsHost {
  readonly shell: () => ShellAccess;
  readonly refuse: (page: Page, message: Sentence) => void;
  readonly list: (
    page: Page,
    tab: string,
    side: Side,
    folder: string,
    how: Listing,
    fallback?: string,
    selecting?: string,
  ) => Promise<void>;
  readonly releaseArchives: (candidates: readonly string[]) => void;
  readonly removeSearched?: (
    tab: string,
    side: Side,
    pane: Pane,
    names: readonly string[],
  ) => void;
  readonly refreshSearch?: (
    page: Page,
    tab: string,
    side: Side,
    pane: Pane,
  ) => void;
}

export interface ArchiveTransferCommandsAccess {
  readonly archives?: ArchiveAccess;
  readonly platform: NodeJS.Platform;
  readonly stock?: (item: string) => Promise<Stock>;
  readonly connectTransfer: ConnectTransfer;
}

function branchesNamed(
  archive: OpenedArchive,
  inner: readonly string[],
  names: readonly string[],
): ArchiveBranch[] {
  return names.flatMap((name) => {
    const parts = name.split(path.sep);
    return (
      archive.tree.branch(
        [...inner, ...parts.slice(0, -1)],
        parts.at(-1) ?? name,
      ) ?? []
    );
  });
}

function landingPartsOf(
  roots: readonly ArchiveBranch[],
  depth: number,
  withoutFolders: boolean,
  hasExtractedPaths: boolean,
): (readonly string[])[] {
  const results: (readonly string[])[] = [];
  const visit = (root: ArchiveBranch, branch: ArchiveBranch) => {
    let parts: readonly string[];
    if (withoutFolders) {
      const leaf = branch.parts.at(-1);
      parts = leaf === undefined ? [] : [leaf];
    } else if (hasExtractedPaths) {
      const rootName = root.parts.at(-1);
      parts =
        rootName === undefined
          ? []
          : [rootName, ...branch.parts.slice(root.parts.length)];
    } else {
      parts = branch.parts.slice(depth);
    }
    if (parts.length > 0) {
      results.push(parts);
    }
    for (const child of branch.children) {
      visit(root, child);
    }
  };
  for (const root of roots) {
    visit(root, root);
  }
  return results;
}

async function landsOnArchive(
  roots: readonly ArchiveBranch[],
  depth: number,
  withoutFolders: boolean,
  hasExtractedPaths: boolean,
  target: string,
  file: string,
  platform: NodeJS.Platform,
): Promise<boolean> {
  const realArchive = await fs.promises
    .realpath(file)
    .catch(() => path.resolve(file));
  const archiveTargets = new Set([
    folderKey(realArchive, platform),
    folderKey(path.resolve(file), platform),
  ]);
  const archiveBases = new Set([
    folderKey(path.basename(realArchive), platform),
    folderKey(path.basename(file), platform),
  ]);
  const realTarget = await fs.promises
    .realpath(target)
    .catch(() => path.resolve(target));
  for (const parts of landingPartsOf(
    roots,
    depth,
    withoutFolders,
    hasExtractedPaths,
  )) {
    const last = parts.at(-1);
    if (last === undefined || !archiveBases.has(folderKey(last, platform))) {
      continue;
    }
    const landing = path.join(realTarget, ...parts);
    if (archiveTargets.has(folderKey(landing, platform))) {
      return true;
    }
    if (parts.length > 1) {
      const parentReal = await fs.promises
        .realpath(path.join(realTarget, ...parts.slice(0, -1)))
        .catch(() => undefined);
      if (
        parentReal !== undefined &&
        archiveTargets.has(folderKey(path.join(parentReal, last), platform))
      ) {
        return true;
      }
    }
  }
  return false;
}

export class ArchiveTransferCommands {
  constructor(
    private readonly access: ArchiveTransferCommandsAccess,
    private readonly passwords: ArchivePasswords,
    private readonly archiveCommands: ArchiveCommands,
    private readonly transfers: Transfers,
    private readonly host: Pick<TransferCommandsHost, 'refuse'>,
  ) {}

  async transferIn(
    page: Page,
    shown: ShownPane,
    other: Pane,
    names: readonly string[],
    move: boolean,
    existing: unknown,
  ): Promise<void> {
    const { archives, platform, stock } = this.access;
    const sourceFolder = shown.pane.folder;
    const targetFolder = other.folder;
    const inside = archives?.within(targetFolder);
    if (
      archives === undefined ||
      inside === undefined ||
      (move && stock === undefined)
    ) {
      return;
    }
    const { archive, inner } = inside;
    const key = (each: string) => folderKey(each, platform);
    const there = new Set(
      (archive.tree.entries(inner) ?? []).map((entry) => key(entry.name)),
    );
    const clashing = names.filter((name) =>
      there.has(key(path.basename(name))),
    );
    if (clashing.length > 0 && existing !== 'replace' && existing !== 'skip') {
      this.askExisting(page, shown, other, names, move, clashing);
      return;
    }
    if (
      existing === 'replace' &&
      this.refusesKind(
        page,
        await otherKindIn(
          archive.tree,
          inner,
          await arrivingFromDisk(
            clashing.map((name) => path.join(sourceFolder, name)),
          ),
          platform,
        ),
      )
    ) {
      return;
    }
    const kept =
      existing === 'skip'
        ? names.filter((name) => !clashing.includes(name))
        : names;
    const alike = nameShared(kept, platform);
    if (alike !== undefined) {
      this.host.refuse(page, strings.commander.namesAlike(alike));
      return;
    }
    const into = await itemHoldingArchive(
      sourceFolder,
      kept,
      [archive.file],
      platform,
    );
    if (into !== undefined) {
      this.host.refuse(
        page,
        strings.commander.intoItself(path.join(sourceFolder, into)),
      );
      return;
    }
    if (kept.length === 0 || !this.archiveCommands.changeable(page, archive)) {
      return;
    }
    if (
      archiveEncrypted(archive) &&
      !archives.hasPassword(archive.file) &&
      !(await this.passwords.passwordGiven(page, archive.file, false))
    ) {
      return;
    }
    this.transfers.start(
      {
        plan: {
          sources: kept.map((name) => path.join(sourceFolder, name)),
          target: targetFolder,
          move,
        },
        folder: sourceFolder,
        names: kept,
        archive: {
          job: move ? 'moveIn' : 'copyIn',
          file: archive.file,
          at: targetFolder,
        },
      },
      archiveJob(path.basename(archive.file), async (options) => {
        const stocks =
          move && stock !== undefined
            ? await Promise.all(
                kept.map((name) => stock(path.join(sourceFolder, name))),
              )
            : [];
        const added = await archives.addItems(
          archive,
          inner,
          sourceFolder,
          kept,
          {
            ...options,
            free: kept.filter((name) => !clashing.includes(name)),
          },
        );
        if (added.kind === 'refused' && added.needsPassword === true) {
          archives.usePassword(archive.file, undefined);
        }
        if (!move || added.kind === 'refused') {
          return added;
        }
        if (added.warning !== undefined) {
          return {
            kind: 'packed',
            warning: sentencesOf([
              added.warning,
              strings.commander.originalsKept,
            ]),
          };
        }
        const failures: string[] = [];
        const changed: string[] = [];
        for (const [index, name] of kept.entries()) {
          try {
            const left = (await stocks[index]?.remove()) ?? [];
            if (left.length > 0) {
              changed.push(name);
            }
          } catch (error) {
            failures.push(`${name}: ${reasonOf(error)}`);
          }
        }
        const warnings = [
          ...(changed.length > 0
            ? [strings.commander.changedWhilePacked(changed)]
            : []),
          ...failures,
        ];
        return warnings.length === 0
          ? added
          : { kind: 'packed', warning: sentencesOf(warnings) };
      }),
    );
  }

  async transferBetween(
    page: Page,
    shown: ShownPane,
    other: Pane,
    names: readonly string[],
    move: boolean,
    existing: unknown,
  ): Promise<void> {
    const { archives, platform } = this.access;
    const into = archives?.within(other.folder);
    const from = archives?.within(shown.pane.folder);
    if (archives === undefined || into === undefined || from === undefined) {
      return;
    }
    const key = (each: string) => folderKey(each, platform);
    const { folder } = shown.pane;
    const sources = names.map((name) => path.join(folder, name));
    const target = other.folder;
    const refused = await refusedTargetInArchives(
      sources,
      from.archive.file,
      target,
      into.archive.file,
      platform,
    );
    if (refused !== undefined) {
      this.host.refuse(page, refused);
      return;
    }
    const there = new Set(
      (into.archive.tree.entries(into.inner) ?? []).map((entry) =>
        key(entry.name),
      ),
    );
    const clashing = names.filter((name) =>
      there.has(key(path.basename(name))),
    );
    if (clashing.length > 0 && existing !== 'replace' && existing !== 'skip') {
      this.askExisting(page, shown, other, names, move, clashing);
      return;
    }
    if (
      existing === 'replace' &&
      this.refusesKind(
        page,
        await otherKindIn(
          into.archive.tree,
          into.inner,
          branchesNamed(from.archive, from.inner, clashing).map(arrivingBranch),
          platform,
        ),
      )
    ) {
      return;
    }
    const kept =
      existing === 'skip'
        ? names.filter((name) => !clashing.includes(name))
        : names;
    const found = archiveItems(this.access.archives, shown.pane, kept);
    if (kept.length === 0 || found === undefined) {
      return;
    }
    const {
      archive,
      inner,
      names: chosen,
      paths,
      withoutFolders,
      extractedPaths,
      files,
      bytes,
      encrypted,
    } = found;
    const alike =
      withoutFolders || extractedPaths !== undefined
        ? nameShared(chosen, platform)
        : undefined;
    if (alike !== undefined) {
      this.host.refuse(page, strings.commander.namesAlike(alike));
      return;
    }
    if (
      !this.archiveCommands.changeable(page, into.archive) ||
      (move && !this.archiveCommands.changeable(page, archive))
    ) {
      return;
    }
    if (
      encrypted &&
      !archives.hasPassword(archive.file) &&
      !(await this.passwords.passwordGiven(page, archive.file, false))
    ) {
      return;
    }
    if (
      archiveEncrypted(into.archive) &&
      !archives.hasPassword(into.archive.file) &&
      !(await this.passwords.passwordGiven(page, into.archive.file, false))
    ) {
      return;
    }
    this.transfers.start(
      {
        plan: {
          sources: kept.map((name) => path.join(folder, name)),
          target,
          move,
        },
        folder,
        names: kept,
        archive: {
          job: move ? 'moveIn' : 'copyIn',
          file: into.archive.file,
          at: target,
        },
      },
      archiveJob(path.basename(into.archive.file), (options) =>
        copiedBetween(
          archives,
          {
            archive,
            paths,
            depth: inner.length,
            withoutFolders,
            ...(extractedPaths !== undefined && { extractedPaths }),
            files,
            bytes,
            roots: branchesNamed(archive, inner, chosen),
            platform,
          },
          into,
          move,
          {
            ...options,
            free: chosen
              .filter((name) => !clashing.includes(name))
              .map((name) => path.basename(name)),
          },
        ),
      ),
    );
  }

  async transferOut(
    page: Page,
    pane: Pane,
    target: string,
    names: readonly string[],
    move: boolean,
  ): Promise<void> {
    const sourceFolder = pane.folder;
    const found = archiveItems(this.access.archives, pane, names);
    if (
      found === undefined ||
      (move && !this.archiveCommands.changeable(page, found.archive))
    ) {
      return;
    }
    const {
      archives,
      archive,
      inner,
      names: chosen,
      paths,
      withoutFolders,
      extractedPaths,
      files,
      bytes,
      encrypted,
    } = found;
    const alike = nameShared(chosen, this.access.platform);
    if (alike !== undefined) {
      this.host.refuse(page, strings.commander.namesAlike(alike));
      return;
    }
    const roots = branchesNamed(archive, inner, chosen);
    if (
      await landsOnArchive(
        roots,
        inner.length,
        withoutFolders,
        extractedPaths !== undefined,
        target,
        archive.file,
        this.access.platform,
      )
    ) {
      this.host.refuse(page, strings.commander.overItsArchive(archive.file));
      return;
    }
    if (
      encrypted &&
      !archives.hasPassword(archive.file) &&
      !(await this.passwords.passwordGiven(page, archive.file, false))
    ) {
      return;
    }
    this.transfers.start(
      {
        plan: {
          sources: names.map((name) => path.join(sourceFolder, name)),
          target,
          move,
        },
        folder: sourceFolder,
        names,
      },
      unpackingFirst(
        {
          archives,
          archive,
          paths,
          depth: inner.length,
          withoutFolders,
          ...(extractedPaths !== undefined && { extractedPaths }),
          files,
          bytes,
          ...(move && {
            moving: {
              roots,
              platform: this.access.platform,
            },
          }),
        },
        this.access.connectTransfer,
      ),
    );
  }

  private refusesKind(page: Page, other: OtherKind | undefined): boolean {
    if (other === undefined) {
      return false;
    }
    this.host.refuse(
      page,
      strings.commander.otherKindInArchive(other.item, other.folderThere),
    );
    return true;
  }

  private askExisting(
    page: Page,
    shown: ShownPane,
    other: Pane,
    names: readonly string[],
    move: boolean,
    existing: readonly string[],
  ): void {
    postTool.commander(page, {
      type: 'askExisting',
      tab: shown.tab,
      side: shown.side,
      folder: shown.pane.folder,
      names,
      target: other.folder,
      move,
      existing,
    });
  }
}
