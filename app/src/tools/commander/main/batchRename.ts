import { randomUUID } from 'node:crypto';
import * as path from 'node:path';
import { messageOf } from '../../../lib/shared/errors';
import type { RenamePair } from '../shared/changeFiles';
import { renameUnlessTaken } from './renaming';

interface BatchRenameFailure {
  readonly from: string;
  readonly to: string;
  readonly message: string;
}

export interface BatchRenameResult {
  readonly completed: readonly RenamePair[];
  readonly failed: readonly BatchRenameFailure[];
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
    return { completed: [], failed: [] };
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
  const failed: BatchRenameFailure[] = [];

  for (const depth of depths) {
    const group = byDepth.get(depth) ?? [];
    const sourceKeys = new Set<string>();
    const targetKeys = new Set<string>();
    for (const pair of group) {
      sourceKeys.add(pathKey(path.join(rootFolder, pair.from), platform));
      targetKeys.add(pathKey(path.join(rootFolder, pair.to), platform));
    }

    const staged = new Map<string, string>();
    const failedSources = new Set<string>();

    for (const pair of group) {
      const fromFull = path.join(rootFolder, pair.from);
      const toFull = path.join(rootFolder, pair.to);
      const fromKey = pathKey(fromFull, platform);
      const toKey = pathKey(toFull, platform);
      if (!targetKeys.has(fromKey) && !sourceKeys.has(toKey)) {
        continue;
      }
      const tempName = `.rename-stage-${randomUUID().slice(0, 8)}-${path.basename(fromFull)}`;
      const tempFull = path.join(path.dirname(fromFull), tempName);
      try {
        await move(fromFull, tempFull);
        staged.set(pair.from, tempFull);
      } catch (error) {
        failedSources.add(pair.from);
        failed.push({
          from: pair.from,
          to: pair.to,
          message: messageOf(error),
        });
      }
    }

    const commitOrder = orderGroupForCommit(group, rootFolder, platform);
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
        completed.push(pair);
        committedByToKey.set(pathKey(toFull, platform), pair);
      } catch (error) {
        if (staged.has(pair.from)) {
          const fromKey = pathKey(fromFull, platform);
          const restored = committedByToKey.has(fromKey)
            ? false
            : await move(actualFrom, fromFull).then(
                () => true,
                () => false,
              );
          if (!restored) {
            const chain: {
              readonly pair: RenamePair;
              readonly temp: string;
            }[] = [];
            let blockedKey = pathKey(fromFull, platform);
            const seenKeys = new Set<string>();
            while (!seenKeys.has(blockedKey)) {
              seenKeys.add(blockedKey);
              const occupant = committedByToKey.get(blockedKey);
              if (occupant === undefined) {
                break;
              }
              const occupantTo = path.join(rootFolder, occupant.to);
              const undoTemp = path.join(
                path.dirname(occupantTo),
                `.rename-stage-${randomUUID().slice(0, 8)}-${path.basename(occupantTo)}`,
              );
              const movedAway = await move(occupantTo, undoTemp).then(
                () => true,
                () => false,
              );
              if (!movedAway) {
                break;
              }
              committedByToKey.delete(blockedKey);
              chain.push({ pair: occupant, temp: undoTemp });
              blockedKey = pathKey(
                path.join(rootFolder, occupant.from),
                platform,
              );
            }
            await move(actualFrom, fromFull).catch(() => undefined);
            for (const item of chain.toReversed()) {
              await move(
                item.temp,
                path.join(rootFolder, item.pair.from),
              ).catch(() => undefined);
              const at = completed.indexOf(item.pair);
              if (at !== -1) {
                completed.splice(at, 1);
              }
              failed.push({
                from: item.pair.from,
                to: item.pair.to,
                message: messageOf(error),
              });
            }
          }
          staged.delete(pair.from);
        }
        failed.push({
          from: pair.from,
          to: pair.to,
          message: messageOf(error),
        });
      }
    }
  }

  return { completed, failed };
}

export function invertedPairs(
  pairs: readonly RenamePair[],
): readonly RenamePair[] {
  return pairs.toReversed().map((pair) => ({ from: pair.to, to: pair.from }));
}
