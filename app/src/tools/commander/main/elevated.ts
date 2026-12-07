import { timingSafeEqual } from 'node:crypto';
import * as net from 'node:net';
import { strings } from '../../../lib/shared/strings';
import type { Entry } from '../shared/protocol';
import type { FileSystem } from './fileSystem';
import type { WatchFolder } from '../../../lib/main/watch';
import {
  lines,
  newHelperAddress,
  send,
  type HelperAddress,
  type HelperError,
} from './helperProtocol';

export type LaunchHelper = (address: HelperAddress) => Promise<boolean>;

export interface ElevatedFileSystem extends FileSystem {
  readonly watch: WatchFolder;
  readonly closed: Promise<void>;
  close(): void;
}

const connectWithin = 60_000;
const authenticateWithin = 10_000;
const longestSecret = 1024;
const longestAnswer = 128 * 1024 * 1024;

function sameToken(given: unknown, expected: string): boolean {
  if (typeof given !== 'string') {
    return false;
  }
  const actual = Buffer.from(given, 'utf8');
  const target = Buffer.from(expected, 'utf8');
  return actual.length === target.length && timingSafeEqual(actual, target);
}

function errorFrom(error: HelperError): Error {
  return Object.assign(
    new Error(error.message),
    error.code === undefined ? {} : { code: error.code },
  );
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function connected(
  server: net.Server,
  token: string,
  authenticate: number,
): { readonly socket: Promise<net.Socket>; readonly cancel: () => void } {
  let done = false;
  const pending = new Set<net.Socket>();
  let settled: net.Socket | undefined;
  const socket = new Promise<net.Socket>((resolve) => {
    server.on('connection', (incoming) => {
      if (done) {
        incoming.destroy();
        return;
      }
      pending.add(incoming);
      incoming.on('close', () => pending.delete(incoming));
      incoming.on('error', () => incoming.destroy());
      incoming.setTimeout(authenticate, () => incoming.destroy());
      let answered = false;
      const stop = lines(
        incoming,
        (value) => {
          if (answered) {
            return;
          }
          answered = true;
          stop();
          incoming.setTimeout(0);
          if (!done && isObject(value) && sameToken(value.token, token)) {
            done = true;
            settled = incoming;
            pending.delete(incoming);
            for (const other of pending) {
              other.destroy();
            }
            pending.clear();
            resolve(incoming);
          } else {
            incoming.destroy();
          }
        },
        longestSecret,
      );
    });
  });
  return {
    socket,
    cancel: () => {
      done = true;
      for (const other of pending) {
        other.destroy();
      }
      pending.clear();
      if (settled !== undefined) {
        settled.destroy();
        settled = undefined;
      }
    },
  };
}

async function within<T>(
  waiting: Promise<T>,
  timeout: number,
): Promise<T | undefined> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      waiting,
      new Promise<undefined>((resolve) => {
        timer = setTimeout(() => resolve(undefined), timeout);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

function overSocket(socket: net.Socket): ElevatedFileSystem {
  let next = 0;
  let ended = socket.destroyed;
  const waiting = new Map<
    number,
    {
      readonly resolve: (entries: readonly Entry[]) => void;
      readonly reject: (error: Error) => void;
    }
  >();
  const watchers = new Map<number, () => void>();
  const closed = new Promise<void>((resolve) => {
    if (socket.destroyed) {
      resolve();
      return;
    }
    socket.on('close', () => {
      ended = true;
      for (const { reject } of waiting.values()) {
        reject(new Error(strings.commander.helperGone));
      }
      waiting.clear();
      watchers.clear();
      resolve();
    });
  });
  socket.on('error', () => socket.destroy());
  lines(
    socket,
    (value) => {
      if (!isObject(value) || typeof value.id !== 'number') {
        return;
      }
      if (value.changed === true) {
        watchers.get(value.id)?.();
        return;
      }
      const answer = waiting.get(value.id);
      waiting.delete(value.id);
      if (Array.isArray(value.entries)) {
        answer?.resolve(value.entries as readonly Entry[]);
      } else if (isObject(value.error)) {
        answer?.reject(
          errorFrom({
            message: String(value.error.message),
            ...(typeof value.error.code === 'string'
              ? { code: value.error.code }
              : {}),
          }),
        );
      }
    },
    longestAnswer,
  );
  return {
    closed,
    close: () => {
      ended = true;
      socket.destroy();
    },
    list: (folder) => {
      if (ended || socket.destroyed) {
        return Promise.reject(new Error(strings.commander.helperGone));
      }
      return new Promise((resolve, reject) => {
        const id = ++next;
        waiting.set(id, { resolve, reject });
        send(socket, { id, folder });
      });
    },
    drives: () => Promise.resolve([]),
    watch: (folder, onChange) => {
      if (ended || socket.destroyed) {
        return () => undefined;
      }
      const id = ++next;
      watchers.set(id, onChange);
      send(socket, { id, folder, watch: true });
      return () => {
        watchers.delete(id);
        if (!ended && !socket.destroyed) {
          send(socket, { id, unwatch: true });
        }
      };
    },
  };
}

export async function elevatedFileSystem(
  launch: LaunchHelper,
  platform: NodeJS.Platform,
  timeout = connectWithin,
  authenticate = authenticateWithin,
): Promise<ElevatedFileSystem | undefined> {
  const address = newHelperAddress(platform);
  const server = net.createServer();
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(address.pipe, resolve);
  });
  let handedOff = false;
  const connecting = connected(server, address.token, authenticate);
  try {
    if (!(await launch(address))) {
      return undefined;
    }
    const socket = await within(connecting.socket, timeout);
    if (socket === undefined) {
      throw new Error(strings.commander.helperNotConnected);
    }
    handedOff = true;
    return overSocket(socket);
  } finally {
    if (!handedOff) {
      connecting.cancel();
    }
    server.close();
  }
}
