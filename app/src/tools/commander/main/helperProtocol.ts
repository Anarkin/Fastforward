import { brand } from '../../../lib/shared/brand';
import * as os from 'node:os';
import * as path from 'node:path';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

const pipeSwitch = '--commander-helper';
const tokenSwitch = '--commander-token';

const escapedSlug = brand.slug.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const windowsPipePattern = new RegExp(
  `^\\\\\\\\\\.\\\\pipe\\\\${escapedSlug}-helper-[0-9a-f]{16}$`,
);
const posixSocketPattern = /\/helper-[0-9a-f]{16}\.sock$/;
const controlChars = /[\0\r\n]/;
const tokenPattern = /^[0-9a-f]{64}$/;
const noncePattern = /^[0-9a-f]{64}$/;

export const authenticateWithin = 10_000;

export interface HelperAddress {
  readonly pipe: string;
  readonly token: string;
}

export function validHelperPipe(
  pipe: string,
  platform: NodeJS.Platform = process.platform,
): boolean {
  return platform === 'win32'
    ? windowsPipePattern.test(pipe)
    : path.posix.isAbsolute(pipe) &&
        posixSocketPattern.test(pipe) &&
        !pipe.split('/').includes('..') &&
        !controlChars.test(pipe);
}

export function validHelperToken(token: string): boolean {
  return tokenPattern.test(token);
}

export function newNonce(): string {
  return randomBytes(32).toString('hex');
}

export function validNonce(value: unknown): value is string {
  return typeof value === 'string' && noncePattern.test(value);
}

export function authProof(
  token: string,
  role: 'server' | 'client',
  nonce: string,
): string {
  return createHmac('sha256', token).update(`${role}:${nonce}`).digest('hex');
}

export function sameSecret(given: unknown, expected: string): boolean {
  if (typeof given !== 'string') {
    return false;
  }
  const actual = Buffer.from(given, 'utf8');
  const target = Buffer.from(expected, 'utf8');
  return actual.length === target.length && timingSafeEqual(actual, target);
}

export function newHelperAddress(
  platform: NodeJS.Platform,
  temp = os.tmpdir(),
): HelperAddress {
  const name = randomBytes(8).toString('hex');
  return {
    pipe:
      platform === 'win32'
        ? `\\\\.\\pipe\\${brand.slug}-helper-${name}`
        : path.posix.join(temp, `helper-${name}.sock`),
    token: randomBytes(32).toString('hex'),
  };
}

export function helperArguments({ pipe, token }: HelperAddress): string[] {
  return [`${pipeSwitch}=${pipe}`, `${tokenSwitch}=${token}`];
}

export function helperOf(
  argv: readonly string[],
  platform: NodeJS.Platform = process.platform,
): HelperAddress | undefined {
  const args = argv.slice(1);
  const stop = args.indexOf('--');
  const switches = stop === -1 ? args : args.slice(0, stop);
  const value = (name: string) =>
    switches
      .find((argument) => argument.startsWith(`${name}=`))
      ?.slice(name.length + 1);
  const pipe = value(pipeSwitch);
  const token = value(tokenSwitch);
  return pipe !== undefined &&
    token !== undefined &&
    validHelperPipe(pipe, platform) &&
    validHelperToken(token)
    ? { pipe, token }
    : undefined;
}

export type Request =
  | { readonly id: number; readonly folder: string; readonly watch?: true }
  | { readonly id: number; readonly unwatch: true };

export interface HelperError {
  readonly code?: string;
  readonly message: string;
}

export interface LineSocket {
  readonly destroyed: boolean;
  setEncoding(encoding: BufferEncoding): unknown;
  on(event: 'data', listener: (chunk: string) => void): unknown;
  off(event: 'data', listener: (chunk: string) => void): unknown;
  destroy(): unknown;
}

export interface HelperSocket extends LineSocket {
  write(chunk: string): unknown;
  on(event: 'data', listener: (chunk: string) => void): unknown;
  on(event: 'close', listener: () => void): unknown;
  on(event: 'error', listener: (error: Error) => void): unknown;
}

export function lines(
  socket: LineSocket,
  onLine: (value: unknown) => void,
  longest = Infinity,
): () => void {
  let buffered = '';
  let stopped = false;
  socket.setEncoding('utf8');
  const onData = (chunk: string) => {
    if (stopped || socket.destroyed) {
      return;
    }
    buffered += chunk;
    for (
      let end = buffered.indexOf('\n');
      end !== -1;
      end = buffered.indexOf('\n')
    ) {
      if (end > longest) {
        buffered = '';
        socket.destroy();
        return;
      }
      const line = buffered.slice(0, end);
      buffered = buffered.slice(end + 1);
      try {
        onLine(JSON.parse(line));
      } catch {
        buffered = '';
        socket.destroy();
        return;
      }
      if (stopped || socket.destroyed) {
        return;
      }
    }
    if (buffered.length > longest) {
      buffered = '';
      socket.destroy();
    }
  };
  socket.on('data', onData);
  return () => {
    stopped = true;
    buffered = '';
    socket.off('data', onData);
  };
}

export function send(
  socket: { write(chunk: string): unknown },
  value: unknown,
): void {
  socket.write(`${JSON.stringify(value)}\n`);
}
