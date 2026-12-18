import { fs } from '../../../lib/main/files';
import { heldRetries, isHeld } from '../../../lib/main/fileSaving';
import * as path from 'node:path';
import { strings } from '../../../lib/shared/strings';
import { sentencesOf, type Sentence } from '../../../lib/shared/sentences';
import { folderKey } from '../shared/paths';
import { removed } from './workFolders';
import type { ArchiveReader, PackOptions, Packing } from './archiveReader';
import { sampledVersion } from '../../../lib/main/fileVersions';
import { ArchiveTree } from './archiveTree';
import { fileIdOf } from './fileIds';
import { linkFolderTest, type LinkFolder } from './linkFolders';

export interface OpenedArchive {
  readonly file: string;
  readonly version: string;
  readonly source: string;
  readonly tree: ArchiveTree;
  readonly zipAes256?: true;
  readonly outer?: { readonly file: string; readonly version: string };
  readonly work?: readonly string[];
}

export interface AddOptions extends PackOptions {
  readonly free?: readonly string[];
}

const firstVolume = /\.0{2,}1$/;

export interface ArchiveChangesAccess {
  readonly reader: ArchiveReader | undefined;
  readonly platform: NodeJS.Platform;
  readonly workFolder: () => Promise<string>;
}

export interface ArchiveChangesHost {
  readonly passwordOf: (file: string) => { readonly password?: string };
}

async function linkedTree(
  from: string,
  to: string,
  platform: NodeJS.Platform,
  isLinkFolder: LinkFolder,
  seen: Set<string>,
  skipped: { count: number },
  listedAsLink?: boolean,
): Promise<boolean> {
  const stats = await fs.promises.lstat(from, { bigint: true });
  if (stats.isSymbolicLink()) {
    skipped.count += 1;
    return false;
  }
  if (stats.isDirectory()) {
    if (await isLinkFolder(from, listedAsLink)) {
      skipped.count += 1;
      return false;
    }
    const id =
      fileIdOf(stats) ??
      `path:${folderKey(await fs.promises.realpath(from).catch(() => path.resolve(from)), platform)}`;
    if (seen.has(id)) {
      skipped.count += 1;
      return false;
    }
    seen.add(id);
    try {
      await fs.promises.mkdir(to);
      for (const entry of await fs.promises.readdir(from, {
        withFileTypes: true,
      })) {
        await linkedTree(
          path.join(from, entry.name),
          path.join(to, entry.name),
          platform,
          isLinkFolder,
          seen,
          skipped,
          entry.isSymbolicLink(),
        );
      }
      await fs.promises.utimes(to, stats.atime, stats.mtime);
    } finally {
      seen.delete(id);
    }
    return true;
  }
  if (!stats.isFile()) {
    skipped.count += 1;
    return false;
  }
  const readOnlyOnWindows =
    process.platform === 'win32' && (Number(stats.mode) & 0o200) === 0;
  if (!readOnlyOnWindows) {
    try {
      await fs.promises.link(from, to);
      return true;
    } catch {
      await fs.promises.copyFile(from, to, fs.constants.COPYFILE_EXCL);
      await fs.promises.utimes(to, stats.atime, stats.mtime);
      return true;
    }
  }
  await fs.promises.copyFile(from, to, fs.constants.COPYFILE_EXCL);
  await fs.promises.chmod(to, Number(stats.mode) | 0o200);
  await fs.promises.utimes(to, stats.atime, stats.mtime);
  await fs.promises.chmod(to, Number(stats.mode) & 0o777);
  return true;
}

async function temporariesOf(
  file: string,
  platform: NodeJS.Platform,
): Promise<string[]> {
  const folder = path.dirname(file);
  const prefix = folderKey(`${path.basename(file)}.tmp`, platform);
  const names = await fs.promises.readdir(folder).catch(() => []);
  return names
    .filter((each) => folderKey(each, platform).startsWith(prefix))
    .map((each) => path.join(folder, each));
}

async function withoutHold(run: () => Promise<void>): Promise<void> {
  for (const delay of heldRetries) {
    try {
      await run();
      return;
    } catch (error) {
      if (!isHeld(error)) {
        throw error;
      }
    }
    await new Promise((resolve) => setTimeout(resolve, delay));
  }
  await run();
}

async function newestFileOf(
  files: readonly string[],
): Promise<string | undefined> {
  let newest: { readonly file: string; readonly at: number } | undefined;
  for (const file of files) {
    const stats = await fs.promises.lstat(file).catch(() => undefined);
    if (stats?.isFile() === true && (newest?.at ?? -1) < stats.mtimeMs) {
      newest = { file, at: stats.mtimeMs };
    }
  }
  return newest?.file;
}

async function restored(
  file: string,
  before: ReadonlySet<string>,
  platform: NodeJS.Platform,
): Promise<void> {
  const made = (await temporariesOf(file, platform)).filter(
    (left) => !before.has(folderKey(left, platform)),
  );
  const gone = !(await fs.promises.lstat(file).then(
    () => true,
    () => false,
  ));
  const written = gone ? await newestFileOf(made) : undefined;
  let renameFailure: unknown;
  if (written !== undefined) {
    try {
      await withoutHold(() => fs.promises.rename(written, file));
    } catch (error) {
      renameFailure = error;
    }
  }
  for (const left of made) {
    if (left === written) {
      continue;
    }
    const isFile = await fs.promises.lstat(left).then(
      (stats) => stats.isFile(),
      () => false,
    );
    if (isFile) {
      await withoutHold(() => fs.promises.rm(left, { force: true })).catch(
        () => undefined,
      );
    }
  }
  if (renameFailure !== undefined) {
    throw renameFailure;
  }
}

const throughDot = (entry: string) =>
  entry.split(/[\\/]/).some((part) => part === '.' || part === '..');

const dotsRefused = (archive: OpenedArchive): Packing => ({
  kind: 'refused',
  reason: strings.commander.dotEntries(archive.file),
});

export function archiveEncrypted(archive: OpenedArchive): boolean {
  return archive.tree.totals(
    (archive.tree.entries([]) ?? []).map((entry) => ({
      inner: [],
      name: entry.name,
    })),
  ).encrypted;
}

export class ArchiveChanges {
  private readonly changing = new Map<string, Promise<unknown>>();
  private placing: Promise<void> = Promise.resolve();
  private readonly rightPasswords = new Map<
    string,
    {
      readonly rawKey: string;
      readonly version: string;
      readonly password: string;
    }
  >();

  constructor(
    private readonly access: ArchiveChangesAccess,
    private readonly host: ArchiveChangesHost,
  ) {}

  forgetPassword(file: string): void {
    const rawKey = folderKey(path.resolve(file), this.access.platform);
    for (const [key, entry] of this.rightPasswords) {
      if (key === rawKey || entry.rawKey === rawKey) {
        this.rightPasswords.delete(key);
      }
    }
  }

  private async keyOf(file: string): Promise<string> {
    const real = await fs.promises
      .realpath(file)
      .catch(() =>
        fs.promises
          .realpath(path.dirname(file))
          .then((folder) => path.join(folder, path.basename(file))),
      )
      .catch(() => path.resolve(file));
    return folderKey(real, this.access.platform);
  }

  queued<T>(file: string, run: () => Promise<T>): Promise<T> {
    const placed = this.placing.then(async () => {
      const key = await this.keyOf(file);
      const before = this.changing.get(key) ?? Promise.resolve();
      const mine = before.then(run);
      const ended = mine.catch(() => undefined);
      this.changing.set(key, ended);
      void ended.then(() => {
        if (this.changing.get(key) === ended) {
          this.changing.delete(key);
        }
      });
      return { mine };
    });
    this.placing = placed.then(
      () => undefined,
      () => undefined,
    );
    return placed.then(({ mine }) => mine);
  }

  remove(
    archive: OpenedArchive,
    paths: readonly string[],
    options: PackOptions = {},
  ): Promise<Packing> {
    if (paths.some(throughDot)) {
      return Promise.resolve(dotsRefused(archive));
    }
    return this.updating(archive, (reader, password) =>
      this.listedIn((listIn) =>
        reader.remove(archive.file, paths, { ...options, ...password, listIn }),
      ),
    );
  }

  private async listedIn<T>(run: (listIn: string) => Promise<T>): Promise<T> {
    const listIn = await this.access.workFolder();
    try {
      return await run(listIn);
    } finally {
      await removed(listIn);
    }
  }

  rename(
    archive: OpenedArchive,
    from: string,
    to: string,
    options: PackOptions = {},
  ): Promise<Packing> {
    if (throughDot(from)) {
      return Promise.resolve(dotsRefused(archive));
    }
    return this.updating(archive, (reader, password) =>
      this.listedIn((listIn) =>
        reader.rename(archive.file, from, to, {
          ...options,
          ...password,
          listIn,
        }),
      ),
    );
  }

  addFolder(
    archive: OpenedArchive,
    inner: readonly string[],
    name: string,
    options: PackOptions = {},
  ): Promise<Packing> {
    return this.updating(archive, async (reader, password) => {
      if (archiveEncrypted(archive) && password.password === undefined) {
        return {
          kind: 'refused',
          reason: strings.commander.noPasswordGiven,
          needsPassword: true,
        };
      }
      const wrong = await this.wrongPassword(
        reader,
        archive,
        password.password,
        options.signal,
      );
      if (wrong !== undefined) {
        return wrong;
      }
      const staged = await this.access.workFolder();
      const made = [...inner, name];
      try {
        await fs.promises.mkdir(path.join(staged, ...made), {
          recursive: true,
        });
        return await this.listedIn((listIn) =>
          reader.add(archive.file, staged, [made.join('/')], {
            ...options,
            ...password,
            ...(archive.zipAes256 === true &&
              password.password !== undefined && {
                zipCipher: 'aes256' as const,
              }),
            listIn,
          }),
        );
      } finally {
        await removed(staged);
      }
    });
  }

  private async wrongPassword(
    reader: ArchiveReader,
    archive: OpenedArchive,
    password: string | undefined,
    signal: AbortSignal | undefined,
  ): Promise<Packing | undefined> {
    if (!archiveEncrypted(archive) || password === undefined) {
      return undefined;
    }
    const currentVersion = await sampledVersion(
      archive.file,
      await fs.promises.stat(archive.file, { bigint: true }),
    );
    const key = await this.keyOf(archive.file);
    const cached = this.rightPasswords.get(key);
    if (cached?.version === currentVersion && cached.password === password) {
      return undefined;
    }
    const only =
      currentVersion === archive.version
        ? archive.tree.smallestEncrypted()
        : undefined;
    const tested =
      only === undefined
        ? await reader.test(archive.file, {
            password,
            ...(signal !== undefined && { signal }),
          })
        : await this.listedIn((listIn) =>
            reader.test(archive.file, {
              password,
              only: { path: only, listIn },
              ...(signal !== undefined && { signal }),
            }),
          );
    if (tested.kind === 'refused') {
      return tested;
    }
    this.rightPasswords.set(key, {
      rawKey: folderKey(path.resolve(archive.file), this.access.platform),
      version: currentVersion,
      password,
    });
    return undefined;
  }

  private async takenSince(
    reader: ArchiveReader,
    archive: OpenedArchive,
    inner: readonly string[],
    free: readonly string[],
    password: { readonly password?: string },
  ): Promise<string[]> {
    const stats = await fs.promises.stat(archive.file, { bigint: true });
    if ((await sampledVersion(archive.file, stats)) === archive.version) {
      return [];
    }
    const listing = await reader.list(
      archive.file,
      undefined,
      password.password,
    );
    if (listing.kind !== 'listed') {
      return [];
    }
    const { platform } = this.access;
    const there = new Set(
      (new ArchiveTree(listing.items, platform).entries(inner) ?? []).map(
        (entry) => folderKey(entry.name, platform),
      ),
    );
    return free.filter((name) =>
      there.has(folderKey(path.basename(name), platform)),
    );
  }

  addItems(
    archive: OpenedArchive,
    inner: readonly string[],
    folder: string,
    items: readonly string[],
    { free = [], ...options }: AddOptions = {},
  ): Promise<Packing> {
    return this.updating(archive, async (reader, password) => {
      if (archiveEncrypted(archive) && password.password === undefined) {
        return {
          kind: 'refused',
          reason: strings.commander.noPasswordGiven,
          needsPassword: true,
        };
      }
      const wrong = await this.wrongPassword(
        reader,
        archive,
        password.password,
        options.signal,
      );
      if (wrong !== undefined) {
        return wrong;
      }
      const taken =
        free.length === 0
          ? []
          : await this.takenSince(reader, archive, inner, free, password);
      if (taken.length > 0) {
        return {
          kind: 'refused',
          reason: strings.commander.takenMeanwhile(taken),
        };
      }
      const adding = (from: string, names: readonly string[]) =>
        this.listedIn((listIn) =>
          reader.add(archive.file, from, names, {
            ...options,
            ...password,
            ...(archive.zipAes256 === true &&
              password.password !== undefined && {
                zipCipher: 'aes256' as const,
              }),
            listIn,
          }),
        );
      const staged = await this.access.workFolder();
      try {
        const into = path.join(staged, ...inner);
        await fs.promises.mkdir(into, { recursive: true });
        const isLinkFolder = linkFolderTest(this.access.platform);
        const seen = new Set<string>();
        const skipped = { count: 0 };
        const stagedItems: string[] = [];
        for (const item of items) {
          if (
            await linkedTree(
              path.join(folder, item),
              path.join(into, path.basename(item)),
              this.access.platform,
              isLinkFolder,
              seen,
              skipped,
            )
          ) {
            stagedItems.push([...inner, path.basename(item)].join('/'));
          }
        }
        if (stagedItems.length === 0 && skipped.count > 0) {
          return {
            kind: 'refused',
            reason: strings.commander.skippedInArchive(skipped.count),
          };
        }
        const added = await adding(staged, stagedItems);
        if (added.kind === 'refused' || skipped.count === 0) {
          return added;
        }
        const warning = strings.commander.skippedInArchive(skipped.count);
        return {
          kind: 'packed',
          warning:
            added.warning === undefined
              ? warning
              : sentencesOf([warning, added.warning]),
        };
      } finally {
        await removed(staged);
      }
    });
  }

  unchangeable(archive: OpenedArchive): Sentence | undefined {
    if (archive.outer !== undefined || archive.source !== archive.file) {
      return strings.commander.archiveUnchangeable(archive.file);
    }
    return firstVolume.test(archive.file)
      ? strings.commander.archiveInVolumes(archive.file)
      : undefined;
  }

  private updating(
    archive: OpenedArchive,
    run: (
      reader: ArchiveReader,
      password: { readonly password?: string },
    ) => Promise<Packing>,
  ): Promise<Packing> {
    return this.queued(archive.file, () => this.updated(archive, run));
  }

  private async updated(
    archive: OpenedArchive,
    run: (
      reader: ArchiveReader,
      password: { readonly password?: string },
    ) => Promise<Packing>,
  ): Promise<Packing> {
    const { reader } = this.access;
    if (reader === undefined) {
      return { kind: 'refused', reason: strings.commander.noSevenZip };
    }
    const refusal = this.unchangeable(archive);
    if (refusal !== undefined) {
      return { kind: 'refused', reason: refusal };
    }
    const there = await fs.promises.stat(archive.file).then(
      (stats) => stats.isFile(),
      () => false,
    );
    if (!there) {
      return {
        kind: 'refused',
        reason: strings.commander.archiveGone(archive.file),
      };
    }
    const { platform } = this.access;
    const before = new Set(
      (await temporariesOf(archive.file, platform)).map((each) =>
        folderKey(each, platform),
      ),
    );
    try {
      const changed = await run(reader, this.host.passwordOf(archive.file));
      if (changed.kind === 'refused') {
        await restored(archive.file, before, platform);
      }
      return changed;
    } catch (error) {
      await restored(archive.file, before, platform);
      throw error;
    }
  }
}
