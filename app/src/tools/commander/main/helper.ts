import * as net from 'node:net';
import { codeOf, messageOf } from '../../../lib/shared/errors';
import { isRecord, ownPropertyOf } from '../../../lib/shared/objects';
import { isAllowedPath } from '../../../lib/main/paths';
import type { FileSystem } from './fileSystem';
import {
  authenticateWithin,
  authProof,
  lines,
  newNonce,
  sameSecret,
  send,
  validHelperPipe,
  validHelperToken,
  validNonce,
  type HelperAddress,
  type HelperError,
  type HelperSocket,
  type Request,
} from './helperProtocol';
import {
  connectVerifiedWindowsPipe,
  windowsServerMatches,
} from './windowsHelperPipe';
import { watchFolder, type WatchFolder } from '../../../lib/main/watch';

export { windowsServerMatches };

const longestRequest = 64 * 1024;

export function isRequest(value: unknown): value is Request {
  if (!isRecord(value)) {
    return false;
  }
  const id = ownPropertyOf(value, 'id');
  if (typeof id !== 'number' || !Number.isSafeInteger(id)) {
    return false;
  }
  const folder = ownPropertyOf(value, 'folder');
  const watch = ownPropertyOf(value, 'watch');
  return ownPropertyOf(value, 'unwatch') === true
    ? folder === undefined
    : isAllowedPath(folder, () => false, process.platform) &&
        (watch === undefined || watch === true);
}

function errorOf(error: unknown): HelperError {
  const found = codeOf(error);
  const code = typeof found === 'string' ? found : undefined;
  return {
    ...(code === undefined ? {} : { code }),
    message: messageOf(error),
  };
}

function attachHelperSocket(
  activeSocket: HelperSocket,
  needsConnectEvent: boolean,
  token: string,
  fileSystem: () => Promise<FileSystem>,
  exit: () => void,
  watch: WatchFolder,
): void {
  const watchers = new Map<number, () => void>();
  const clientNonce = newNonce();
  let authenticated = false;
  let stopped = false;
  const authTimer = setTimeout(() => {
    if (!authenticated) {
      activeSocket.destroy();
    }
  }, authenticateWithin);
  const stop = () => {
    if (stopped) {
      return;
    }
    stopped = true;
    clearTimeout(authTimer);
    for (const unwatch of watchers.values()) {
      unwatch();
    }
    watchers.clear();
    exit();
  };
  const startHandshake = () => {
    if (!activeSocket.destroyed) {
      send(activeSocket, { nonce: clientNonce });
    }
  };
  if (needsConnectEvent && activeSocket instanceof net.Socket) {
    activeSocket.on('connect', startHandshake);
  } else {
    startHandshake();
  }
  activeSocket.on('error', () => {
    activeSocket.destroy();
    stop();
  });
  activeSocket.on('close', stop);
  lines(
    activeSocket,
    (value) => {
      if (!authenticated) {
        const serverNonce = isRecord(value)
          ? ownPropertyOf(value, 'nonce')
          : undefined;
        if (
          !isRecord(value) ||
          !sameSecret(
            ownPropertyOf(value, 'proof'),
            authProof(token, 'server', clientNonce),
          ) ||
          !validNonce(serverNonce)
        ) {
          activeSocket.destroy();
          return;
        }
        authenticated = true;
        clearTimeout(authTimer);
        send(activeSocket, {
          proof: authProof(token, 'client', serverNonce),
        });
        return;
      }
      if (!isRequest(value)) {
        activeSocket.destroy();
        return;
      }
      const { id } = value;
      if ('unwatch' in value) {
        watchers.get(id)?.();
        watchers.delete(id);
        return;
      }
      const { folder } = value;
      if (value.watch === true) {
        watchers.get(id)?.();
        watchers.set(
          id,
          watch(folder, () => {
            if (!activeSocket.destroyed) {
              send(activeSocket, { id, changed: true });
            }
          }),
        );
        return;
      }
      void fileSystem()
        .then((files) => files.list(folder))
        .then(
          (entries) => {
            if (!activeSocket.destroyed) {
              send(activeSocket, { id, entries });
            }
          },
          (error: unknown) => {
            if (!activeSocket.destroyed) {
              send(activeSocket, { id, error: errorOf(error) });
            }
          },
        );
    },
    longestRequest,
  );
}

export function runHelper(
  { pipe, token }: HelperAddress,
  fileSystem: () => Promise<FileSystem>,
  exit: () => void,
  watch: WatchFolder = watchFolder,
  verifyServer?: (pipePath: string) => boolean,
): void {
  if (!validHelperPipe(pipe) || !validHelperToken(token)) {
    exit();
    return;
  }
  const allowParentPid = process.defaultApp ? process.ppid : undefined;
  if (verifyServer === undefined && process.platform === 'win32') {
    void connectVerifiedWindowsPipe(
      pipe,
      process.execPath,
      allowParentPid,
    ).then(
      (socket) => {
        if (socket === undefined) {
          exit();
          return;
        }
        attachHelperSocket(socket, false, token, fileSystem, exit, watch);
      },
      () => exit(),
    );
    return;
  }
  if (verifyServer !== undefined && !verifyServer(pipe)) {
    exit();
    return;
  }
  attachHelperSocket(net.connect(pipe), true, token, fileSystem, exit, watch);
}
