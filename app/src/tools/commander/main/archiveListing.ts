import * as path from 'node:path';
import { plainOf, type Sentence } from '../../../lib/shared/sentences';
import { strings } from '../../../lib/shared/strings';
import type { Page } from '../../../shell/main/toolContract';
import {
  parentFolder,
  type CommanderToHost,
  type Entry,
} from '../shared/protocol';
import { isSide, type Side } from '../shared/sides';
import type { OpenedArchive, Opening } from './archives';
import { type Sides, type Listing } from './sides';
import { listedIn } from './listedEntries';
import type { ArchivePasswords } from './archivePasswords';
import type { CommanderAccess } from './access';
import { isFile } from './fileStats';
import { tellReading } from './readingTold';

export type ArchiveListingAccess = Pick<CommanderAccess, 'archives'>;

export interface ArchiveListingHost {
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
}

export class ReadingStopped extends Error {
  constructor(readonly file: string) {
    super(file);
  }
}

export type Opener = (
  file: string,
  opening?: (signal: AbortSignal) => Promise<Opening> | undefined,
) => Promise<Opening | undefined>;

export interface OpenForOptions {
  readonly opening?:
    ((signal: AbortSignal) => Promise<Opening> | undefined) | undefined;
  readonly isStale?: (() => boolean) | undefined;
  readonly onOpened?: ((file: string) => void) | undefined;
}

export class ArchiveListing {
  constructor(
    private readonly access: ArchiveListingAccess,
    private readonly sides: Sides,
    private readonly passwords: ArchivePasswords,
    private readonly host: ArchiveListingHost,
  ) {}

  async archiveListed(
    file: string,
    folder: string,
    unopened?: unknown,
    opener?: Opener,
  ): Promise<{
    readonly entries: readonly Entry[];
    readonly elevated: boolean;
    readonly archive: string;
  }> {
    const { archives } = this.access;
    const opened = opener === undefined ? archives?.open(file) : opener(file);
    const opening: Opening | undefined = await (opened ??
      Promise.resolve({
        kind: 'refused',
        reason: strings.commander.noSevenZip,
      }));
    if (opening === undefined) {
      throw new ReadingStopped(file);
    }
    if (opening.kind === 'refused') {
      if (unopened !== undefined) {
        throw unopened;
      }
      throw Object.assign(
        new Error(plainOf(opening.reason)),
        (await isFile(file)) ? {} : { code: 'ENOENT' },
      );
    }
    const inner = path
      .relative(path.resolve(opening.archive.file), path.resolve(folder))
      .split(path.sep)
      .filter((part) => part !== '');
    const entries = opening.archive.tree.entries(inner);
    if (entries !== undefined) {
      return { entries, elevated: false, archive: opening.archive.file };
    }
    let nested: string | undefined;
    try {
      nested = await this.nestedIn(opening.archive, inner, opener);
    } catch (error) {
      if (opener === undefined) {
        this.host.releaseArchives([opening.archive.file]);
      }
      throw error;
    }
    if (nested === undefined) {
      if (opener === undefined) {
        this.host.releaseArchives([opening.archive.file]);
      }
      throw Object.assign(new Error(folder), { code: 'ENOENT' });
    }
    try {
      return await this.archiveListed(nested, folder, unopened, opener);
    } catch (error) {
      if (opener === undefined) {
        this.host.releaseArchives([opening.archive.file]);
      }
      throw error;
    }
  }

  private async nestedIn(
    archive: OpenedArchive,
    inner: readonly string[],
    opener?: Opener,
  ): Promise<string | undefined> {
    const { archives } = this.access;
    if (archives === undefined) {
      return undefined;
    }
    for (let length = inner.length; length > 0; length--) {
      const parts = inner.slice(0, length);
      const folderParts = parts.slice(0, -1);
      const last = parts.at(-1) ?? '';
      const entry = archive.tree
        .entries(folderParts)
        ?.find((each) => each.name === last);
      const item = archive.tree.item(folderParts, last);
      if (entry?.folder === false && item !== undefined) {
        const file = path.join(archive.file, ...parts);
        const opening =
          opener === undefined
            ? await archives.openInside(file, archive, item.path)
            : await opener(file, (signal) =>
                archives.openInside(file, archive, item.path, signal),
              );
        if (opening === undefined) {
          throw new ReadingStopped(file);
        }
        return opening.kind === 'opened' ? file : undefined;
      }
    }
    return undefined;
  }

  async isArchiveFolder(folder: string, opener?: Opener): Promise<boolean> {
    const inside = this.access.archives?.within(folder);
    return (
      inside !== undefined &&
      (await this.archiveListed(
        inside.archive.file,
        folder,
        undefined,
        opener,
      ).then(
        () => true,
        () => false,
      ))
    );
  }

  async openFor(
    page: Page,
    tab: string,
    side: Side,
    file: string,
    options: OpenForOptions = {},
  ): Promise<Opening | undefined> {
    const { archives } = this.access;
    const pane = this.sides.panes.get(tab)?.[side];
    if (pane === undefined || options.isStale?.() === true) {
      return undefined;
    }
    if (archives === undefined) {
      return {
        kind: 'refused',
        reason: strings.commander.noSevenZip,
        noArchive: true,
      };
    }
    pane.opening?.abort();
    const aborting = new AbortController();
    pane.opening = aborting;
    const { promise: read, resolve: landed } = Promise.withResolvers<void>();
    pane.reading = read;
    const opening =
      options.opening ??
      ((signal: AbortSignal) => this.access.archives?.open(file, signal));
    const attempt = () =>
      opening(aborting.signal) ?? archives.open(file, aborting.signal);
    let stopTelling = tellReading(page, tab, side, pane.readingStops);
    const stale = () =>
      aborting.signal.aborted ||
      this.sides.panes.get(tab)?.[side] !== pane ||
      options.isStale?.() === true;
    try {
      let opened = await attempt();
      while (opened.kind === 'refused' && opened.needsPassword === true) {
        stopTelling();
        if (stale()) {
          return undefined;
        }
        const passwordOf = opened.passwordOf ?? file;
        if (
          !(await this.passwords.passwordGiven(
            page,
            passwordOf,
            archives.hasPassword(passwordOf),
            aborting.signal,
          ))
        ) {
          return undefined;
        }
        if (stale()) {
          return undefined;
        }
        stopTelling = tellReading(page, tab, side, pane.readingStops);
        opened = await attempt();
      }
      if (opened.kind === 'opened') {
        options.onOpened?.(opened.archive.file);
      }
      if (stale()) {
        if (opened.kind === 'opened' && options.onOpened === undefined) {
          this.host.releaseArchives([opened.archive.file]);
        }
        return undefined;
      }
      return opened;
    } catch (error) {
      if (stale()) {
        return undefined;
      }
      throw error;
    } finally {
      if (pane.opening === aborting) {
        pane.opening = undefined;
      }
      if (pane.reading === read) {
        pane.reading = undefined;
      }
      landed();
      stopTelling();
    }
  }

  private openingInside(
    folder: string,
    name: string,
    signal?: AbortSignal,
  ): Promise<Opening> {
    const { archives } = this.access;
    const inside = archives?.within(folder);
    const parts = name.split(path.sep);
    const last = parts.at(-1) ?? name;
    const folderParts = [...(inside?.inner ?? []), ...parts.slice(0, -1)];
    const entry = inside?.archive.tree
      .entries(folderParts)
      ?.find((each) => each.name === last);
    const item = inside?.archive.tree.item(folderParts, last);
    if (
      archives === undefined ||
      inside === undefined ||
      item === undefined ||
      entry?.folder !== false
    ) {
      return Promise.resolve({
        kind: 'refused',
        reason: strings.commander.notAFile,
        noArchive: true,
      });
    }
    return archives.openInside(
      path.join(folder, name),
      inside.archive,
      item.path,
      signal,
    );
  }

  async enterArchive(
    page: Page,
    {
      tab,
      side,
      folder,
      name,
    }: Extract<CommanderToHost, { type: 'enterArchive' }>,
  ): Promise<void> {
    const shown = this.sides.namingPane(page, tab, side, folder);
    const entry = listedIn(shown?.pane, name);
    if (
      shown === undefined ||
      typeof name !== 'string' ||
      entry === undefined ||
      entry.folder
    ) {
      return;
    }
    const file = path.join(shown.pane.folder, name);
    const { pane } = shown;
    const from = pane.folder;
    const asked = ++pane.asked;
    if (pane.entries !== undefined) {
      pane.landed = asked;
    }
    const pendingToken = Symbol();
    pane.pending.set(pendingToken, file);
    const openedArchives = new Set<string>();
    let settled = false;
    try {
      const opening = await this.openFor(page, shown.tab, shown.side, file, {
        opening:
          pane.archive === undefined
            ? undefined
            : (signal) => this.openingInside(from, name, signal),
        isStale: () => pane.asked !== asked || pane.folder !== from,
        onOpened: (opened) => {
          openedArchives.add(opened);
        },
      });
      if (
        opening === undefined ||
        pane.asked !== asked ||
        this.sides.namingPane(page, shown.tab, shown.side, from) === undefined
      ) {
        return;
      }
      if (opening.kind === 'refused') {
        this.host.refuse(
          page,
          strings.commander.notArchive(file, opening.reason),
        );
        return;
      }
      const listed = this.host.list(page, shown.tab, shown.side, file, 'visit');
      pane.pending.delete(pendingToken);
      settled = true;
      await listed;
    } finally {
      if (!settled) {
        pane.pending.delete(pendingToken);
        if (openedArchives.size > 0) {
          this.host.releaseArchives([...openedArchives]);
        }
      }
    }
  }

  async openOnSide(
    page: Page,
    {
      tab,
      from,
      side,
      folder: named,
      name,
    }: Extract<CommanderToHost, { type: 'openOnSide' }>,
  ): Promise<void> {
    const source = this.sides.namingPane(page, tab, from, named);
    if (source === undefined || !isSide(side) || typeof name !== 'string') {
      return Promise.resolve();
    }
    const targetPane = this.sides.panes.get(source.tab)?.[side];
    if (targetPane === undefined) {
      return Promise.resolve();
    }
    const { folder, flat, search } = source.pane;
    const nested = flat !== undefined || search !== undefined;
    const entry = listedIn(source.pane, name);
    if (!nested && entry?.folder === false) {
      const file = path.join(folder, name);
      const { pane } = source;
      const targetAsked = ++targetPane.asked;
      if (targetPane.entries !== undefined) {
        targetPane.landed = targetAsked;
      }
      const pendingToken = Symbol();
      targetPane.pending.set(pendingToken, file);
      const openedArchives = new Set<string>();
      let settled = false;
      let fallbackToFolder = false;
      try {
        const opening = await this.openFor(page, source.tab, side, file, {
          opening:
            pane.archive === undefined
              ? undefined
              : (signal) => this.openingInside(folder, name, signal),
          isStale: () => targetPane.asked !== targetAsked,
          onOpened: (opened) => {
            openedArchives.add(opened);
          },
        });
        if (
          opening === undefined ||
          targetPane.asked !== targetAsked ||
          this.sides.shownPane(page, source.tab, side)?.pane !== targetPane
        ) {
          return undefined;
        }
        if (opening.kind === 'opened') {
          const listed = this.host.list(page, source.tab, side, file, 'visit');
          targetPane.pending.delete(pendingToken);
          settled = true;
          return await listed;
        }
        if (opening.kind === 'refused' && opening.noArchive !== true) {
          this.host.refuse(
            page,
            strings.commander.notArchive(file, opening.reason),
          );
          return undefined;
        }
        fallbackToFolder = true;
      } finally {
        if (!settled) {
          targetPane.pending.delete(pendingToken);
          if (openedArchives.size > 0) {
            this.host.releaseArchives([...openedArchives]);
          }
        }
      }
      if (!fallbackToFolder) {
        return undefined;
      }
    }
    if (nested && entry !== undefined) {
      return this.host.list(
        page,
        source.tab,
        side,
        path.dirname(path.join(folder, name)),
        'visit',
        undefined,
        entry.name,
      );
    }
    const target =
      name === parentFolder
        ? folder
        : entry === undefined
          ? undefined
          : entry.folder
            ? path.join(folder, name)
            : folder;
    return target === undefined
      ? Promise.resolve()
      : this.host.list(page, source.tab, side, target, 'visit');
  }
}
