import { sideSizes } from './sideSizes';
import { tabSizesOf } from './tabSizes';
import { comparePatch, showPatch, commitPatch } from './diff';
import { pathspecs, type PatchScope } from '../../../components/diff/main/args';
import { leftOutOf, readPatch, type ReadPatch } from './patchBudget';
import {
  newSideUnchanged,
  whitespaceOnlyChanges,
  withoutFilesInside,
} from './patchText';
import { readFile } from './files';
import { stashPatch } from './stashes';
import { workingTreeFiles, type WorkingTree } from './workingTree';
import { stagedPatch, workingTreePatch } from './workingTreePatch';
import {
  comparedOf,
  shownCommit,
  workingTreeSide,
} from '../../../lib/shared/comparisons';
import { isFullHash } from '../../../lib/shared/hashes';
import {
  workingTreeHash,
  type FileChange,
  type LeftOut,
} from '../shared/protocol';
import {
  includedChanges,
  leftOutChanges,
} from '../../../components/diff/shared/patchBudget';
import { sameSelectedPaths } from '../shared/selectedPaths';
import {
  areaOf,
  budgetedCommands,
  commitFilesOf,
  commitSubset,
  leftOutWhenSelected,
  listedBefore,
  openFileDiffs,
  pickedChanges,
  pruneSelectedPaths,
  sameFileContent,
  sameShownDiff,
  sameShownFiles,
  workingTreeDiffOf,
  workingTreeSubset,
} from './subsetPatch';
import type { ShellAccess } from '../../../shell/main/toolContract';
import type { GitStorage } from './storage';
import { changesOf, pickable, stillThere } from './tabState';
import {
  type EarlyPatch,
  type Context,
  type TabWork,
  notInHistory,
  noteUntrackedPaths,
} from './tabContext';
import type { TreePaths } from './treePaths';
import { decodeRepositoryPatch } from './decodedHunks';

export class Diffs {
  private readonly diffRequests = new WeakMap<TabWork, number>();

  constructor(
    private readonly storage: GitStorage,
    private readonly shell: () => ShellAccess,
    private readonly treePaths: TreePaths,
    private readonly decodedCopies: string,
  ) {}

  private decoded(
    context: Context,
    hash: string,
    patch: string,
    scope: Pick<PatchScope, 'entireFile' | 'ignoreWhitespace'>,
    signal?: AbortSignal,
  ): Promise<string> {
    return decodeRepositoryPatch(
      context.gitPath,
      context.root,
      this.decodedCopies,
      patch,
      scope,
      {
        onDisk:
          workingTreeSide(hash) !== undefined && context.tab.area !== 'staged',
        diskSide: workingTreeDiffOf(hash)?.reverse ? 'old' : 'new',
        ...(signal !== undefined && { signal }),
      },
    );
  }

  private async entireUnchanged(
    context: Context,
    hash: string,
    scope: PatchScope,
    signal: AbortSignal,
  ): Promise<string> {
    const raw = await this.patchOf(
      context,
      hash,
      { ...scope, entireFile: true },
      signal,
    );
    return newSideUnchanged(
      await this.decoded(
        context,
        hash,
        raw,
        { entireFile: true, ignoreWhitespace: false },
        signal,
      ),
    );
  }

  async sendCommit(
    context: Context,
    knownWorkingTree?: WorkingTree,
  ): Promise<void> {
    const { tab } = context;
    const { hash } = tab;
    if (!hash || tab.closed.signal.aborted) {
      return;
    }
    const refreshing = knownWorkingTree !== undefined;
    tab.loadingFiles.abort();
    if (!refreshing) {
      tab.filesOwed = true;
      tab.diffOwed = true;
      tab.loadingDiff.abort();
      tab.loadingSelection.abort();
      tab.loadingSelection = new AbortController();
    }
    tab.loadingFiles = new AbortController();
    const signal = AbortSignal.any([
      tab.loadingFiles.signal,
      tab.closed.signal,
    ]);
    const listed = refreshing ? undefined : listedBefore(tab, hash);
    if (listed !== undefined) {
      this.showFiles(context, hash, listed.files, listed.staged, listed.all);
    }
    const diffRequest = this.diffRequests.get(tab) ?? 0;
    let files: readonly FileChange[];
    let staged: readonly FileChange[] | undefined;
    let all: readonly FileChange[] | undefined;
    let workingTree: WorkingTree | undefined;
    let early: EarlyPatch | undefined;
    try {
      if (!stillThere(tab)(hash)) {
        notInHistory(context, hash);
        return;
      }
      if (workingTreeSide(hash)) {
        const scan =
          knownWorkingTree === undefined ? ++tab.untrackedScan : undefined;
        workingTree =
          (hash === workingTreeHash ? knownWorkingTree : undefined) ??
          (await workingTreeFiles(
            context.gitPath,
            context.root,
            workingTreeDiffOf(hash),
            signal,
            knownWorkingTree?.listedUntracked,
          ));
        if (scan !== undefined) {
          noteUntrackedPaths(tab, scan, workingTree.listedUntracked);
        }
        files = workingTree.files;
        staged = workingTree.staged;
        all = workingTree.all?.files;
      } else {
        early = this.earlyPatch(context, hash, signal);
        files = await this.commitFiles(context, hash, signal);
      }
    } catch (error) {
      early?.loading.abort();
      if (signal.aborted) {
        return;
      }
      throw error;
    }
    if (tab.hash !== hash || signal.aborted) {
      early?.loading.abort();
      return;
    }
    if (workingTree) {
      context.tab.workingTree = workingTree;
    }
    this.showFiles(
      context,
      hash,
      files,
      staged,
      all,
      refreshing || listed !== undefined,
    );
    await this.sendDiff(
      context,
      hash,
      refreshing || (this.diffRequests.get(tab) ?? 0) !== diffRequest,
      early,
    );
    await this.sendTabSizes(
      context,
      hash,
      files.map((file) => file.path),
    );
  }

  private showFiles(
    context: Context,
    hash: string,
    files: readonly FileChange[],
    staged: readonly FileChange[] | undefined,
    all: readonly FileChange[] | undefined,
    onlyChanged = false,
  ): void {
    const { tab } = context;
    tab.changedFiles = new Map(files.map((file) => [file.path, file]));
    tab.stagedFiles = new Map((staged ?? []).map((file) => [file.path, file]));
    tab.allFiles =
      all === undefined
        ? undefined
        : new Map(all.map((file) => [file.path, file]));
    const pruned =
      tab.hash === hash
        ? pruneSelectedPaths(changesOf(tab), tab.paths)
        : undefined;
    if (pruned !== undefined) {
      tab.path = pruned.path;
      tab.paths = pruned.paths;
      context.post({
        type: 'fileSelected',
        hash,
        path: pruned.path,
        ...(pruned.paths !== undefined && { paths: pruned.paths }),
        ...areaOf(tab.area),
      });
    }
    const unchanged =
      !tab.filesOwed &&
      sameShownFiles(tab.shown.files, hash, files, staged, all);
    if (!(onlyChanged && unchanged)) {
      tab.filesOwed = false;
      context.post({
        type: 'files',
        hash,
        files,
        ...(staged === undefined ? {} : { staged }),
        ...(all === undefined ? {} : { all }),
      });
    }
  }

  private async sendTabSizes(
    context: Context,
    hash: string,
    paths: readonly string[],
  ): Promise<void> {
    const { tab } = context;
    if (tab.closed.signal.aborted) {
      return;
    }
    const sizes = await tabSizesOf(context.root, paths).catch(() => ({}));
    if (
      !tab.closed.signal.aborted &&
      Object.keys(sizes).length > 0 &&
      tab.hash === hash
    ) {
      context.post({ type: 'tabSizes', hash, sizes });
    }
  }

  private earlyPatch(
    context: Context,
    hash: string,
    signal: AbortSignal,
  ): EarlyPatch | undefined {
    if (context.tab.path !== undefined || context.tab.paths !== undefined) {
      return undefined;
    }
    const loading = new AbortController();
    const { ignoreWhitespace } = this.storage.preferences;
    const patch = this.budgetedPatch(
      context,
      hash,
      AbortSignal.any([signal, loading.signal]),
      { ignoreWhitespace },
    ).catch(() => undefined);
    return { patch, loading, ignoreWhitespace };
  }

  private budgetedPatch(
    context: Context,
    hash: string,
    signal: AbortSignal,
    scope: PatchScope = {
      ignoreWhitespace: this.storage.preferences.ignoreWhitespace,
    },
  ): Promise<ReadPatch> {
    const compared = comparedOf(hash);
    const stash = context.tab.stashes.get(hash);
    if (
      compared === undefined &&
      stash === undefined &&
      pathspecs(scope).length === 0
    ) {
      return commitPatch(context.gitPath, context.root, hash, scope, signal);
    }
    return readPatch(
      context.gitPath,
      context.root,
      budgetedCommands(hash, stash, scope),
      signal,
    );
  }

  private async budgetedFilePatch(
    context: Context,
    hash: string,
    change: FileChange,
    scope: PatchScope,
    signal: AbortSignal,
  ): Promise<{ patch: string; leftOut: readonly LeftOut[] | undefined }> {
    const read = await this.budgetedPatch(context, hash, signal, scope);
    void this.shell().track(read.exited);
    const leftOut = leftOutOf(read, [change]);
    return {
      patch: withoutFilesInside(read.patch, scope),
      leftOut: leftOut.length === 0 ? undefined : leftOut,
    };
  }

  private async subsetPatch(
    context: Context,
    hash: string,
    files: readonly FileChange[],
    signal: AbortSignal,
  ): Promise<{ patch: string; leftOut: readonly LeftOut[] }> {
    const { ignoreWhitespace } = this.storage.preferences;
    if (workingTreeSide(hash)) {
      const { include, leftOut } = workingTreeSubset(files);
      const patch =
        include.length === 0
          ? ''
          : await this.patchOf(
              context,
              hash,
              { include, ignoreWhitespace },
              signal,
            );
      return { patch, leftOut };
    }
    const { included, include, overflow } = commitSubset(files);
    const read = await this.budgetedPatch(context, hash, signal, {
      include,
      ignoreWhitespace,
    });
    void this.shell().track(read.exited);
    return {
      patch: read.patch,
      leftOut: [...leftOutOf(read, included), ...overflow],
    };
  }

  private async wholePatch(
    context: Context,
    hash: string,
    files: readonly FileChange[],
    early: Promise<ReadPatch | undefined> | undefined,
    signal: AbortSignal,
  ): Promise<{ patch: string; leftOut: readonly LeftOut[] }> {
    if (workingTreeSide(hash)) {
      const patch = await this.patchOf(
        context,
        hash,
        {
          include: includedChanges(files),
          ignoreWhitespace: this.storage.preferences.ignoreWhitespace,
        },
        signal,
      );
      return { patch, leftOut: leftOutChanges(files) };
    }
    const read =
      (await early) ?? (await this.budgetedPatch(context, hash, signal));
    void this.shell().track(read.exited);
    return { patch: read.patch, leftOut: leftOutOf(read, files) };
  }

  async sendFileDiff(
    context: Context,
    hash: string,
    file: string,
    diff: number,
    shownPatch?: string,
    forShownDiff?: Context['tab']['shown']['diff'],
  ): Promise<void> {
    const { tab } = context;
    const { area, path: selectedPath, paths: selectedPaths } = tab;
    if (selectedPath !== undefined && selectedPath !== file) {
      return;
    }
    if (selectedPaths !== undefined && !selectedPaths.includes(file)) {
      return;
    }
    const change = changesOf(tab).get(file);
    if (change === undefined) {
      return;
    }
    const signal = AbortSignal.any([
      tab.loadingSelection.signal,
      tab.closed.signal,
    ]);
    const { ignoreWhitespace } = this.storage.preferences;
    const scope = {
      path: file,
      oldPath: change.oldPath,
      entireFile: this.showsEntire(context, file),
    };
    let patch: string;
    let whitespaceOnly: boolean;
    try {
      patch = await this.decoded(
        context,
        hash,
        await this.patchOf(
          context,
          hash,
          { ...scope, ignoreWhitespace },
          signal,
        ),
        { entireFile: scope.entireFile, ignoreWhitespace },
        signal,
      );
      whitespaceOnly =
        ignoreWhitespace && whitespaceOnlyChanges(patch, [change]).length > 0;
      if (scope.entireFile && whitespaceOnly) {
        patch = await this.entireUnchanged(context, hash, scope, signal);
      }
    } catch (error) {
      if (signal.aborted) {
        return;
      }
      throw error;
    }
    if (
      !signal.aborted &&
      tab.hash === hash &&
      tab.area === area &&
      tab.path === selectedPath &&
      sameSelectedPaths(tab.paths, selectedPaths) &&
      patch !== shownPatch &&
      (forShownDiff === undefined || tab.shown.diff === forShownDiff)
    ) {
      context.post({
        type: 'fileDiff',
        hash,
        path: file,
        patch,
        diff,
        ...(whitespaceOnly ? { whitespaceOnly } : {}),
      });
    }
  }

  private showsEntire(context: Context, file: string | undefined): boolean {
    return (
      file !== undefined &&
      file === context.tab.path &&
      this.storage.preferences.showEntireFile
    );
  }

  async prefetchDiff(context: Context, hash: string): Promise<void> {
    const { tab } = context;
    if (
      tab.closed.signal.aborted ||
      tab.path !== undefined ||
      tab.paths !== undefined ||
      !isFullHash(hash) ||
      workingTreeSide(hash) ||
      comparedOf(hash) !== undefined ||
      tab.stashes.has(hash) ||
      !pickable(tab, hash)
    ) {
      return;
    }
    tab.prefetching?.controller.abort();
    const prefetching = { hash, controller: new AbortController() };
    tab.prefetching = prefetching;
    const signal = AbortSignal.any([
      prefetching.controller.signal,
      tab.closed.signal,
    ]);
    let patch: string;
    try {
      const read = await this.budgetedPatch(context, hash, signal);
      void this.shell().track(read.exited);
      patch = await this.decoded(
        context,
        hash,
        read.patch,
        { ignoreWhitespace: this.storage.preferences.ignoreWhitespace },
        signal,
      );
    } catch (error) {
      if (signal.aborted) {
        return;
      }
      throw error;
    }
    if (!signal.aborted) {
      context.post({ type: 'prefetchedDiff', hash, patch });
    }
  }

  private async patchOf(
    context: Context,
    hash: string,
    scope: PatchScope,
    signal?: AbortSignal,
  ): Promise<string> {
    const { gitPath, root } = context;
    if (!workingTreeSide(hash)) {
      const compared = comparedOf(hash);
      const stash = context.tab.stashes.get(hash);
      return compared
        ? comparePatch(gitPath, root, compared.from, compared.to, scope, signal)
        : stash
          ? stashPatch(gitPath, root, stash, scope, signal)
          : showPatch(gitPath, root, hash, scope, signal);
    }
    if (context.tab.area === 'staged') {
      return stagedPatch(gitPath, root, scope, signal);
    }
    const workingTree =
      context.tab.workingTree ??
      (await workingTreeFiles(gitPath, root, workingTreeDiffOf(hash), signal));
    return workingTreePatch(
      gitPath,
      root,
      (context.tab.area === undefined ? workingTree.all : undefined) ??
        workingTree,
      scope,
      context.tab.untrackedPatches,
      signal,
    );
  }

  async sendDiff(
    context: Context,
    hash: string,
    refreshing = false,
    early?: EarlyPatch,
  ): Promise<void> {
    const { tab } = context;
    if (tab.closed.signal.aborted) {
      early?.loading.abort();
      return;
    }
    const { path: file, paths: selectedPaths, area } = tab;
    const request = (this.diffRequests.get(tab) ?? 0) + 1;
    this.diffRequests.set(tab, request);
    if (!refreshing) {
      tab.diffOwed = true;
      tab.loadingSelection.abort();
      tab.loadingSelection = new AbortController();
    }
    tab.loadingDiff.abort();
    const loading = new AbortController();
    tab.loadingDiff = loading;
    const signal = AbortSignal.any([loading.signal, tab.closed.signal]);
    if (early) {
      if (
        file === undefined &&
        selectedPaths === undefined &&
        early.ignoreWhitespace === this.storage.preferences.ignoreWhitespace
      ) {
        signal.addEventListener('abort', () => early.loading.abort(), {
          once: true,
        });
      } else {
        early.loading.abort();
      }
    }
    const stale = () =>
      signal.aborted ||
      (this.diffRequests.get(tab) ?? 0) !== request ||
      tab.hash !== hash ||
      tab.path !== file ||
      !sameSelectedPaths(tab.paths, selectedPaths) ||
      tab.area !== area;
    const changes = changesOf(tab);
    const picked = pickedChanges(changes, selectedPaths);
    const change = file === undefined ? undefined : changes.get(file);
    if (file !== undefined && !change) {
      const commit = shownCommit(hash);
      let read: Awaited<ReturnType<typeof readFile>>;
      try {
        read =
          commit === undefined &&
          !(await this.treePaths.inWorkingTree(context, file))
            ? { content: '', binary: false }
            : await readFile(
                context.gitPath,
                context.root,
                commit,
                file,
                signal,
              );
      } catch (error) {
        if (signal.aborted) {
          return;
        }
        throw error;
      }
      const { content, binary, id, link } = read;
      const unchanged =
        !tab.diffOwed &&
        sameFileContent(context.tab.shown.diff, {
          hash,
          path: file,
          area,
          ...read,
        });
      if (!stale() && !unchanged) {
        tab.diffOwed = false;
        context.post({
          type: 'fileContent',
          hash,
          path: file,
          ...areaOf(area),
          content,
          binary,
          ...(id === undefined ? {} : { id }),
          ...(link ? { link } : {}),
        });
      }
      if (!stale()) {
        await this.sendTabSizes(context, hash, [file]);
      }
      return;
    }
    const { ignoreWhitespace } = this.storage.preferences;
    let patch: string;
    let leftOut: readonly LeftOut[] | undefined;
    let whitespaceOnly: string[] = [];
    try {
      const scope = { path: file, oldPath: change?.oldPath };
      const entireFile = this.showsEntire(context, file);
      const selectedLeftOut = change ? leftOutWhenSelected(change) : [];
      if (picked !== undefined) {
        if (picked.length === 0) {
          patch = '';
        } else if (picked.length === changes.size) {
          ({ patch, leftOut } = await this.wholePatch(
            context,
            hash,
            picked,
            undefined,
            signal,
          ));
        } else {
          ({ patch, leftOut } = await this.subsetPatch(
            context,
            hash,
            picked,
            signal,
          ));
        }
      } else if (file === undefined) {
        ({ patch, leftOut } = await this.wholePatch(
          context,
          hash,
          [...changes.values()],
          early?.ignoreWhitespace === this.storage.preferences.ignoreWhitespace
            ? early.patch
            : undefined,
          signal,
        ));
      } else if (selectedLeftOut.length > 0) {
        patch = '';
        leftOut = selectedLeftOut;
      } else if (change && !workingTreeSide(hash)) {
        ({ patch, leftOut } = await this.budgetedFilePatch(
          context,
          hash,
          change,
          { ...scope, entireFile, ignoreWhitespace },
          signal,
        ));
      } else {
        patch = await this.patchOf(
          context,
          hash,
          { ...scope, entireFile, ignoreWhitespace },
          signal,
        );
      }
      patch = await this.decoded(
        context,
        hash,
        patch,
        { entireFile, ignoreWhitespace },
        signal,
      );
      if (ignoreWhitespace) {
        const deferred = new Set(leftOut?.map((out) => out.path));
        whitespaceOnly = whitespaceOnlyChanges(
          patch,
          (change ? [change] : (picked ?? [...changes.values()])).filter(
            (shown) => !deferred.has(shown.path),
          ),
        );
      }
      if (entireFile && whitespaceOnly.length > 0) {
        patch = await this.entireUnchanged(context, hash, scope, signal);
      }
    } catch (error) {
      if (signal.aborted) {
        return;
      }
      throw error;
    }
    const sizes =
      file === undefined
        ? undefined
        : await sideSizes(context, hash, file, patch).catch(() => undefined);
    const unchanged =
      !tab.diffOwed &&
      sameShownDiff(context.tab.shown.diff, {
        hash,
        path: file,
        paths: selectedPaths,
        area,
        patch,
        leftOut,
        whitespaceOnly,
        sizes,
      });
    if (stale()) {
      return;
    }
    if (!unchanged) {
      tab.diffOwed = false;
      context.post({
        type: 'diff',
        hash,
        path: file,
        ...(selectedPaths === undefined ? {} : { paths: selectedPaths }),
        ...areaOf(area),
        patch,
        ...(leftOut === undefined ? {} : { leftOut }),
        ...(whitespaceOnly.length === 0 ? {} : { whitespaceOnly }),
        ...(sizes === undefined ? {} : { sizes }),
      });
    } else {
      await this.sendFileDiffsAgain(context, hash);
    }
  }

  private async sendFileDiffsAgain(context: Context, hash: string) {
    const { shown, paths } = context.tab;
    const open = openFileDiffs(
      shown.fileDiffs,
      hash,
      changesOf(context.tab),
      paths,
    );
    await Promise.all(
      open.map(({ path: file, patch }) =>
        this.sendFileDiff(context, hash, file, 0, patch, shown.diff),
      ),
    );
  }

  private commitFiles(
    context: Context,
    hash: string,
    signal: AbortSignal,
  ): Promise<FileChange[]> {
    return commitFilesOf(
      context.gitPath,
      context.root,
      hash,
      context.tab.stashes.get(hash),
      signal,
    );
  }
}
