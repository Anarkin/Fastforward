import type { Readable } from 'node:stream';
import { plainOf } from '../../../lib/shared/sentences';
import { strings } from '../../../lib/shared/strings';
import { withoutCredentials } from './credentials';
import { monitorArgs } from './fsMonitor';
import { hasDotGit } from './gitDir';
import { gitProcessOptions, userCodeEnv } from './gitCommand';
import {
  gitCommand,
  gitEnv,
  gitGuards,
  withEnvOverrides,
} from '../../../lib/main/gitCommand';
import {
  keptRunning,
  stopEveryGit,
  stopGit,
  stopping,
  writingRefs,
} from './gitProcesses';
import { RunningGits } from './runningGit';
import { spawnGit, type GitChild } from './spawnedGit';

const gitConfigArgs = [
  '-c',
  'core.quotePath=false',
  '-c',
  'color.ui=false',
  '-c',
  'log.showSignature=false',
  '-c',
  'diff.suppressBlankEmpty=false',
  '-c',
  'log.showRoot=true',
  '-c',
  'diff.submodule=short',
  '-c',
  'i18n.logOutputEncoding=UTF-8',
  '-c',
  'diff.autoRefreshIndex=false',
  '-c',
  'diff.context=3',
  '-c',
  'diff.interHunkContext=0',
  '-c',
  'diff.indentHeuristic=true',
  '-c',
  'core.disambiguate=none',
  '-c',
  'core.sshCommand=false',
  '-c',
  'credential.helper=',
];

export interface OutputControl {
  readonly pause: () => void;
  readonly resume: () => void;
}

interface RunOptions {
  readonly okExitCodes?: readonly number[];
  readonly input?: string | Buffer;
  readonly pathspecMagic?: boolean;
  readonly signal?: AbortSignal | undefined;
  readonly env?: NodeJS.ProcessEnv;
  readonly runsUserCode?: boolean;
  readonly readsNoRepository?: boolean;
  readonly writes?: boolean;
  readonly writesRefs?: boolean;
  readonly onOutput?: (chunk: Buffer, control: OutputControl) => void;
  readonly onErrorOutput?: (chunk: Buffer) => void;
  readonly onRetry?: () => void;
  readonly onActivity?: () => void;
  readonly progress?: boolean;
  readonly includeStdoutOnError?: boolean;
  readonly unbounded?: boolean;
  readonly maxOutput?: number;
}

export const maxGitOutput = 256 * 1024 * 1024;

const progressLine = /\d+% \(\d+\/\d+\)|^(remote: )?[^:]+: \d+, [^,]+\.$/;

function withoutProgress(said: string): string {
  return said
    .split(/\r?\n/)
    .map((line) => line.slice(line.lastIndexOf('\r') + 1).trimEnd())
    .filter((line) => !progressLine.test(line))
    .join('\n')
    .trim();
}

export async function runGit(
  gitPath: string,
  cwd: string,
  args: readonly string[],
  options: RunOptions = {},
): Promise<string> {
  return (await runGitBytes(gitPath, cwd, args, options)).toString('utf8');
}

let stopEpoch = 0;
let stoppingAll = 0;

function hasExplicitGitDir(args: readonly string[]): boolean {
  const first = args[0];
  return (
    first !== undefined &&
    (first === '--git-dir' || first.startsWith('--git-dir='))
  );
}

export async function runGitBytes(
  gitPath: string,
  cwd: string,
  args: readonly string[],
  options: RunOptions = {},
): Promise<Buffer> {
  options.signal?.throwIfAborted();
  if (stoppingAll > 0) {
    throw new Error(strings.errors.runningGitEnded);
  }
  const epoch = stopEpoch;
  if (
    (options.writes === true || options.writesRefs === true) &&
    !options.readsNoRepository &&
    !hasExplicitGitDir(args) &&
    !(await hasDotGit(cwd))
  ) {
    throw new Error(plainOf(strings.messages.notRepository(cwd)));
  }
  const monitor = options.readsNoRepository
    ? []
    : await monitorArgs(gitPath, cwd);
  for (let attempt = 1; ; attempt++) {
    options.signal?.throwIfAborted();
    if (stopEpoch !== epoch || stoppingAll > 0) {
      throw new Error(strings.errors.runningGitEnded);
    }
    const ran = await runGitOnce(
      gitPath,
      cwd,
      monitor,
      args,
      options,
      attempt < startAttempts,
    );
    if (ran !== ranNothing) {
      return ran;
    }
    options.onRetry?.();
  }
}

export async function startGit(
  gitPath: string,
  cwd: string,
  args: readonly string[],
  signal?: AbortSignal,
): Promise<GitChild> {
  signal?.throwIfAborted();
  if (stoppingAll > 0) {
    throw new Error(strings.errors.runningGitEnded);
  }
  const epoch = stopEpoch;
  const monitor = await monitorArgs(gitPath, cwd);
  signal?.throwIfAborted();
  if (stopEpoch !== epoch || stoppingAll > 0) {
    throw new Error(strings.errors.runningGitEnded);
  }
  const started = gitCommand(gitPath);
  return keptRunning(
    spawnGit(
      started.command,
      [...gitGuards, ...gitConfigArgs, ...monitor, ...args],
      {
        cwd,
        env: withEnvOverrides(withEnvOverrides(gitEnv(), started.env), {
          GIT_FLUSH: '1',
        }),
        detached: gitProcessOptions().detached,
      },
    ),
  );
}

let keepingGitRunning = () => false;

export function keepGitRunningWhile(enabled: () => boolean): void {
  keepingGitRunning = enabled;
}

export const runningGits = new RunningGits(startGit, () => keepingGitRunning());

const processNotInitialized = 0xc0000142;

const accessViolation = 0xc0000005;

const startAttempts = 3;

const ranNothing = Symbol('ranNothing');

const configNotOpened = /^warning: unable to access '.+': Permission denied$/m;

const configUnread =
  /^fatal: unknown error occurred while reading the configuration files$/m;

function couldNotOpenConfig(said: string): boolean {
  return configNotOpened.test(said) && configUnread.test(said);
}

function runGitOnce(
  gitPath: string,
  cwd: string,
  monitor: readonly string[],
  args: readonly string[],
  {
    okExitCodes = [0],
    input,
    pathspecMagic,
    signal,
    env,
    runsUserCode = false,
    writes = false,
    writesRefs = false,
    onOutput,
    onErrorOutput,
    onActivity,
    progress = false,
    includeStdoutOnError = false,
    unbounded = false,
    maxOutput = maxGitOutput,
  }: RunOptions,
  startsAgain: boolean,
): Promise<Buffer | typeof ranNothing> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason);
      return;
    }
    const started = gitCommand(gitPath);
    const child = keptRunning(
      spawnGit(
        started.command,
        [
          ...gitGuards,
          ...(runsUserCode ? [] : gitConfigArgs),
          ...monitor,
          ...args,
        ],
        {
          cwd,
          env: withEnvOverrides(
            withEnvOverrides(
              runsUserCode ? userCodeEnv() : gitEnv(pathspecMagic),
              started.env,
            ),
            env ?? {},
          ),
          detached: gitProcessOptions().detached,
        },
      ),
      writes ? { cwd, since: Date.now() } : undefined,
    );
    if (writesRefs) {
      writingRefs.set(child, { cwd, since: Date.now(), localRefs: writes });
    }
    const outputControl: OutputControl = {
      pause: () => child.pauseOutput('stdout'),
      resume: () => child.resumeOutput('stdout'),
    };
    const stop = () => void stopGit(child);
    const fail = (reason: unknown) => {
      const stopped = stopping.get(child);
      if (stopped === undefined) {
        reject(reason);
      } else {
        void stopped.then(() => reject(reason));
      }
    };
    let tooLarge = false;
    let printed = false;
    let printedOutput = false;
    const collect = (
      stream: Readable,
      take?: (chunk: Buffer) => void,
      peek?: (chunk: Buffer) => void,
    ) => {
      const chunks: Buffer[] = [];
      let size = 0;
      stream.on('data', (chunk: Buffer) => {
        printed = true;
        printedOutput ||= stream === child.stdout;
        onActivity?.();
        peek?.(chunk);
        size += chunk.length;
        if (!unbounded && size > maxOutput) {
          tooLarge = true;
          stop();
        } else if (take) {
          take(chunk);
        } else {
          chunks.push(chunk);
        }
      });
      return chunks;
    };
    const stdout = collect(
      child.stdout,
      onOutput ? (chunk) => onOutput(chunk, outputControl) : undefined,
    );
    const stderr = collect(child.stderr, undefined, onErrorOutput);
    let settled = false;
    const settle = (
      code: number | null,
      stoppedBy: NodeJS.Signals | null,
      error?: Error,
    ) => {
      if (settled) {
        return;
      }
      settled = true;
      writingRefs.delete(child);
      signal?.removeEventListener('abort', stop);
      if (signal?.aborted) {
        fail(signal.reason);
        return;
      }
      const wasStopped = stopping.has(child) || child.wasStopped;
      if (
        !error &&
        !tooLarge &&
        !wasStopped &&
        code !== null &&
        (code === 0 || exitedWith({ code }, okExitCodes))
      ) {
        resolve(Buffer.concat(stdout));
        return;
      }
      if (
        startsAgain &&
        code === processNotInitialized &&
        !printed &&
        !wasStopped
      ) {
        resolve(ranNothing);
        return;
      }
      if (
        startsAgain &&
        code === accessViolation &&
        !runsUserCode &&
        !writes &&
        !writesRefs &&
        !(onOutput && printedOutput) &&
        !wasStopped
      ) {
        resolve(ranNothing);
        return;
      }
      const printedErrors = Buffer.concat(stderr).toString('utf8').trim();
      if (
        startsAgain &&
        !runsUserCode &&
        !printedOutput &&
        !wasStopped &&
        couldNotOpenConfig(printedErrors)
      ) {
        resolve(ranNothing);
        return;
      }
      const printedStdout = includeStdoutOnError
        ? Buffer.concat(stdout).toString('utf8').trim()
        : '';
      const combined =
        printedErrors && printedStdout
          ? `${printedErrors}\n${printedStdout}`
          : printedErrors || printedStdout;
      const said = withoutCredentials(
        progress ? withoutProgress(combined) : combined,
      );
      const stopped = tooLarge || stoppedBy !== null;
      const command = withoutCredentials(args.join(' '));
      const reason = error
        ? strings.errors.gitFailed(command, error.message)
        : tooLarge
          ? strings.errors.gitOutputTooLarge(
              command,
              Math.round(maxOutput / 1024 / 1024),
            )
          : stoppedBy !== null
            ? strings.errors.gitStoppedBy(command, stoppedBy)
            : strings.errors.gitExited(command, code);
      const message = !said
        ? reason
        : stopped
          ? `${reason}\n${said}`
          : strings.errors.gitFailed(command, said);
      fail(
        Object.assign(new Error(message), { stderr: stopped ? message : said }),
      );
    };
    child.on('error', (error) => settle(null, null, error));
    child.on('close', (code, stoppedBy) => settle(code, stoppedBy));
    signal?.addEventListener('abort', stop, { once: true });
    child.stdin.on('error', () => undefined);
    child.stdin.end(input);
  });
}

export async function stopRunningGit(waitTime?: number): Promise<void> {
  stopEpoch += 1;
  stoppingAll += 1;
  try {
    const kept = runningGits.stopAllAndWait();
    const every = stopEveryGit(waitTime);
    await Promise.all([kept, every]);
    await stopEveryGit(waitTime);
  } finally {
    stoppingAll -= 1;
  }
}

export function exitedWith(
  error: { readonly code?: number | string | null },
  okExitCodes: readonly number[],
): boolean {
  return typeof error.code === 'number' && okExitCodes.includes(error.code);
}
