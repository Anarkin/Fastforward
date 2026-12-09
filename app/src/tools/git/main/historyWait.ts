import type { TabMessage } from '../shared/protocol';
import { hiddenSides, type TabState } from './tabState';

export function needsNoWholeHistory(
  tab: TabState,
  message: TabMessage,
): boolean {
  switch (message.type) {
    case 'loadCommits':
    case 'viewFile':
    case 'fetch':
    case 'refresh':
    case 'pull':
    case 'push':
    case 'pushTag':
    case 'pullBranch':
    case 'pushBranch':
    case 'finishOperation':
    case 'createBranch':
    case 'renameBranch':
    case 'deleteBranch':
    case 'deleteRemoteBranch':
    case 'createTag':
    case 'deleteTag':
    case 'deleteRemoteTag':
    case 'createStash':
    case 'applyStash':
    case 'popStash':
    case 'dropStash':
    case 'stashBranch':
    case 'carryCheckout':
    case 'merge':
    case 'rebase':
    case 'cherryPick':
    case 'revert':
    case 'reset':
    case 'resolveConflict':
    case 'chooseWorktreeFolder':
    case 'checkWorktreeTarget':
    case 'addWorktree':
    case 'removeWorktree':
    case 'prefetchDiff':
    case 'prefetchTexts':
    case 'stage':
    case 'unstage':
    case 'stageLines':
    case 'discard':
    case 'discardLines':
    case 'loadCommitInfo':
    case 'commit':
      return true;
    case 'checkout':
      return (
        message.target.kind !== 'commit' ||
        tab.fullHistory.has(message.target.hash)
      );
    case 'selectCommit':
      return (
        message.hash === undefined ||
        hiddenSides(tab, message.hash).length === 0
      );
    case 'selectFile':
    case 'loadTree':
    case 'loadTexts':
    case 'loadFileDiff':
      return hiddenSides(tab, message.hash).length === 0;
    default:
      return false;
  }
}
