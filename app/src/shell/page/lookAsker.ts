import { maxKnownLooks, type PartLooks } from '../../lib/page/pathLooks';
import { maxLookedPaths } from '../../lib/shared/partLooks';
import { pathParts } from '../../lib/shared/pathParts';

export interface LookAsker {
  readonly ask: (path: string) => void;
  readonly answered: (
    looks: readonly { readonly path: string; readonly parts: PartLooks }[],
  ) => void;
}

export function lookAsker(
  ask: (paths: readonly string[]) => void,
  limit = maxKnownLooks,
): LookAsker {
  const asked = new Set<string>();
  let waiting: string[] = [];
  const flush = () => {
    const paths = waiting;
    waiting = [];
    for (let from = 0; from < paths.length; from += maxLookedPaths) {
      ask(paths.slice(from, from + maxLookedPaths));
    }
  };
  return {
    ask: (path) => {
      if (asked.has(path)) {
        return;
      }
      asked.add(path);
      while (asked.size > limit) {
        const oldest = asked.values().next().value;
        if (oldest === undefined) {
          break;
        }
        asked.delete(oldest);
      }
      if (waiting.push(path) === 1) {
        queueMicrotask(flush);
      }
    },
    answered: (looks) => {
      for (const { path, parts } of looks) {
        if (
          parts.length >= pathParts(path).length &&
          parts.every((part) => part !== undefined)
        ) {
          asked.delete(path);
        }
      }
    },
  };
}
