import { randomUUID } from 'node:crypto';
import * as path from 'node:path';
import { longestName } from '../../../lib/main/fileSaving';
import { hasCode, messageOf } from '../../../lib/shared/errors';
import type { Sentence } from '../../../lib/shared/sentences';
import { strings } from '../../../lib/shared/strings';
import type { RenamePair } from '../shared/changeFiles';
import { remapRelative } from '../shared/renamePaths';
import { renameUnlessTaken } from './renaming';

interface BatchRenameFailure {
  readonly from: string;
  readonly to: string;
  readonly message: string;
  readonly stranded?: string | undefined;
}

export interface BatchRenameResult {
  readonly completed: readonly RenamePair[];
  readonly moved: readonly RenamePair[];
  readonly failed: readonly BatchRenameFailure[];
}

function fitsComponentLimit(name: string): boolean {
  return (
    Buffer.byteLength(name, 'utf8') <= longestName && name.length <= longestName
  );
}

async function stageMove(
  sourceFull: string,
  targetDirFull: string,
  preferredName: string,
  move: (from: string, to: string) => Promise<void>,
): Promise<string> {
  const tag = `.rename-stage-${randomUUID().slice(0, 8)}`;
  const named = `${tag}-${preferredName}`;
  const candidate = path.join(
    targetDirFull,
    fitsComponentLimit(named) ? named : tag,
  );
  try {
    await move(sourceFull, candidate);
    return candidate;
  } catch (error) {
    if (hasCode(error, 'ENAMETOOLONG') && path.basename(candidate) !== tag) {
      const short = path.join(targetDirFull, tag);
      await move(sourceFull, short);
      return short;
    }
    throw error;
  }
}

function recoveryPathsOf(originalFull: string): readonly string[] {
  const dir = path.dirname(originalFull);
  const base = path.basename(originalFull);
  const id = randomUUID().slice(0, 8);
  const dot = base.lastIndexOf('.');
  const hasExt = dot > 0 && dot < base.length - 1;
  const rawStem = hasExt ? base.slice(0, dot) : base;
  const stem = rawStem.replace(/^\.+/, '') || 'file';
  const ext = hasExt ? base.slice(dot) : '';
  const candidates: string[] = [];
  const named = `${stem}-recovered-${id}${ext}`;
  if (fitsComponentLimit(named)) {
    candidates.push(path.join(dir, named));
  }
  const withExt = `recovered-${id}${ext}`;
  if (fitsComponentLimit(withExt)) {
    candidates.push(path.join(dir, withExt));
  }
  const bare = `recovered-${id}`;
  if (!candidates.includes(path.join(dir, bare))) {
    candidates.push(path.join(dir, bare));
  }
  return candidates;
}

async function restoreOrRecover(
  tempFull: string,
  originalFull: string,
  rootFolder: string,
  move: (from: string, to: string) => Promise<void>,
): Promise<string | undefined> {
  const restored = await move(tempFull, originalFull).then(
    () => true,
    () => false,
  );
  if (restored) {
    return undefined;
  }
  for (const recovered of recoveryPathsOf(originalFull)) {
    try {
      await move(tempFull, recovered);
      return path.relative(rootFolder, recovered);
    } catch (error) {
      if (!hasCode(error, 'ENAMETOOLONG')) {
        break;
      }
    }
  }
  return path.relative(rootFolder, tempFull);
}

export function batchRenameFailureNotice(
  kind: 'rename' | 'undo',
  result: BatchRenameResult,
): Sentence {
  const stranded = result.failed.flatMap((item) =>
    item.stranded === undefined ? [] : [item.stranded],
  );
  if (stranded.length > 0) {
    return kind === 'rename'
      ? strings.commander.changeRenameStranded(
          result.completed.length,
          result.failed.length,
          stranded,
        )
      : strings.commander.changeUndoStranded(
          result.completed.length,
          result.failed.length,
          stranded,
        );
  }
  return kind === 'rename'
    ? strings.commander.changeRenamePartial(
        result.completed.length,
        result.failed.length,
      )
    : strings.commander.changeUndoPartial(
        result.completed.length,
        result.failed.length,
      );
}

function pathKey(file: string, platform: NodeJS.Platform): string {
  const resolved = path.resolve(file);
  return platform === 'win32' || platform === 'darwin'
    ? resolved.normalize('NFC').toLowerCase()
    : resolved;
}

function depthOf(relative: string, platform: NodeJS.Platform): number {
  const pattern = platform === 'win32' ? /[\\/]+/ : /\/+/;
  return relative.split(pattern).filter(Boolean).length;
}

function orderGroupForCommit(
  group: readonly RenamePair[],
  rootFolder: string,
  platform: NodeJS.Platform,
): readonly RenamePair[] {
  const byFromKey = new Map<string, RenamePair>();
  for (const pair of group) {
    byFromKey.set(pathKey(path.join(rootFolder, pair.from), platform), pair);
  }
  const visited = new Set<string>();
  const ordered: RenamePair[] = [];
  const visit = (pair: RenamePair, visiting: Set<string>): void => {
    const fromKey = pathKey(path.join(rootFolder, pair.from), platform);
    if (visited.has(fromKey) || visiting.has(fromKey)) {
      return;
    }
    visiting.add(fromKey);
    const toKey = pathKey(path.join(rootFolder, pair.to), platform);
    const next = byFromKey.get(toKey);
    if (next !== undefined && next !== pair) {
      visit(next, visiting);
    }
    visiting.delete(fromKey);
    visited.add(fromKey);
    ordered.push(pair);
  };
  for (const pair of group) {
    visit(pair, new Set());
  }
  return ordered;
}

export async function executeBatchRename(
  rootFolder: string,
  pairs: readonly RenamePair[],
  options: {
    readonly platform?: NodeJS.Platform;
    readonly rename?: (from: string, to: string) => Promise<void>;
    readonly order?: 'deepestFirst' | 'shallowestFirst';
  } = {},
): Promise<BatchRenameResult> {
  const platform = options.platform ?? process.platform;
  const move =
    options.rename ??
    ((from: string, to: string) => renameUnlessTaken(from, to, platform));
  const order = options.order ?? 'deepestFirst';
  const active = pairs.filter((pair) => pair.from !== pair.to);
  if (active.length === 0) {
    return { completed: [], moved: [], failed: [] };
  }

  const byDepth = new Map<number, RenamePair[]>();
  for (const pair of active) {
    const depth = depthOf(pair.from, platform);
    const bucket = byDepth.get(depth);
    if (bucket === undefined) {
      byDepth.set(depth, [pair]);
    } else {
      bucket.push(pair);
    }
  }
  const depths = [...byDepth.keys()].toSorted((a, b) =>
    order === 'shallowestFirst' ? a - b : b - a,
  );

  const completed: RenamePair[] = [];
  const moved: RenamePair[] = [];
  const failed: BatchRenameFailure[] = [];
  const failedTargetMessages = new Map<string, string>();

  const failedAncestorMessage = (relativeFrom: string): string | undefined => {
    if (order !== 'shallowestFirst' || failedTargetMessages.size === 0) {
      return undefined;
    }
    let parent = path.dirname(relativeFrom);
    while (parent !== '.' && parent !== '') {
      const message = failedTargetMessages.get(
        pathKey(path.join(rootFolder, parent), platform),
      );
      if (message !== undefined) {
        return message;
      }
      const nextParent = path.dirname(parent);
      if (nextParent === parent) {
        break;
      }
      parent = nextParent;
    }
    return undefined;
  };

  const recordFailedTarget = (pair: RenamePair, message: string) => {
    if (order === 'shallowestFirst') {
      failedTargetMessages.set(
        pathKey(path.join(rootFolder, pair.to), platform),
        message,
      );
    }
  };

  for (const depth of depths) {
    const group = byDepth.get(depth) ?? [];
    const sourceKeys = new Set<string>();
    const targetKeys = new Set<string>();
    const failedSources = new Set<string>();
    const depthCompleted: RenamePair[] = [];
    const depthStranded: RenamePair[] = [];
    const depthFailed: BatchRenameFailure[] = [];
    const runnable: RenamePair[] = [];

    for (const pair of group) {
      const ancestorError = failedAncestorMessage(pair.from);
      if (ancestorError !== undefined) {
        failedSources.add(pair.from);
        recordFailedTarget(pair, ancestorError);
        depthFailed.push({
          from: pair.from,
          to: pair.to,
          message: ancestorError,
        });
        continue;
      }
      runnable.push(pair);
      sourceKeys.add(pathKey(path.join(rootFolder, pair.from), platform));
      targetKeys.add(pathKey(path.join(rootFolder, pair.to), platform));
    }

    const staged = new Map<string, string>();

    for (const pair of runnable) {
      const fromFull = path.join(rootFolder, pair.from);
      const toFull = path.join(rootFolder, pair.to);
      const fromKey = pathKey(fromFull, platform);
      const toKey = pathKey(toFull, platform);
      if (!targetKeys.has(fromKey) && !sourceKeys.has(toKey)) {
        continue;
      }
      try {
        const tempFull = await stageMove(
          fromFull,
          path.dirname(fromFull),
          path.basename(fromFull),
          move,
        );
        staged.set(pair.from, tempFull);
      } catch (error) {
        const message = messageOf(error);
        failedSources.add(pair.from);
        recordFailedTarget(pair, message);
        depthFailed.push({
          from: pair.from,
          to: pair.to,
          message,
        });
      }
    }

    const commitOrder = orderGroupForCommit(runnable, rootFolder, platform);
    const committedByToKey = new Map<string, RenamePair>();

    for (const pair of commitOrder) {
      if (failedSources.has(pair.from)) {
        continue;
      }
      const fromFull = path.join(rootFolder, pair.from);
      const actualFrom = staged.get(pair.from) ?? fromFull;
      const toFull = path.join(rootFolder, pair.to);
      try {
        await move(actualFrom, toFull);
        staged.delete(pair.from);
        depthCompleted.push(pair);
        committedByToKey.set(pathKey(toFull, platform), pair);
      } catch (error) {
        let selfStranded: string | undefined;
        if (staged.has(pair.from)) {
          const fromKey = pathKey(fromFull, platform);
          if (!committedByToKey.has(fromKey)) {
            selfStranded = await restoreOrRecover(
              actualFrom,
              fromFull,
              rootFolder,
              move,
            );
          } else {
            const chain: {
              readonly pair: RenamePair;
              readonly temp: string;
            }[] = [];
            let blockedKey = fromKey;
            const seenKeys = new Set<string>();
            while (!seenKeys.has(blockedKey)) {
              seenKeys.add(blockedKey);
              const occupant = committedByToKey.get(blockedKey);
              if (occupant === undefined) {
                break;
              }
              const occupantTo = path.join(rootFolder, occupant.to);
              const undoTemp = await stageMove(
                occupantTo,
                path.dirname(occupantTo),
                path.basename(occupant.from),
                move,
              ).catch(() => undefined);
              if (undoTemp === undefined) {
                break;
              }
              committedByToKey.delete(blockedKey);
              chain.push({ pair: occupant, temp: undoTemp });
              blockedKey = pathKey(
                path.join(rootFolder, occupant.from),
                platform,
              );
            }
            selfStranded = await restoreOrRecover(
              actualFrom,
              fromFull,
              rootFolder,
              move,
            );
            for (const item of chain.toReversed()) {
              const itemStranded = await restoreOrRecover(
                item.temp,
                path.join(rootFolder, item.pair.from),
                rootFolder,
                move,
              );
              const at = depthCompleted.indexOf(item.pair);
              if (at !== -1) {
                depthCompleted.splice(at, 1);
              }
              if (itemStranded !== undefined) {
                depthStranded.push({
                  from: item.pair.from,
                  to: itemStranded,
                });
              }
              const errMessage = messageOf(error);
              recordFailedTarget(item.pair, errMessage);
              depthFailed.push({
                from: item.pair.from,
                to: item.pair.to,
                message: errMessage,
                ...(itemStranded !== undefined && { stranded: itemStranded }),
              });
            }
          }
          staged.delete(pair.from);
        }
        if (selfStranded !== undefined) {
          depthStranded.push({ from: pair.from, to: selfStranded });
        }
        const failMessage = messageOf(error);
        recordFailedTarget(pair, failMessage);
        depthFailed.push({
          from: pair.from,
          to: pair.to,
          message: failMessage,
          ...(selfStranded !== undefined && { stranded: selfStranded }),
        });
      }
    }

    const depthMoved = [...depthCompleted, ...depthStranded];
    if (depthMoved.length > 0) {
      for (let i = 0; i < failed.length; i++) {
        const prior = failed[i];
        if (prior.stranded !== undefined) {
          const nextStranded = remapRelative(
            prior.stranded,
            depthMoved,
            platform,
          );
          if (nextStranded !== prior.stranded) {
            failed[i] = { ...prior, stranded: nextStranded };
          }
        }
      }
    }
    completed.push(...depthCompleted);
    moved.push(...depthMoved);
    failed.push(...depthFailed);
  }

  return { completed, moved, failed };
}

export function invertedPairs(
  pairs: readonly RenamePair[],
): readonly RenamePair[] {
  return pairs.toReversed().map((pair) => ({ from: pair.to, to: pair.from }));
}

export function batchRenameNotice(
  kind: 'rename' | 'undo',
  result: BatchRenameResult,
):
  { readonly level: 'info' | 'error'; readonly message: Sentence } | undefined {
  if (result.failed.length > 0) {
    return { level: 'error', message: batchRenameFailureNotice(kind, result) };
  }
  if (result.completed.length > 0) {
    return {
      level: 'info',
      message:
        kind === 'rename'
          ? strings.commander.changeRenamedCount(result.completed.length)
          : strings.commander.changeUndoneCount(result.completed.length),
    };
  }
  return undefined;
}

export function applyUndoCompletion(
  undoStack: (readonly RenamePair[])[],
  undone: readonly RenamePair[],
): void {
  const last = undoStack.at(-1);
  if (last === undefined) {
    return;
  }
  const completed = new Set(undone.map((pair) => `${pair.to}\0${pair.from}`));
  const remaining = last.filter(
    (pair) => !completed.has(`${pair.from}\0${pair.to}`),
  );
  if (remaining.length === 0) {
    undoStack.pop();
  } else {
    undoStack[undoStack.length - 1] = remaining;
  }
}
