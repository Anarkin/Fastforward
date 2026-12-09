import { aheadBehind, readUpstream } from './branches';
import { readPushTarget } from './pushTarget';
import { gitErrorText } from '../../../lib/main/errorText';
import { isFullHash } from '../../../lib/shared/hashes';
import { listRemotes, readHead } from './refReads';
import { pushRef, type PushForce } from './transfers';
import { strings } from '../../../lib/shared/strings';
import type { Log } from '../../../lib/main/log';
import type { PushMode } from '../shared/protocol';
import {
  foundUpstream,
  reportFailure,
  say,
  type Notify,
  type RepositoryAt,
} from './operations';

export type Pushed = 'pushed' | 'rejected' | 'unchanged';

export interface PushOptions {
  readonly branchNamed?: string | undefined;
  readonly mode?: PushMode | undefined;
  readonly expectedCommit?: string | undefined;
  readonly remote?: string | undefined;
}

const remoteMovedOn =
  /\[rejected\][^\n]*\((fetch first|non-fast-forward|stale info)\)/;

export async function pushToUpstream(
  log: Log,
  notify: Notify,
  { gitPath, root }: RepositoryAt,
  stop: AbortSignal,
  options: PushOptions = {},
): Promise<Pushed> {
  const {
    branchNamed,
    mode = 'normal',
    expectedCommit,
    remote: chosenRemote,
  } = options;
  try {
    const target = await readPushTarget(gitPath, root, branchNamed);
    if (target.kind === 'none') {
      return await publish(
        log,
        notify,
        { gitPath, root },
        target.branch,
        stop,
        chosenRemote,
      );
    }
    if (target.kind === 'gone' && chosenRemote !== undefined) {
      return await publish(
        log,
        notify,
        { gitPath, root },
        target.branch,
        stop,
        chosenRemote,
      );
    }
    if (target.kind === 'detached' || target.kind === 'gone') {
      foundUpstream(notify, target);
      return 'unchanged';
    }
    if (target.kind === 'local') {
      notify(
        'info',
        strings.messages.localUpstream(target.branch, target.name),
      );
      return 'unchanged';
    }
    if (target.kind === 'refused') {
      notify(
        'info',
        target.why === 'otherName'
          ? strings.messages.upstreamOtherName(target.branch, target.name)
          : strings.messages.pushesNothing(target.branch),
      );
      return 'unchanged';
    }
    const { branch, name, commit, remote, remoteRef } = target;
    if (commit !== undefined) {
      const { ahead, behind } = await aheadBehind(
        gitPath,
        root,
        `refs/heads/${branch}`,
        commit,
      );
      if (mode === 'normal') {
        if (ahead === 0) {
          say(
            log,
            notify,
            behind === 0
              ? strings.messages.upToDateWith(branch, name)
              : strings.messages.behind(branch, name),
          );
          return 'unchanged';
        }
        if (behind > 0) {
          say(log, notify, strings.messages.cannotPushDiverged(branch, name));
          return 'unchanged';
        }
      } else if (
        ahead === 0 &&
        behind === 0 &&
        (expectedCommit === undefined || expectedCommit === commit)
      ) {
        say(log, notify, strings.messages.upToDateWith(branch, name));
        return 'unchanged';
      }
    }
    let force: PushForce | undefined;
    if (mode === 'force-with-lease') {
      const pinned =
        expectedCommit !== undefined
          ? isFullHash(expectedCommit)
            ? expectedCommit
            : undefined
          : commit;
      if (pinned === undefined) {
        notify('info', strings.messages.noExpectedCommit(branch, name));
        return 'unchanged';
      }
      force = { kind: 'lease', ref: remoteRef, expected: pinned };
    } else if (mode === 'force') {
      force = { kind: 'force' };
    }
    try {
      await pushRef(gitPath, root, remote, `refs/heads/${branch}`, remoteRef, {
        ...(force !== undefined && { force }),
        stop,
      });
    } catch (error) {
      if (remoteMovedOn.test(gitErrorText(error))) {
        say(log, notify, strings.messages.remoteMovedOn(branch, name));
        return 'rejected';
      }
      throw error;
    }
    say(
      log,
      notify,
      mode === 'normal'
        ? strings.messages.pushed(branch, name)
        : strings.messages.forcePushed(branch, name),
    );
    return 'pushed';
  } catch (error) {
    reportFailure(
      log,
      notify,
      strings.log.pushFailed,
      strings.messages.couldNotPush,
      error,
    );
    return 'unchanged';
  }
}

async function publish(
  log: Log,
  notify: Notify,
  { gitPath, root }: RepositoryAt,
  branch: string,
  stop: AbortSignal,
  chosenRemote?: string,
): Promise<Pushed> {
  const remotes = await listRemotes(gitPath, root);
  let remote: string | undefined;
  if (chosenRemote !== undefined) {
    if (!remotes.includes(chosenRemote)) {
      notify('info', strings.messages.noMatchingRemote(chosenRemote));
      return 'unchanged';
    }
    remote = chosenRemote;
  } else {
    if (remotes.length !== 1) {
      notify(
        'info',
        remotes.length === 0
          ? strings.messages.noRemote(branch)
          : strings.messages.severalRemotes(branch),
      );
      return 'unchanged';
    }
    remote = remotes[0];
  }
  const publishedAs = `${remote}/${branch}`;
  try {
    await pushRef(
      gitPath,
      root,
      remote,
      `refs/heads/${branch}`,
      `refs/heads/${branch}`,
      {
        publish: true,
        stop,
      },
    );
  } catch (error) {
    if (remoteMovedOn.test(gitErrorText(error))) {
      say(log, notify, strings.messages.remoteMovedOn(branch, publishedAs));
      return 'rejected';
    }
    throw error;
  }
  say(log, notify, strings.messages.published(branch, publishedAs));
  return 'pushed';
}

export async function tagRemoteOf(
  gitPath: string,
  root: string,
  remotes: readonly string[],
): Promise<string | undefined> {
  if (remotes.length <= 1) {
    return remotes[0];
  }
  const upstream = await readUpstream(gitPath, root);
  return upstream.kind === 'found' && upstream.remote !== '.'
    ? upstream.remote
    : undefined;
}

const tagElsewhere = /\[rejected\][^\n]*\(already exists\)/;

export async function pickTagRemote(
  log: Log,
  notify: Notify,
  { gitPath, root }: RepositoryAt,
  tag: string,
  remotes: readonly string[],
): Promise<string | undefined> {
  try {
    const remote = await tagRemoteOf(gitPath, root, remotes);
    if (remote === undefined) {
      const head = await readHead(gitPath, root);
      notify('info', strings.messages.noTagRemote(tag, head?.name));
    }
    return remote;
  } catch (error) {
    reportFailure(
      log,
      notify,
      strings.log.pushFailed,
      strings.messages.couldNotPush,
      error,
    );
    return undefined;
  }
}

export async function pushTag(
  log: Log,
  notify: Notify,
  { gitPath, root }: RepositoryAt,
  tag: string,
  remote: string,
  stop: AbortSignal,
): Promise<string | undefined> {
  try {
    const ref = `refs/tags/${tag}`;
    try {
      await pushRef(gitPath, root, remote, ref, ref, { stop });
    } catch (error) {
      if (tagElsewhere.test(gitErrorText(error))) {
        say(log, notify, strings.messages.tagElsewhere(tag, remote));
        return undefined;
      }
      throw error;
    }
    say(log, notify, strings.messages.pushedTag(tag, remote));
    return remote;
  } catch (error) {
    reportFailure(
      log,
      notify,
      strings.log.pushFailed,
      strings.messages.couldNotPush,
      error,
    );
    return undefined;
  }
}
