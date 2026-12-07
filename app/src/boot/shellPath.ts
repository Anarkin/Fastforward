import {
  type ChildProcess,
  type SpawnOptionsWithStdioTuple,
  type StdioNull,
  type StdioPipe,
  spawn,
} from 'node:child_process';
import * as path from 'node:path';
import type { EventEmitter } from 'node:events';
import { brand } from '../lib/shared/brand';
import { realTimer, type Timer } from '../lib/main/timer';

const marker = `__${brand.envPrefix}ENV__`;

const carried = [
  'PATH',
  'SSH_AUTH_SOCK',
  'SSH_ASKPASS',
  'GIT_SSH',
  'GIT_SSH_COMMAND',
  'GIT_SSH_VARIANT',
  'GIT_ASKPASS',
  'GIT_CONFIG_GLOBAL',
  'XDG_CONFIG_HOME',
  'GNUPGHOME',
  'HTTP_PROXY',
  'HTTPS_PROXY',
  'ALL_PROXY',
  'NO_PROXY',
  'http_proxy',
  'https_proxy',
  'all_proxy',
  'no_proxy',
];

export type ShellEnv = Readonly<Record<string, string>>;

export async function withLoginShellEnv(
  platform: NodeJS.Platform,
  env: NodeJS.ProcessEnv,
  readLoginShellEnv: typeof loginShellEnv = loginShellEnv,
): Promise<void> {
  if (platform === 'win32') {
    return;
  }
  const { PATH, ...rest } = (await readLoginShellEnv(env)) ?? {};
  Object.assign(env, rest);
  env.PATH = mergePaths(PATH, env.PATH, ':');
}

export function loginShellCommand(shellPath: string): {
  readonly file: string;
  readonly args: readonly string[];
} {
  const file = shellPath || '/bin/sh';
  const name = path.posix.basename(file).toLowerCase();
  if (name === 'fish') {
    const vars = carried.join(' ');
    const script = [
      `printf '%s\\0' '${marker}'`,
      `for v in ${vars}; if set -q $v; printf '%s=%s\\0' $v (string join : -- $$v); end; end`,
      `printf '%s\\0' '${marker}'`,
    ].join('; ');
    return { file, args: ['-ilc', script] };
  }
  if (name === 'csh' || name === 'tcsh') {
    const lines = [
      `printf '%s\\0' '${marker}'`,
      ...carried.flatMap((variable) => [
        `if ($?${variable}) then`,
        `  printf '${variable}=%s\\0' $${variable}:q`,
        'endif',
      ]),
      `printf '%s\\0' '${marker}'`,
    ];
    return { file, args: ['-ic', lines.join('\n')] };
  }
  const printed = [
    marker,
    ...carried.map((variable) => `${variable}=\${${variable}-}`),
    marker,
  ]
    .map((value) => `"${value}"`)
    .join(' ');
  return { file, args: ['-ilc', `printf '%s\\0' ${printed}`] };
}

export async function loginShellEnv(
  env: NodeJS.ProcessEnv = process.env,
  timer: Timer = realTimer,
): Promise<ShellEnv | undefined> {
  const { file, args } = loginShellCommand(env.SHELL || '/bin/sh');
  const shell = spawn(file, args, loginShellOptions(env));
  shell.unref();
  return envFromShell(shell, timer);
}

export function loginShellOptions(
  env: NodeJS.ProcessEnv,
): SpawnOptionsWithStdioTuple<StdioNull, StdioPipe, StdioNull> {
  return { env, stdio: ['ignore', 'pipe', 'ignore'], detached: true };
}

type Shell = Pick<ChildProcess, 'stdout' | 'kill' | 'pid'> & {
  readonly unref?: () => unknown;
} & EventEmitter;

type GroupKill = (pid: number, signal: NodeJS.Signals) => void;

const killGroup: GroupKill = (pid, signal) => process.kill(-pid, signal);

function killedGroup(shell: Shell, kill: GroupKill): boolean {
  if (shell.pid === undefined) {
    return false;
  }
  try {
    kill(shell.pid, 'SIGKILL');
    return true;
  } catch {
    return false;
  }
}

export function envFromShell(
  shell: Shell,
  timer: Timer = realTimer,
  kill: GroupKill = killGroup,
): Promise<ShellEnv | undefined> {
  shell.unref?.();
  return new Promise((resolve) => {
    let output = '';
    const finish = (found: ShellEnv | undefined) => {
      cancel();
      shell.stdout?.destroy();
      resolve(found);
    };
    const cancel = timer(() => {
      if (!killedGroup(shell, kill)) {
        shell.kill('SIGKILL');
      }
      finish(undefined);
    }, 5000);
    shell.on('error', () => finish(undefined));
    shell.on('close', () => finish(undefined));
    shell.stdout?.setEncoding('utf8').on('data', (chunk: string) => {
      output += chunk;
      const found = envFromOutput(output);
      if (found !== undefined) {
        finish(found);
      }
    });
  });
}

export function envFromOutput(output: string): ShellEnv | undefined {
  const opening = `${marker}\0`;
  const start = output.indexOf(opening);
  const end = output.indexOf(`\0${marker}\0`, start + opening.length - 1);
  if (start === -1 || end === -1) {
    return undefined;
  }
  return Object.fromEntries(
    output
      .slice(start + opening.length, end)
      .split('\0')
      .map((entry): readonly [string, string] => {
        const equals = entry.indexOf('=');
        return [entry.slice(0, equals), entry.slice(equals + 1)];
      })
      .filter(([name, value]) => carried.includes(name) && value !== ''),
  );
}

export function mergePaths(
  first: string | undefined,
  second: string | undefined,
  delimiter: string,
): string {
  const folders = [
    ...(first ?? '').split(delimiter),
    ...(second ?? '').split(delimiter),
  ].filter(Boolean);
  return [...new Set(folders)].join(delimiter);
}
