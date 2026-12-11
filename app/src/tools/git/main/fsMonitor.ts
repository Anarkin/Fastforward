import { gitProcessOptions } from './gitCommand';
import {
  gitCommand,
  gitEnv,
  gitGuards,
  withEnvOverrides,
} from '../../../lib/main/gitCommand';
import { spawnGit, type GitChild } from './spawnedGit';
import { keptRunning, stopGit } from './gitProcesses';
import { timedGit } from './slowGit';
import { strings } from '../../../lib/shared/strings';

const monitors = new Map<string, Promise<string[]>>();

const monitorReadTime = 10_000;

export function monitorArgs(
  gitPath: string,
  cwd: string,
  wait = monitorReadTime,
): Promise<string[]> {
  const key = monitorKey(gitPath, cwd);
  const known = monitors.get(key);
  if (known !== undefined) {
    return known;
  }
  const { command, env } = gitCommand(gitPath);
  const read = timedGit(
    answerOf(
      keptRunning(
        spawnGit(
          command,
          [...gitGuards, 'config', '--type=bool', '--get', 'core.fsmonitor'],
          {
            cwd,
            env: withEnvOverrides(gitEnv(), env),
            detached: gitProcessOptions().detached,
          },
        ),
      ),
      wait,
    ),
    (milliseconds, ended) =>
      strings.log.slowGitConfig(cwd, milliseconds, ended),
  );
  const args = read.then((answer) => {
    if (answer === undefined && monitors.get(key) === args) {
      monitors.delete(key);
    }
    return [
      '-c',
      `core.fsmonitor=${answer?.code === 0 && answer.printed.trim() === 'true'}`,
    ];
  });
  monitors.set(key, args);
  return args;
}

function monitorKey(gitPath: string, cwd: string): string {
  return `${gitPath}\0${cwd}`;
}

export function forgetMonitor(cwd: string): void {
  for (const key of monitors.keys()) {
    if (key.endsWith(monitorKey('', cwd))) {
      monitors.delete(key);
    }
  }
}

const mostGitExitCode = 255;

function answerOf(
  child: GitChild,
  wait: number,
): Promise<{ readonly code: number; readonly printed: string } | undefined> {
  const chunks: Buffer[] = [];
  child.stdout.on('data', (chunk: Buffer) => chunks.push(chunk));
  child.stderr.resume();
  child.stdin.end();
  return new Promise((resolve) => {
    const late = setTimeout(() => {
      void stopGit(child);
      resolve(undefined);
    }, wait);
    late.unref?.();
    child.on('error', () => {
      clearTimeout(late);
      resolve(undefined);
    });
    child.on('close', (code) => {
      clearTimeout(late);
      resolve(
        code === null || code > mostGitExitCode
          ? undefined
          : { code, printed: Buffer.concat(chunks).toString('utf8') },
      );
    });
  });
}
