import * as path from 'node:path';
import { fsPromises } from '../../../lib/main/files';
import { maxCommitMessage, type CommitDetails } from '../shared/protocol';
import { headCommit } from './commitLookup';
import { readRegularFile } from './files';
import { readInProgressInDir } from './inProgressOps';
import { runGit } from './run';
import { splitNul } from './splitNul';

const maxPrefillBytes = maxCommitMessage * 4;

export interface CreateCommitAsk {
  readonly message: string;
  readonly amend: boolean;
  readonly noVerify: boolean;
}

function hasFile(file: string): Promise<boolean> {
  return fsPromises.stat(file).then(
    (stats) => stats.isFile(),
    () => false,
  );
}

async function readOptional(file: string): Promise<string | undefined> {
  const bytes = await readRegularFile(file, maxPrefillBytes);
  return bytes?.toString('utf8');
}

function cleanPrefill(raw: string | undefined): string | undefined {
  if (raw === undefined) {
    return undefined;
  }
  const kept = raw
    .replace(/\r\n/g, '\n')
    .split('\n')
    .filter((line) => !line.startsWith('#'))
    .join('\n')
    .trim();
  return kept === '' ? undefined : kept;
}

export async function readCommitDetails(
  gitPath: string,
  root: string,
): Promise<CommitDetails> {
  const [
    gitDirRaw,
    branchRaw,
    head,
    stagedOutput,
    unmergedOutput,
    templateRaw,
  ] = await Promise.all([
    runGit(gitPath, root, ['rev-parse', '--path-format=absolute', '--git-dir']),
    runGit(gitPath, root, ['symbolic-ref', '--short', '-q', 'HEAD'], {
      okExitCodes: [0, 1],
    }),
    headCommit(gitPath, root),
    runGit(gitPath, root, ['diff', '--cached', '--name-only', '-z']),
    runGit(gitPath, root, ['ls-files', '-u', '-z']),
    runGit(gitPath, root, ['config', '--path', '--get', 'commit.template'], {
      okExitCodes: [0, 1],
    }).catch(() => ''),
  ]);
  const gitDir = gitDirRaw.trim();
  const branch = branchRaw.trim() || undefined;
  const templatePath = templateRaw.trim();

  const [
    merging,
    inProgress,
    cherryPicking,
    reverting,
    squashRaw,
    templateText,
    headRaw,
  ] = await Promise.all([
    hasFile(path.join(gitDir, 'MERGE_HEAD')),
    readInProgressInDir(gitDir),
    hasFile(path.join(gitDir, 'CHERRY_PICK_HEAD')),
    hasFile(path.join(gitDir, 'REVERT_HEAD')),
    readOptional(path.join(gitDir, 'SQUASH_MSG')),
    templatePath === ''
      ? Promise.resolve(undefined)
      : readOptional(path.resolve(root, templatePath)),
    head === undefined
      ? Promise.resolve(undefined)
      : runGit(gitPath, root, ['log', '-1', '--format=%B', 'HEAD']),
  ]);

  const mergeRaw =
    merging || cherryPicking || reverting
      ? await readOptional(path.join(gitDir, 'MERGE_MSG'))
      : undefined;

  const prefillMessage =
    cleanPrefill(mergeRaw) ??
    cleanPrefill(squashRaw) ??
    cleanPrefill(templateText);
  const headMessage =
    headRaw === undefined
      ? undefined
      : headRaw.replace(/\r\n/g, '\n').replace(/\n+$/, '');

  return {
    branch,
    headCommit: head,
    headMessage,
    prefillMessage,
    merging,
    ...(inProgress === 'rebase' && { rebasing: true }),
    stagedCount: splitNul(stagedOutput).filter(Boolean).length,
    hasConflicts: unmergedOutput !== '',
  };
}

export async function createCommit(
  gitPath: string,
  root: string,
  { message, amend, noVerify }: CreateCommitAsk,
): Promise<void> {
  await runGit(
    gitPath,
    root,
    [
      'commit',
      '--file=-',
      ...(amend ? ['--amend'] : []),
      ...(noVerify ? ['--no-verify'] : []),
    ],
    {
      input: message,
      runsUserCode: true,
      writes: true,
      writesRefs: true,
      includeStdoutOnError: true,
    },
  );
}
