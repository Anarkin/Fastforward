import type { GitToWebview, GitToWebviewOf } from '../shared/protocol';
import type { Shown, TabState } from './tabState';
import { anchorOf, indexTarget, keysFrom } from './tabLayout';

export function keep(shown: Shown, message: GitToWebview): void {
  switch (message.type) {
    case 'repository':
      shown.repository = message;
      break;
    case 'fetching':
      shown.fetching = message;
      break;
    case 'pulling':
      shown.pulling = message;
      break;
    case 'pushing':
      shown.pushing = message;
      break;
    case 'pushingTag':
      shown.pushingTag = message;
      break;
    case 'pullingBranch':
      shown.pullingBranch = message;
      break;
    case 'pushingBranch':
      shown.pushingBranch = message;
      break;
    case 'deletingRemote':
      shown.deletingRemote = message;
      break;
    case 'applyingSolo':
      shown.applyingSolo = message;
      break;
    case 'committing':
      shown.committing = message;
      break;
    case 'operating':
      shown.operating = message;
      break;
    case 'navigation':
      shown.navigation = message;
      break;
    case 'commits':
      shown.commits = message;
      break;
    case 'crowdedLanes':
      if (shown.commits?.generation === message.generation) {
        shown.commits = { ...shown.commits, crowded: message.crowded };
      }
      break;
    case 'workingTree':
      shown.workingTree = message;
      break;
    case 'files':
      shown.files = message;
      break;
    case 'diff':
    case 'fileContent':
      shown.diff = message;
      shown.fileDiffs = undefined;
      break;
    case 'fileDiff':
      shown.fileDiffs = new Map(shown.fileDiffs).set(message.path, message);
      break;
    case 'tree':
      shown.tree = message;
      break;
  }
}

export function replayOf(tab: TabState): GitToWebview[] {
  const { shown } = tab;
  const fileDiffs =
    shown.diff?.hash === tab.hash
      ? [...(shown.fileDiffs?.values() ?? [])]
          .filter((message) => message.hash === tab.hash)
          .map((message) => ({ ...message, diff: 0 }))
      : [];
  const selected = [shown.files, shown.diff, ...fileDiffs, shown.tree].filter(
    (message) => message?.hash === tab.hash,
  );
  const from = keysFrom(tab);
  const replayedCommits: GitToWebviewOf<'commits'> | undefined =
    shown.commits === undefined
      ? undefined
      : (() => {
          const { keysFrom: _was, ...rest } = shown.commits;
          return {
            ...rest,
            selectedIndex: tab.index,
            ...(from !== undefined && { keysFrom: from }),
            scrollTarget: anchorOf(tab) ?? indexTarget(tab.index),
          };
        })();
  return [
    shown.repository,
    shown.fetching,
    shown.pulling,
    shown.pushing,
    shown.pushingTag,
    shown.pullingBranch,
    shown.pushingBranch,
    shown.deletingRemote,
    shown.applyingSolo,
    shown.committing,
    shown.operating,
    shown.navigation,
    replayedCommits,
    shown.workingTree,
    ...selected,
  ].filter((message) => message !== undefined);
}
