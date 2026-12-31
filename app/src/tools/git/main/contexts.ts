import { sameRoot } from '../../../lib/main/paths';
import { strings } from '../../../lib/shared/strings';
import { sameFolder } from './folders';
import { remoteTagRefs } from './remoteTags';
import { readRefs } from './refReads';
import { repositoryRoot } from './repository';
import type { GitSessions } from './sessions';
import type { GitStorage } from './storage';
import type { Context, ReadRefs, Session, TabWork } from './tabContext';
import { newTabState } from './tabState';
import { keep } from './tabReplay';
import { UntrackedPatches } from './workingTreePatch';

const maxKeptUntrackedChars = 32_000_000;

export class Contexts {
  private readonly refsReads = new WeakMap<TabWork, number>();

  constructor(
    private readonly gitPath: () => string,
    private readonly storage: GitStorage,
    private readonly tabStates: Map<string, TabWork>,
    private readonly sessions: GitSessions,
  ) {}

  tabState(root: string): TabWork {
    let tab = this.tabStates.get(root);
    if (!tab) {
      const saved = this.storage.selectionOf(root);
      tab = {
        ...newTabState(),
        hash: saved?.hash,
        path: saved?.path,
        area: saved?.area,
        preloading: undefined,
        loadingHistory: undefined,
        readingHistory: undefined,
        refreshing: false,
        refreshError: undefined,
        isRepository: undefined,
        refused: false,
        selection: undefined,
        running: {
          fetching: 0,
          pulling: 0,
          pushing: 0,
          applyingSolo: 0,
          committing: 0,
          operating: 0,
        },
        runningOn: {
          pushingTag: new Map(),
          pullingBranch: new Map(),
          pushingBranch: new Map(),
          deletingRemote: new Map(),
        },
        filesOwed: false,
        diffOwed: false,
        loadingFiles: new AbortController(),
        loadingDiff: new AbortController(),
        loadingSelection: new AbortController(),
        prefetching: undefined,
        closed: new AbortController(),
        untrackedPatches: new UntrackedPatches(maxKeptUntrackedChars),
        indexPaths: undefined,
        indexScan: 0,
        indexScanApplied: 0,
        untrackedPaths: undefined,
        untrackedScan: 0,
        untrackedScanApplied: 0,
      };
      this.tabStates.set(root, tab);
    }
    return tab;
  }

  async refsOf(context: Context): Promise<ReadRefs> {
    const read = (this.refsReads.get(context.tab) ?? 0) + 1;
    this.refsReads.set(context.tab, read);
    const refs = await readRefs(context.gitPath, context.root);
    return {
      ...refs,
      read,
      refs: [
        ...refs.refs,
        ...remoteTagRefs(
          this.storage.remoteTags.remoteTagsOf(context.repository),
          refs.remotes,
        ),
      ],
    };
  }

  async context(
    session: Session,
    root = this.sessions.activeWorktreeIn(session),
    live = true,
  ): Promise<Context | undefined> {
    if (!root) {
      return undefined;
    }
    const tab = this.tabState(root);
    if (!tab.isRepository) {
      const found = await repositoryRoot(this.gitPath(), root);
      tab.isRepository =
        found !== undefined &&
        (sameRoot(found, root) || (await sameFolder(found, root)));
    }
    if (!tab.isRepository) {
      if (live && this.sessions.isActiveIn(session, root)) {
        tab.refreshError = strings.messages.notRepository(root);
        session.post({ type: 'error', message: tab.refreshError });
      }
      return undefined;
    }
    return {
      gitPath: this.gitPath(),
      root,
      repository: this.sessions.repositoryOf(root),
      tab,
      session: live ? session : undefined,
      post: (message) => {
        if (message.type !== 'notice') {
          keep(tab.shown, message);
        }
        if (this.tabStates.get(root) !== tab) {
          return;
        }
        const shownIn = this.sessions.isActiveIn(session, root)
          ? session
          : this.sessions.sessionShowing(root);
        if (shownIn !== undefined) {
          this.sessions.postToPage(shownIn, message);
        }
      },
    };
  }
}
