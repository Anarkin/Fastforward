import type { GitToWebview, GitToWebviewOf } from '../shared/protocol';
import type { TabState } from './tabState';
import { anchorOf, indexTarget, keysFrom } from './tabLayout';

export interface Shown {
  repository?: GitToWebviewOf<'repository'> | undefined;
  fetching?: GitToWebviewOf<'fetching'> | undefined;
  pulling?: GitToWebviewOf<'pulling'> | undefined;
  pushing?: GitToWebviewOf<'pushing'> | undefined;
  pushingTag?: GitToWebviewOf<'pushingTag'> | undefined;
  pullingBranch?: GitToWebviewOf<'pullingBranch'> | undefined;
  pushingBranch?: GitToWebviewOf<'pushingBranch'> | undefined;
  applyingSolo?: GitToWebviewOf<'applyingSolo'> | undefined;
  navigation?: GitToWebviewOf<'navigation'> | undefined;
  commits?: GitToWebviewOf<'commits'> | undefined;
  workingTree?: GitToWebviewOf<'workingTree'> | undefined;
  files?: GitToWebviewOf<'files'> | undefined;
  diff?: GitToWebviewOf<'diff'> | GitToWebviewOf<'fileContent'> | undefined;
  fileDiffs?: ReadonlyMap<string, GitToWebviewOf<'fileDiff'>> | undefined;
  tree?: GitToWebviewOf<'tree'> | undefined;
}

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
    case 'applyingSolo':
      shown.applyingSolo = message;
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
  const selected = [shown.files, shown.diff, shown.tree].filter(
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
    shown.applyingSolo,
    shown.navigation,
    replayedCommits,
    shown.workingTree,
    ...selected,
  ].filter((message) => message !== undefined);
}
