import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import * as path from 'node:path';

export interface SevenZipRun {
  readonly code: number | null;
  readonly output: string;
  readonly errors: string;
}

interface SevenZipOptions {
  readonly signal?: AbortSignal | undefined;
  readonly onOutput?: ((text: string) => void) | undefined;
  readonly input?: string | undefined;
  readonly cwd?: string | undefined;
  readonly pipeInto?: readonly string[] | undefined;
}

export type SevenZip = (
  args: readonly string[],
  options?: SevenZipOptions,
) => Promise<SevenZipRun>;

export function sevenZipProgram(options: {
  readonly packaged: boolean;
  readonly resourcesPath: string;
  readonly appPath: string;
  readonly platform: NodeJS.Platform;
  readonly arch: string;
}): string {
  const folder = options.packaged
    ? path.join(options.resourcesPath, '7zip')
    : path.join(
        options.appPath,
        'build',
        '7zip',
        `${options.platform}-${options.arch}`,
      );
  return path.join(folder, options.platform === 'win32' ? '7z.exe' : '7zz');
}

function decoded(chunks: readonly Buffer[]): string {
  return new TextDecoder().decode(Buffer.concat(chunks));
}

const streamedHeadBytes = 64 * 1024;
const streamedTailBytes = 192 * 1024;
const errorTailBytes = 1024 * 1024;

interface CapturedOutput {
  readonly push: (chunk: Buffer) => void;
  readonly text: () => string;
}

function captureAll(): CapturedOutput {
  const chunks: Buffer[] = [];
  return {
    push: (chunk) => {
      chunks.push(chunk);
    },
    text: () => decoded(chunks),
  };
}

function captureBounded(headMax: number, tailMax: number): CapturedOutput {
  const head: Buffer[] = [];
  let headBytes = 0;
  const tail: Buffer[] = [];
  let tailBytes = 0;
  let dropped = false;
  return {
    push: (chunk) => {
      if (chunk.length === 0) {
        return;
      }
      let rest = chunk;
      if (headBytes < headMax) {
        const take = Math.min(rest.length, headMax - headBytes);
        head.push(take === rest.length ? rest : rest.subarray(0, take));
        headBytes += take;
        if (take === rest.length) {
          return;
        }
        rest = rest.subarray(take);
      }
      if (rest.length >= tailMax) {
        dropped = dropped || tailBytes > 0 || rest.length > tailMax;
        tail.length = 0;
        tail.push(rest.subarray(rest.length - tailMax));
        tailBytes = tailMax;
        return;
      }
      tail.push(rest);
      tailBytes += rest.length;
      while (tailBytes > tailMax && tail.length > 0) {
        dropped = true;
        const first = tail[0];
        if (first === undefined) {
          break;
        }
        const excess = tailBytes - tailMax;
        if (first.length <= excess) {
          tail.shift();
          tailBytes -= first.length;
        } else {
          tail[0] = first.subarray(excess);
          tailBytes -= excess;
        }
      }
    },
    text: () =>
      dropped
        ? decoded([...head, Buffer.from('\n'), ...tail])
        : decoded([...head, ...tail]),
  };
}

function killChild(child: ChildProcessWithoutNullStreams): void {
  if (child.exitCode === null && child.signalCode === null) {
    try {
      child.kill();
    } catch {}
  }
}

function ended(child: ChildProcessWithoutNullStreams): Promise<number | null> {
  return new Promise((resolve, reject) => {
    let failure: unknown;
    child.once('error', (error) => {
      failure = error;
      if (child.pid === undefined) {
        reject(error);
      }
    });
    child.once('close', (code) => {
      if (failure === undefined) {
        resolve(code);
      } else {
        reject(failure);
      }
    });
  });
}

function pipedCode(
  firstCode: number | null,
  lastCode: number | null,
  cutShort: boolean,
): number | null {
  if (cutShort) {
    return lastCode;
  }
  if (firstCode !== 0 && firstCode !== 1) {
    return firstCode;
  }
  return lastCode === 0 ? firstCode : lastCode;
}

export function sevenZipAt(program: string): SevenZip {
  return async (args, { signal, onOutput, input, cwd, pipeInto } = {}) => {
    const started = (each: readonly string[]) =>
      spawn(program, each, {
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true,
        ...(signal !== undefined && { signal }),
        ...(cwd !== undefined && { cwd }),
      });
    const first = started(args);
    const firstDone = ended(first);
    let last: ChildProcessWithoutNullStreams;
    try {
      last = pipeInto === undefined ? first : started(pipeInto);
    } catch (error) {
      killChild(first);
      await firstDone.catch(() => undefined);
      throw error;
    }
    first.stdin.on('error', () => undefined);
    first.stdout.on('error', () => undefined);
    first.stdin.end(input);
    last.stdin.on('error', () => undefined);
    if (last !== first) {
      first.stdout.pipe(last.stdin);
    }
    const output =
      onOutput === undefined
        ? captureAll()
        : captureBounded(streamedHeadBytes, streamedTailBytes);
    const errors = captureBounded(
      streamedHeadBytes,
      onOutput === undefined ? errorTailBytes : streamedTailBytes,
    );
    const streamed = new TextDecoder();
    const told = (chunk: Buffer) =>
      onOutput?.(streamed.decode(chunk, { stream: true }));
    const flushStreamed = () => {
      const rest = streamed.decode();
      if (rest !== '') {
        onOutput?.(rest);
      }
    };
    last.stdout.on('data', (chunk: Buffer) => {
      output.push(chunk);
      if (last === first) {
        told(chunk);
      }
    });
    first.stderr.on('data', (chunk: Buffer) => {
      errors.push(chunk);
      if (last !== first) {
        told(chunk);
      }
    });
    if (onOutput !== undefined) {
      (last === first ? last.stdout : first.stderr).once('end', flushStreamed);
    }
    let cutShort = false;
    if (last !== first) {
      last.stderr.on('data', (chunk: Buffer) => errors.push(chunk));
      first.once('error', () => {
        last.stdin.destroy();
        killChild(last);
      });
      last.once('error', () => {
        cutShort = true;
        first.stdout.destroy();
        killChild(first);
      });
      first.once('close', (firstEnded) => {
        if (
          firstEnded !== 0 &&
          firstEnded !== 1 &&
          last.exitCode === null &&
          last.signalCode === null
        ) {
          last.stdin.destroy();
          killChild(last);
        }
      });
      last.once('close', (lastEnded) => {
        if (first.exitCode === null && first.signalCode === null) {
          if (lastEnded === 0) {
            first.stdout.destroy();
          } else {
            cutShort = true;
            killChild(first);
          }
        }
      });
    }
    const lastDone = last === first ? Promise.resolve(undefined) : ended(last);
    const [firstSettled, lastSettled] = await Promise.allSettled([
      firstDone,
      lastDone,
    ]);
    if (firstSettled.status === 'rejected') {
      throw firstSettled.reason;
    }
    if (lastSettled.status === 'rejected') {
      throw lastSettled.reason;
    }
    const firstCode = firstSettled.value;
    const lastCode = lastSettled.value;
    const code =
      lastCode === undefined
        ? firstCode
        : pipedCode(firstCode, lastCode, cutShort);
    return { code, output: output.text(), errors: errors.text() };
  };
}

const noPrompt = '-p-';

const lineBreak = /[\r\n]/;

export function hasLineBreak(value: string): boolean {
  return lineBreak.test(value);
}

export function listOf(paths: readonly string[]): string | undefined {
  return paths.some(hasLineBreak)
    ? undefined
    : paths.map((each) => `"${each}"`).join('\n');
}

export function passwordGiven(password: string | undefined): {
  readonly switches: readonly string[];
  readonly input: string | undefined;
} {
  return password === undefined
    ? { switches: [noPrompt], input: undefined }
    : { switches: [], input: `${password}\n` };
}

export const packNames = ['-ssw', '-sccUTF-8', '-scsUTF-8', '-spd'];
