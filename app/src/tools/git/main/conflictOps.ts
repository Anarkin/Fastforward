import type { ConflictSide } from '../shared/protocol';
import { repositoryFile } from './files';
import { lstatFollowingNoLink } from './fileStats';
import { runGit } from './run';
import { splitNul } from './splitNul';

const conflictEnv: NodeJS.ProcessEnv = {
  GIT_LITERAL_PATHSPECS: '1',
  LANGUAGE: 'C',
};

const gitlinkMode = '160000';

interface UnmergedState {
  readonly stages: Set<string>;
  readonly submodule: boolean;
}

function unmergedStateForPath(output: string, filePath: string): UnmergedState {
  const stages = new Set<string>();
  let submodule = false;
  for (const entry of splitNul(output)) {
    const tab = entry.indexOf('\t');
    if (tab === -1) {
      continue;
    }
    const pathPart = entry.slice(tab + 1);
    if (pathPart !== filePath) {
      continue;
    }
    const [mode, , stage] = entry.slice(0, tab).split(' ');
    if (mode === gitlinkMode) {
      submodule = true;
    }
    if (stage !== undefined) {
      stages.add(stage);
    }
  }
  return { stages, submodule };
}

export async function resolveConflictedFile(
  gitPath: string,
  root: string,
  filePath: string,
  side: ConflictSide,
): Promise<'resolved' | 'notConflicted' | 'submodule'> {
  const fullPath = repositoryFile(root, filePath);
  const output = await runGit(
    gitPath,
    root,
    ['ls-files', '-u', '-z', '--', filePath],
    { env: conflictEnv },
  );
  const { stages, submodule } = unmergedStateForPath(output, filePath);
  if (stages.size === 0) {
    return 'notConflicted';
  }
  if (submodule) {
    return 'submodule';
  }
  const wantedStage = side === 'ours' ? '2' : '3';
  if (stages.has(wantedStage)) {
    await runGit(gitPath, root, ['checkout', `--${side}`, '--', filePath], {
      runsUserCode: true,
      writes: true,
      env: conflictEnv,
      includeStdoutOnError: true,
    });
    await runGit(gitPath, root, ['add', '--', filePath], {
      runsUserCode: true,
      writes: true,
      env: conflictEnv,
      includeStdoutOnError: true,
    });
  } else {
    const stats = await lstatFollowingNoLink(root, fullPath).catch(
      () => undefined,
    );
    if (stats === undefined || stats.isDirectory()) {
      await runGit(
        gitPath,
        root,
        ['update-index', '--force-remove', '--', filePath],
        {
          writes: true,
          env: conflictEnv,
          includeStdoutOnError: true,
        },
      );
    } else {
      await runGit(gitPath, root, ['rm', '-f', '--', filePath], {
        runsUserCode: true,
        writes: true,
        env: conflictEnv,
        includeStdoutOnError: true,
      });
    }
  }
  return 'resolved';
}
