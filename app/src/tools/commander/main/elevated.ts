import * as net from 'node:net';
import { isRecord, ownPropertyOf } from '../../../lib/shared/objects';
import { strings } from '../../../lib/shared/strings';
import type { Entry } from '../shared/protocol';
import type { FileSystem } from './fileSystem';
import type { WatchFolder } from '../../../lib/main/watch';
import {
  authenticateWithin,
  authProof,
  lines,
  newHelperAddress,
  newNonce,
  sameSecret,
  send,
  validNonce,
  type HelperAddress,
  type HelperError,
  type HelperSocket,
} from './helperProtocol';
import {
  createWindowsPipeServer,
  type HelperServer,
} from './windowsHelperPipe';

export type LaunchHelper = (address: HelperAddress) => Promise<boolean>;

export interface ElevatedFileSystem extends FileSystem {
  readonly watch: WatchFolder;
  readonly closed: Promise<void>;
  close(): void;
}

const connectWithin = 60_000;
const longestSecret = 1024;
const longestAnswer = 128 * 1024 * 1024;
const unsafeEntryName = /[\\/\0]/;

function validEntry(value: unknown): Entry | undefined {
  if (!isRecord(value)) {
    return undefined;
  }
  const name = ownPropertyOf(value, 'name');
  const folder = ownPropertyOf(value, 'folder');
  const link = ownPropertyOf(value, 'link');
  const hidden = ownPropertyOf(value, 'hidden');
  const size = ownPropertyOf(value, 'size');
  const modified = ownPropertyOf(value, 'modified');
  const online = ownPropertyOf(value, 'online');
  const executable = ownPropertyOf(value, 'executable');
  const counting = ownPropertyOf(value, 'counting');
  const unreadFolders = ownPropertyOf(value, 'unreadFolders');
  if (
    typeof name !== 'string' ||
    name === '' ||
    name === '.' ||
    name === '..' ||
    unsafeEntryName.test(name) ||
    typeof folder !== 'boolean' ||
    typeof link !== 'boolean' ||
    typeof hidden !== 'boolean' ||
    (size !== undefined &&
      (typeof size !== 'number' || !Number.isFinite(size) || size < 0)) ||
    (modified !== undefined &&
      (typeof modified !== 'number' || !Number.isFinite(modified))) ||
    (online !== undefined && online !== true) ||
    (executable !== undefined && executable !== true) ||
    (counting !== undefined && counting !== true) ||
    (unreadFolders !== undefined &&
      (typeof unreadFolders !== 'number' ||
        !Number.isSafeInteger(unreadFolders) ||
        unreadFolders < 0))
  ) {
    return undefined;
  }
  return {
    name,
    folder,
    link,
    hidden,
    size,
    modified,
    ...(online === true ? { online: true } : {}),
    ...(executable === true ? { executable: true } : {}),
    ...(counting === true ? { counting: true } : {}),
    ...(unreadFolders !== undefined ? { unreadFolders } : {}),
  };
}

function validEntries(value: unknown): readonly Entry[] | undefined {
  if (!Array.isArray(value)) {
    return undefined;
  }
  const entries: Entry[] = [];
  for (const item of value) {
    const entry = validEntry(item);
    if (entry === undefined) {
      return undefined;
    }
    entries.push(entry);
  }
  return entries;
}

function errorFrom(error: HelperError): Error {
  return Object.assign(
    new Error(error.message),
    error.code === undefined ? {} : { code: error.code },
  );
}

function connected(
  server: HelperServer,
  token: string,
  authenticate: number,
): { readonly socket: Promise<HelperSocket>; readonly cancel: () => void } {
  let done = false;
  const pending = new Set<HelperSocket>();
  const timers = new Map<HelperSocket, NodeJS.Timeout>();
  let settled: HelperSocket | undefined;
  const clearTimer = (incoming: HelperSocket) => {
    const timer = timers.get(incoming);
    if (timer !== undefined) {
      clearTimeout(timer);
      timers.delete(incoming);
    }
  };
  const socket = new Promise<HelperSocket>((resolve) => {
    server.onConnection((incoming) => {
      if (done) {
        incoming.destroy();
        return;
      }
      pending.add(incoming);
      incoming.on('close', () => {
        clearTimer(incoming);
        pending.delete(incoming);
      });
      incoming.on('error', () => incoming.destroy());
      timers.set(
        incoming,
        setTimeout(() => incoming.destroy(), authenticate),
      );
      let serverNonce: string | undefined;
      const stop = lines(
        incoming,
        (value) => {
          if (done) {
            incoming.destroy();
            return;
          }
          if (serverNonce === undefined) {
            const clientNonce = isRecord(value)
              ? ownPropertyOf(value, 'nonce')
              : undefined;
            if (!validNonce(clientNonce)) {
              stop();
              clearTimer(incoming);
              incoming.destroy();
              return;
            }
            serverNonce = newNonce();
            send(incoming, {
              proof: authProof(token, 'server', clientNonce),
              nonce: serverNonce,
            });
            return;
          }
          stop();
          clearTimer(incoming);
          const clientProof = isRecord(value)
            ? ownPropertyOf(value, 'proof')
            : undefined;
          if (
            sameSecret(clientProof, authProof(token, 'client', serverNonce))
          ) {
            done = true;
            settled = incoming;
            pending.delete(incoming);
            server.handOff(incoming);
            for (const other of pending) {
              clearTimer(other);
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
      for (const timer of timers.values()) {
        clearTimeout(timer);
      }
      timers.clear();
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

function overSocket(socket: HelperSocket): ElevatedFileSystem {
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
      if (!isRecord(value)) {
        socket.destroy();
        return;
      }
      const id = ownPropertyOf(value, 'id');
      if (typeof id !== 'number' || !Number.isSafeInteger(id)) {
        socket.destroy();
        return;
      }
      if (ownPropertyOf(value, 'changed') === true) {
        watchers.get(id)?.();
        return;
      }
      const answer = waiting.get(id);
      const rawEntries = ownPropertyOf(value, 'entries');
      if (rawEntries !== undefined) {
        const entries = validEntries(rawEntries);
        if (entries === undefined) {
          socket.destroy();
          return;
        }
        waiting.delete(id);
        answer?.resolve(entries);
        return;
      }
      const rawError = ownPropertyOf(value, 'error');
      if (isRecord(rawError)) {
        const message = ownPropertyOf(rawError, 'message');
        const code = ownPropertyOf(rawError, 'code');
        if (
          typeof message !== 'string' ||
          (code !== undefined && typeof code !== 'string')
        ) {
          socket.destroy();
          return;
        }
        waiting.delete(id);
        answer?.reject(
          errorFrom({
            message,
            ...(code === undefined ? {} : { code }),
          }),
        );
        return;
      }
      socket.destroy();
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

async function posixServer(pipe: string): Promise<HelperServer> {
  const server = net.createServer();
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(pipe, resolve);
  });
  return {
    onConnection: (handler) => {
      server.on('connection', handler);
    },
    handOff: () => undefined,
    close: () => {
      server.close();
    },
  };
}

export async function elevatedFileSystem(
  launch: LaunchHelper,
  platform: NodeJS.Platform,
  timeout = connectWithin,
  authenticate = authenticateWithin,
  administratorsOnly = false,
): Promise<ElevatedFileSystem | undefined> {
  const address = newHelperAddress(platform);
  const server =
    platform === 'win32'
      ? createWindowsPipeServer(address.pipe, administratorsOnly)
      : await posixServer(address.pipe);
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
