import { createRequire } from 'node:module';
import * as net from 'node:net';
import * as path from 'node:path';
import type { load } from 'koffi';
import { codeOf, messageOf } from '../../../lib/shared/errors';
import { fs } from '../../../lib/main/files';
import { unpackedKoffi } from '../../../lib/main/unpacked';
import type { FileSystem } from './fileSystem';
import {
  lines,
  send,
  validHelperPipe,
  validHelperToken,
  type HelperAddress,
  type HelperError,
  type Request,
} from './helperProtocol';
import {
  closeHandleSignature,
  createFileSignature,
  invalidHandle,
  openExisting,
} from './windowsDirectory';
import { watchFolder, type WatchFolder } from '../../../lib/main/watch';

const longestRequest = 64 * 1024;
const readControl = 0x0002_0000;
const securityAnonymous = 0x0010_0000;
const queryLimitedInfo = 0x1000;
const maxExecutableChars = 32_768;

function canonicalPath(file: string): string {
  try {
    return fs.realpathSync.native(file).toLowerCase();
  } catch {
    return path.resolve(file).toLowerCase();
  }
}

function probeWindowsServer(
  pipe: string,
  expectedExecutable: string,
  allowParentPid?: number,
): (() => void) | undefined {
  if (process.platform !== 'win32') {
    return () => undefined;
  }
  try {
    const koffiFile = unpackedKoffi();
    const koffi: { readonly load: typeof load } =
      createRequire(koffiFile)(koffiFile);
    const kernel32 = koffi.load('kernel32.dll');
    const createFile = kernel32.func(createFileSignature);
    const getPipePid = kernel32.func(
      'int GetNamedPipeServerProcessId(void *pipe, _Out_ uint32_t *pid)',
    );
    const openProcess = kernel32.func(
      'void *OpenProcess(uint32_t access, int inherit, uint32_t pid)',
    );
    const queryImageName = kernel32.func(
      'int QueryFullProcessImageNameW(void *process, uint32_t flags, void *buffer, _Inout_ uint32_t *size)',
    );
    const closeHandle = kernel32.func(closeHandleSignature);
    const pipeHandle: unknown = createFile(
      pipe,
      readControl,
      0,
      null,
      openExisting,
      securityAnonymous,
      null,
    );
    if (pipeHandle === null || pipeHandle === invalidHandle) {
      return undefined;
    }
    let keepOpen = false;
    const keepHandle = () => {
      keepOpen = true;
      let released = false;
      return () => {
        if (!released) {
          released = true;
          closeHandle(pipeHandle);
        }
      };
    };
    try {
      const pid = [0];
      if (Number(getPipePid(pipeHandle, pid)) === 0 || pid[0] === 0) {
        return undefined;
      }
      if (
        allowParentPid !== undefined &&
        allowParentPid !== 0 &&
        pid[0] === allowParentPid
      ) {
        return keepHandle();
      }
      const procHandle: unknown = openProcess(queryLimitedInfo, 0, pid[0]);
      if (procHandle === null || procHandle === invalidHandle) {
        return undefined;
      }
      try {
        const buffer = Buffer.alloc(maxExecutableChars * 2);
        const size = [maxExecutableChars];
        if (Number(queryImageName(procHandle, 0, buffer, size)) === 0) {
          return undefined;
        }
        const serverPath = buffer.toString('utf16le', 0, size[0] * 2);
        if (canonicalPath(serverPath) !== canonicalPath(expectedExecutable)) {
          return undefined;
        }
        return keepHandle();
      } finally {
        closeHandle(procHandle);
      }
    } finally {
      if (!keepOpen) {
        closeHandle(pipeHandle);
      }
    }
  } catch {
    return undefined;
  }
}

export function windowsServerMatches(
  pipe: string,
  expectedExecutable: string,
  allowParentPid?: number,
): boolean {
  const release = probeWindowsServer(pipe, expectedExecutable, allowParentPid);
  if (release === undefined) {
    return false;
  }
  release();
  return true;
}

export function isRequest(value: unknown): value is Request {
  if (
    typeof value !== 'object' ||
    value === null ||
    typeof Reflect.get(value, 'id') !== 'number'
  ) {
    return false;
  }
  const folder: unknown = Reflect.get(value, 'folder');
  const watch: unknown = Reflect.get(value, 'watch');
  return Reflect.get(value, 'unwatch') === true
    ? folder === undefined
    : typeof folder === 'string' &&
        path.isAbsolute(folder) &&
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
  const releaseProbe =
    verifyServer === undefined
      ? probeWindowsServer(pipe, process.execPath, allowParentPid)
      : verifyServer(pipe)
        ? () => undefined
        : undefined;
  if (releaseProbe === undefined) {
    exit();
    return;
  }
  const watchers = new Map<number, () => void>();
  const stop = () => {
    releaseProbe();
    for (const unwatch of watchers.values()) {
      unwatch();
    }
    watchers.clear();
    exit();
  };
  const socket = net.connect(pipe);
  socket.on('connect', () => {
    releaseProbe();
    send(socket, { token });
  });
  socket.on('error', stop);
  socket.on('close', stop);
  lines(
    socket,
    (value) => {
      if (!isRequest(value)) {
        socket.destroy();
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
          watch(folder, () => send(socket, { id, changed: true })),
        );
        return;
      }
      void fileSystem()
        .then((files) => files.list(folder))
        .then(
          (entries) => send(socket, { id, entries }),
          (error: unknown) => send(socket, { id, error: errorOf(error) }),
        );
    },
    longestRequest,
  );
}
