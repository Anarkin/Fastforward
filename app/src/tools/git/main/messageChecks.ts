import { maxSteps } from './navigation';
import { isFileRev } from '../shared/fileRevs';
import { isSearchOptions } from '../../../lib/shared/searchOptions';
import {
  diffLayouts,
  type TabMessage,
  type GitToHost,
  commitPageSize,
  commitPagesAsked,
  isBookmark,
} from '../shared/protocol';
import { isColumnWidths } from '../shared/settings';
import {
  areTextRequests,
  isPathAsked,
} from '../../../components/diff/main/textRequests';

const maxBookmarks = 1000;

const maxBookmarkName = 4096;

const maxCommitsAsked = commitPagesAsked * commitPageSize;

function isCheckoutTarget(value: unknown): boolean {
  if (typeof value !== 'object' || value === null || !('kind' in value)) {
    return false;
  }
  return value.kind === 'commit'
    ? 'hash' in value && typeof value.hash === 'string'
    : (value.kind === 'branch' ||
        value.kind === 'remote' ||
        value.kind === 'tag') &&
        'name' in value &&
        typeof value.name === 'string';
}

const mostFound = 10_000;

function isWhole(value: number, least: number, most: number): boolean {
  return Number.isInteger(value) && value >= least && value <= most;
}

function isOptional<T>(
  value: T | undefined,
  is: (value: T) => boolean,
): boolean {
  return value === undefined || is(value);
}

const isString = (value: unknown) => typeof value === 'string';

const isBoolean = (value: unknown) => typeof value === 'boolean';

export function wellFormed(message: GitToHost): boolean {
  if (typeof message !== 'object' || message === null) {
    return false;
  }
  switch (message.type) {
    case 'browseRepositories':
    case 'initRepository':
    case 'openClone':
    case 'closeClone':
    case 'stopClone':
      return true;
    case 'openRepository':
    case 'forgetRecent':
    case 'selectWorktree':
    case 'preloadWorktree':
      return isString(message.root);
    case 'initInside':
    case 'chooseCloneFolder':
      return isString(message.folder);
    case 'checkCloneTarget':
      return isString(message.folder) && isString(message.name);
    case 'clone':
      return [message.url, message.folder, message.name].every(isString);
    case 'setColumnWidths':
      return isColumnWidths(message.widths);
    case 'setCollapseMerges':
      return isBoolean(message.collapse);
    case 'setShowEntireFile':
    case 'setShowAllFiles':
      return isBoolean(message.show);
    case 'setIgnoreWhitespace':
      return isBoolean(message.ignore);
    case 'setAutoFetch':
      return isBoolean(message.on);
    case 'setDiffLayout':
      return diffLayouts.includes(message.layout);
    default:
      return isString(message.root) && wellFormedInTab(message);
  }
}

function wellFormedInTab(message: TabMessage): boolean {
  switch (message.type) {
    case 'showUpstream':
    case 'showParent':
    case 'revealSelection':
    case 'fetch':
    case 'refresh':
    case 'pull':
    case 'push':
    case 'stopCommitSearch':
      return true;
    case 'setBookmarks':
      return (
        Array.isArray(message.bookmarks) &&
        message.bookmarks.length <= maxBookmarks &&
        message.bookmarks.every(
          (bookmark) =>
            isBookmark(bookmark) && bookmark.name.length <= maxBookmarkName,
        )
      );
    case 'setSolo':
      return isBoolean(message.solo);
    case 'loadTree':
    case 'jump':
    case 'toggleMerge':
      return isString(message.hash);
    case 'pushTag':
    case 'pullBranch':
    case 'pushBranch':
      return isString(message.name);
    case 'lookupHash':
      return isString(message.query);
    case 'searchCommits':
      return (
        isString(message.query) &&
        isSearchOptions(message.options) &&
        isOptional(
          message.limit,
          (limit) => typeof limit === 'number' && isWhole(limit, 1, mostFound),
        )
      );
    case 'checkout':
      return isCheckoutTarget(message.target);
    case 'viewFile':
      return (
        isPathAsked(message.path) &&
        isOptional(message.blob, isString) &&
        isOptional(message.rev, isFileRev)
      );
    case 'loadFileDiff':
      return (
        isString(message.hash) &&
        isPathAsked(message.path) &&
        Number.isFinite(message.diff)
      );
    case 'loadTexts':
      return (
        isString(message.hash) &&
        Number.isFinite(message.diff) &&
        areTextRequests(message.texts)
      );
    case 'prefetchDiff':
      return isString(message.hash);
    case 'prefetchTexts':
      return isString(message.hash) && areTextRequests(message.texts);
    case 'navigate':
      return (
        (message.direction === 'back' || message.direction === 'forward') &&
        isWhole(message.steps, 1, maxSteps)
      );
    case 'loadCommits':
      return (
        Number.isInteger(message.generation) &&
        isWhole(message.start, 0, Number.MAX_SAFE_INTEGER) &&
        isWhole(message.count, 1, maxCommitsAsked)
      );
    case 'scrolled':
      return (
        isString(message.hash) &&
        Number.isFinite(message.offset) &&
        Number.isFinite(message.report)
      );
    case 'selectCommit':
      return (
        isOptional(message.hash, isString) &&
        isOptional(message.replace, isBoolean) &&
        isOptional(message.selection, Number.isFinite)
      );
    case 'selectFile':
      return (
        isString(message.hash) &&
        isOptional(message.path, isPathAsked) &&
        isOptional(
          message.area,
          (area) => area === 'staged' || area === 'unstaged',
        )
      );
    default: {
      message satisfies never;
      return false;
    }
  }
}
