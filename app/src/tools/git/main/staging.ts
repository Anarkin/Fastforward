import type { Log } from '../../../lib/main/log';
import { strings } from '../../../lib/shared/strings';
import {
  workingTreeHash,
  type ChangeArea,
  type TabMessage,
} from '../shared/protocol';
import { sameSelectedPaths } from '../shared/selectedPaths';
import {
  applyLineSelection,
  stageAll,
  stagePaths,
  unstageAll,
  unstagePaths,
} from './indexOps';
import {
  discardAllChanges,
  discardAllUnstaged,
  discardLineSelection,
  discardUnstagedPaths,
} from './discardOps';
import { resolveConflictedFile } from './conflictOps';
import { readInProgress } from './inProgressOps';
import { reportFailure } from './operations';
import type { Refreshes } from './refreshes';
import { nextFileAfterStaging } from './stagingSelection';
import type { Context, GitCore } from './tabContext';
import type { WorkingTree } from './workingTree';
import type { WorktreeQueue } from './worktreeQueue';

export type StagingMessage = Extract<
  TabMessage,
  {
    readonly type:
      | 'stage'
      | 'unstage'
      | 'stageLines'
      | 'discard'
      | 'discardLines'
      | 'resolveConflict';
  }
>;

interface KeptSelection {
  readonly area: ChangeArea;
  readonly path: string | undefined;
  readonly paths: readonly string[] | undefined;
  readonly before: readonly string[];
}

function areaPaths(
  workingTree: WorkingTree,
  area: ChangeArea,
): readonly string[] {
  const list =
    area === 'staged' ? (workingTree.staged ?? []) : workingTree.files;
  return list.map((file) => file.path);
}

function unstageTargets(context: Context, paths: readonly string[]): string[] {
  const expanded = new Set<string>();
  for (const raw of paths) {
    const target = raw.replace(/\/+$/, '');
    if (target === '') {
      continue;
    }
    expanded.add(target);
    const prefix = `${target}/`;
    for (const file of context.tab.stagedFiles.values()) {
      if (
        file.oldPath !== undefined &&
        (file.path === target || file.path.startsWith(prefix))
      ) {
        expanded.add(file.oldPath);
      }
    }
  }
  return [...expanded];
}

export class Staging {
  constructor(
    private readonly log: Log,
    private readonly refreshes: Refreshes,
    private readonly core: GitCore,
    private readonly queue: WorktreeQueue,
    private readonly trashItem: (file: string) => Promise<void>,
  ) {}

  receive(context: Context, message: StagingMessage): Promise<void> {
    return this.queue.run(context.tab, () => this.handle(context, message));
  }

  private keptSelection(context: Context): KeptSelection | undefined {
    const { hash, area, path, paths } = context.tab;
    if (hash !== workingTreeHash || area === undefined) {
      return undefined;
    }
    const map =
      area === 'staged' ? context.tab.stagedFiles : context.tab.changedFiles;
    if (path !== undefined) {
      if (!map.has(path)) {
        return undefined;
      }
      return { area, path, paths: undefined, before: [...map.keys()] };
    }
    if (paths !== undefined && paths.some((each) => map.has(each))) {
      return { area, path: undefined, paths, before: [...map.keys()] };
    }
    return undefined;
  }

  private async refreshAfter(
    context: Context,
    kept: KeptSelection | undefined,
  ): Promise<void> {
    await this.refreshes.refreshWorkingTreeWith(context, (workingTree) => {
      if (
        kept === undefined ||
        context.tab.hash !== workingTreeHash ||
        context.tab.area !== kept.area ||
        context.tab.path !== kept.path ||
        !sameSelectedPaths(context.tab.paths, kept.paths)
      ) {
        return;
      }
      const after = areaPaths(workingTree, kept.area);
      if (kept.path !== undefined) {
        const nextPath = nextFileAfterStaging(kept.before, after, kept.path);
        if (nextPath !== kept.path) {
          context.tab.path = nextPath;
          context.tab.paths = undefined;
          this.core.rememberSelection(context);
          context.post({
            type: 'fileSelected',
            hash: workingTreeHash,
            path: nextPath,
            area: kept.area,
          });
        }
        return;
      }
      if (kept.paths !== undefined) {
        const afterSet = new Set(after);
        const remaining = kept.paths.filter((each) => afterSet.has(each));
        if (remaining.length >= 2) {
          if (!sameSelectedPaths(remaining, kept.paths)) {
            context.tab.path = undefined;
            context.tab.paths = remaining;
            this.core.rememberSelection(context);
            context.post({
              type: 'fileSelected',
              hash: workingTreeHash,
              path: undefined,
              paths: remaining,
              area: kept.area,
            });
          }
          return;
        }
        const nextPath =
          remaining.length === 1
            ? remaining[0]
            : nextFileAfterStaging(kept.before, after, kept.paths[0]);
        context.tab.path = nextPath;
        context.tab.paths = undefined;
        this.core.rememberSelection(context);
        context.post({
          type: 'fileSelected',
          hash: workingTreeHash,
          path: nextPath,
          area: kept.area,
        });
      }
    });
  }

  private async handle(
    context: Context,
    message: StagingMessage,
  ): Promise<void> {
    const notify = this.core.notify(context);
    const kept = this.keptSelection(context);
    switch (message.type) {
      case 'stage': {
        try {
          if (message.paths === undefined) {
            await stageAll(context.gitPath, context.root);
          } else {
            await stagePaths(context.gitPath, context.root, message.paths);
          }
        } catch (error) {
          reportFailure(
            this.log,
            notify,
            strings.log.stageFailed,
            strings.messages.couldNotStage,
            error,
          );
          return;
        }
        await this.refreshAfter(context, kept);
        return;
      }
      case 'unstage': {
        try {
          if (message.paths === undefined) {
            await unstageAll(context.gitPath, context.root);
          } else {
            await unstagePaths(
              context.gitPath,
              context.root,
              unstageTargets(context, message.paths),
            );
          }
        } catch (error) {
          reportFailure(
            this.log,
            notify,
            strings.log.unstageFailed,
            strings.messages.couldNotUnstage,
            error,
          );
          return;
        }
        await this.refreshAfter(context, kept);
        return;
      }
      case 'stageLines': {
        const unstaging = message.area === 'staged';
        const oldPath = unstaging
          ? context.tab.stagedFiles.get(message.path)?.oldPath
          : undefined;
        try {
          const result = await applyLineSelection(
            context.gitPath,
            context.root,
            {
              path: message.path,
              oldPath,
              area: message.area,
              selection: {
                removed: new Set(message.removed),
                added: new Set(message.added),
              },
              ...(message.oldBlob !== undefined || message.newBlob !== undefined
                ? { blobs: { old: message.oldBlob, new: message.newBlob } }
                : {}),
            },
          );
          if (result === 'stale') {
            notify(
              'info',
              unstaging
                ? strings.messages.fileChangedBeforeUnstaging(message.path)
                : strings.messages.fileChangedBeforeStaging(message.path),
            );
          } else if (result === 'empty') {
            notify(
              'info',
              strings.messages.linesChangedWithWhitespace(message.path),
            );
          }
        } catch (error) {
          reportFailure(
            this.log,
            notify,
            unstaging
              ? strings.log.unstageLinesFailed(message.path)
              : strings.log.stageLinesFailed(message.path),
            unstaging
              ? strings.messages.couldNotUnstage
              : strings.messages.couldNotStage,
            error,
          );
          return;
        }
        await this.refreshAfter(context, kept);
        return;
      }
      case 'discard': {
        try {
          if (message.paths !== undefined) {
            await discardUnstagedPaths(
              context.gitPath,
              context.root,
              message.paths,
              this.trashItem,
              { exact: message.folder !== true },
            );
          } else if (message.scope === 'all') {
            const inProgress = await readInProgress(
              context.gitPath,
              context.root,
            );
            if (inProgress !== undefined) {
              notify('info', strings.messages.operationInProgress(inProgress));
              return;
            }
            await discardAllChanges(
              context.gitPath,
              context.root,
              this.trashItem,
            );
          } else {
            await discardAllUnstaged(
              context.gitPath,
              context.root,
              this.trashItem,
            );
          }
        } catch (error) {
          reportFailure(
            this.log,
            notify,
            strings.log.discardFailed,
            strings.messages.couldNotDiscard,
            error,
          );
          await this.refreshAfter(context, kept);
          return;
        }
        await this.refreshAfter(context, kept);
        return;
      }
      case 'discardLines': {
        try {
          const result = await discardLineSelection(
            context.gitPath,
            context.root,
            {
              path: message.path,
              selection: {
                removed: new Set(message.removed),
                added: new Set(message.added),
              },
              ...(message.oldBlob !== undefined || message.newBlob !== undefined
                ? { blobs: { old: message.oldBlob, new: message.newBlob } }
                : {}),
            },
            this.trashItem,
          );
          if (result === 'stale') {
            notify(
              'info',
              strings.messages.fileChangedBeforeDiscarding(message.path),
            );
          } else if (result === 'empty') {
            notify(
              'info',
              strings.messages.linesChangedWithWhitespace(message.path),
            );
          }
        } catch (error) {
          reportFailure(
            this.log,
            notify,
            strings.log.discardLinesFailed(message.path),
            strings.messages.couldNotDiscard,
            error,
          );
          return;
        }
        await this.refreshAfter(context, kept);
        return;
      }
      case 'resolveConflict': {
        try {
          const outcome = await resolveConflictedFile(
            context.gitPath,
            context.root,
            message.path,
            message.side,
          );
          if (outcome === 'submodule') {
            notify(
              'error',
              strings.messages.cannotResolveSubmodule(message.path),
            );
          }
        } catch (error) {
          reportFailure(
            this.log,
            notify,
            strings.log.resolveConflictFailed(message.path),
            (reason) =>
              strings.messages.couldNotResolveConflict(message.path, reason),
            error,
          );
          await this.refreshAfter(context, kept);
          return;
        }
        await this.refreshAfter(context, kept);
        return;
      }
      default:
        return message satisfies never;
    }
  }
}
