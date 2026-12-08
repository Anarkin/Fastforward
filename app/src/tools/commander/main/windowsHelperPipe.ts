import { EventEmitter } from 'node:events';
import * as path from 'node:path';
import { StringDecoder } from 'node:string_decoder';
import { fs } from '../../../lib/main/files';
import { loadKoffi, unpackedKoffi } from '../../../lib/main/unpacked';
import {
  closeHandleSignature,
  createFileSignature,
  invalidHandle,
  openExisting,
} from './windowsDirectory';
import type { HelperSocket } from './helperProtocol';

const readControl = 0x0002_0000;
const genericReadWrite = 0xc000_0000;
const pipeAccessDuplex = 0x0000_0003;
const fileFlagFirstPipeInstance = 0x0008_0000;
const fileFlagOverlapped = 0x4000_0000;
const pipeRejectRemoteClients = 0x0000_0008;
const securityAnonymous = 0x0010_0000;
const queryLimitedInfo = 0x1000;
const maxExecutableChars = 32_768;
const errorPipeBusy = 231;
const errorPipeConnected = 535;
const errorIoPending = 997;
const seKernelObject = 6;
const daclSecurityInfo = 0x0000_0004;
const sddlRevision = 1;
const pipeBufferBytes = 64 * 1024;
const connectBusyTimeout = 2_000;
const connectWaitSlice = 200;
const connectRetryPause = 10;
const invalidHandle32 = 0xffff_ffffn;

const adminsOnlyDacl = 'D:P(A;;GA;;;SY)(A;;GA;;;BA)';
const noSquatOwnerDacl = 'D:P(A;;GA;;;SY)(A;;GA;;;BA)(A;;0x0012019b;;;OW)';

export interface HelperServer {
  onConnection(handler: (socket: HelperSocket) => void): void;
  handOff(socket: HelperSocket): void;
  close(): void;
}

export interface WindowsPipeServer extends HelperServer {
  readonly dacl: () => string | undefined;
}

type NativeFn = ((...args: unknown[]) => unknown) & {
  async: (...args: unknown[]) => void;
};

interface PipeOwnership {
  readonly ownsPipe: () => boolean;
  readonly closePipe: () => void;
  readonly onEnded?: () => void;
}

function loadPipeApi() {
  const koffi = loadKoffi(unpackedKoffi());
  const overlappedType = koffi.struct('HelperOverlapped', {
    Internal: 'uintptr_t',
    InternalHigh: 'uintptr_t',
    Offset: 'uint32_t',
    OffsetHigh: 'uint32_t',
    hEvent: 'void *',
  });
  const securityAttributesType = koffi.struct('HelperSecurityAttributes', {
    nLength: 'uint32_t',
    lpSecurityDescriptor: 'void *',
    bInheritHandle: 'int',
  });
  const kernel32 = koffi.load('kernel32.dll');
  const advapi32 = koffi.load('advapi32.dll');
  return {
    address: (pointer: unknown) => koffi.address(pointer),
    allocOverlapped: (): unknown => {
      const allocated: unknown = koffi.alloc(overlappedType, 1);
      return allocated;
    },
    resetOverlapped: (overlapped: unknown, eventHandle: unknown) => {
      koffi.encode(overlapped, overlappedType, {
        Internal: 0,
        InternalHigh: 0,
        Offset: 0,
        OffsetHigh: 0,
        hEvent: eventHandle,
      });
    },
    allocBytes: (length: number): unknown => {
      const allocated: unknown = koffi.alloc('uint8_t', length);
      return allocated;
    },
    copyBytesToNative: (target: unknown, source: Buffer, length: number) => {
      koffi.encode(target, 'uint8_t', source, length);
    },
    copyBytesFromNative: (source: unknown, length: number): Uint8Array => {
      const decoded: unknown = koffi.decode(source, 'uint8_t', length);
      return decoded instanceof Uint8Array ? decoded : new Uint8Array(0);
    },
    decodeWideString: (pointer: unknown): string => {
      const decoded: unknown = koffi.decode(pointer, 'char16_t', -1);
      return typeof decoded === 'string' ? decoded : '';
    },
    freeNative: (pointer: unknown) => {
      koffi.free(pointer);
    },
    securityAttributesSize: koffi.sizeof(securityAttributesType),
    createFile: kernel32.func(createFileSignature) as NativeFn,
    createNamedPipe: kernel32.func(
      'void *CreateNamedPipeW(const char16_t *name, uint32_t openMode, uint32_t pipeMode, uint32_t maxInstances, uint32_t outBuf, uint32_t inBuf, uint32_t timeout, HelperSecurityAttributes *security)',
    ) as NativeFn,
    connectNamedPipe: kernel32.func(
      'int ConnectNamedPipe(void *pipe, void *overlapped)',
    ) as NativeFn,
    disconnectNamedPipe: kernel32.func(
      'int DisconnectNamedPipe(void *pipe)',
    ) as NativeFn,
    waitNamedPipe: kernel32.func(
      'int WaitNamedPipeW(const char16_t *name, uint32_t timeout)',
    ) as NativeFn,
    getPipePid: kernel32.func(
      'int GetNamedPipeServerProcessId(void *pipe, _Out_ uint32_t *pid)',
    ) as NativeFn,
    openProcess: kernel32.func(
      'void *OpenProcess(uint32_t access, int inherit, uint32_t pid)',
    ) as NativeFn,
    queryImageName: kernel32.func(
      'int QueryFullProcessImageNameW(void *process, uint32_t flags, void *buffer, _Inout_ uint32_t *size)',
    ) as NativeFn,
    closeHandle: kernel32.func(closeHandleSignature) as NativeFn,
    createEvent: kernel32.func(
      'void *CreateEventW(void *attributes, int manualReset, int initialState, const char16_t *name)',
    ) as NativeFn,
    resetEvent: kernel32.func('int ResetEvent(void *handle)') as NativeFn,
    readPipe: kernel32.func(
      'int ReadFile(void *handle, void *buffer, uint32_t length, void *read, void *overlapped)',
    ) as NativeFn,
    writePipe: kernel32.func(
      'int WriteFile(void *handle, void *buffer, uint32_t length, void *written, void *overlapped)',
    ) as NativeFn,
    getOverlappedResult: kernel32.func(
      'int GetOverlappedResult(void *handle, void *overlapped, _Out_ uint32_t *bytes, int wait)',
    ) as NativeFn,
    cancelIoEx: kernel32.func(
      'int CancelIoEx(void *handle, void *overlapped)',
    ) as NativeFn,
    getLastError: kernel32.func('uint32_t GetLastError()') as NativeFn,
    localFree: kernel32.func('void *LocalFree(void *memory)') as NativeFn,
    convertSd: advapi32.func(
      'int ConvertStringSecurityDescriptorToSecurityDescriptorW(const char16_t *text, uint32_t revision, _Out_ void **descriptor, void *size)',
    ) as NativeFn,
    getSecurityInfo: advapi32.func(
      'uint32_t GetSecurityInfo(void *handle, uint32_t type, uint32_t info, void *owner, void *group, void *dacl, void *sacl, _Out_ void **descriptor)',
    ) as NativeFn,
    sdToString: advapi32.func(
      'int ConvertSecurityDescriptorToStringSecurityDescriptorW(void *descriptor, uint32_t revision, uint32_t info, _Out_ void **text, void *length)',
    ) as NativeFn,
  };
}

type PipeApi = ReturnType<typeof loadPipeApi>;

let cachedApi: PipeApi | undefined;

function pipeApi(): PipeApi {
  cachedApi ??= loadPipeApi();
  return cachedApi;
}

function canonicalPath(file: string): string {
  try {
    return fs.realpathSync.native(file).toLowerCase();
  } catch {
    return path.resolve(file).toLowerCase();
  }
}

function isValidHandle(api: PipeApi, handle: unknown): boolean {
  if (handle === null || handle === undefined) {
    return false;
  }
  const address = api.address(handle);
  return (
    address !== 0n && address !== invalidHandle && address !== invalidHandle32
  );
}

function readHandleDacl(api: PipeApi, handle: unknown): string | undefined {
  const descriptor: unknown[] = [null];
  const status = Number(
    api.getSecurityInfo(
      handle,
      seKernelObject,
      daclSecurityInfo,
      null,
      null,
      null,
      null,
      descriptor,
    ),
  );
  if (status !== 0 || descriptor[0] === null) {
    return undefined;
  }
  try {
    const text: unknown[] = [null];
    if (
      Number(
        api.sdToString(
          descriptor[0],
          sddlRevision,
          daclSecurityInfo,
          text,
          null,
        ),
      ) === 0 ||
      text[0] === null
    ) {
      return undefined;
    }
    try {
      return api.decodeWideString(text[0]);
    } finally {
      api.localFree(text[0]);
    }
  } finally {
    api.localFree(descriptor[0]);
  }
}

function verifyPipeHandle(
  api: PipeApi,
  pipeHandle: unknown,
  expectedExecutable: string,
  allowParentPid?: number,
): boolean {
  const pid = [0];
  if (Number(api.getPipePid(pipeHandle, pid)) === 0 || pid[0] === 0) {
    return false;
  }
  if (
    allowParentPid !== undefined &&
    allowParentPid !== 0 &&
    pid[0] === allowParentPid
  ) {
    return true;
  }
  const procHandle: unknown = api.openProcess(queryLimitedInfo, 0, pid[0]);
  if (!isValidHandle(api, procHandle)) {
    return false;
  }
  try {
    const buffer = Buffer.alloc(maxExecutableChars * 2);
    const size = [maxExecutableChars];
    if (Number(api.queryImageName(procHandle, 0, buffer, size)) === 0) {
      return false;
    }
    const serverPath = buffer.toString('utf16le', 0, size[0] * 2);
    return canonicalPath(serverPath) === canonicalPath(expectedExecutable);
  } finally {
    api.closeHandle(procHandle);
  }
}

function immediateOverlappedBytes(
  api: PipeApi,
  handle: unknown,
  overlapped: unknown,
): number | undefined {
  const bytes = [0];
  return Number(api.getOverlappedResult(handle, overlapped, bytes, 0)) !== 0
    ? bytes[0]
    : undefined;
}

function waitOverlapped(
  api: PipeApi,
  handle: unknown,
  overlapped: unknown,
): Promise<number | undefined> {
  return new Promise((resolve) => {
    const bytes = [0];
    api.getOverlappedResult.async(
      handle,
      overlapped,
      bytes,
      1,
      (error: unknown, ok: unknown) => {
        if (error !== null || Number(ok) === 0) {
          resolve(undefined);
        } else {
          resolve(bytes[0]);
        }
      },
    );
  });
}

function waitPipeAvailable(
  api: PipeApi,
  pipe: string,
  timeout: number,
): Promise<boolean> {
  return new Promise((resolve) => {
    api.waitNamedPipe.async(
      pipe,
      Math.max(1, Math.trunc(timeout)),
      (error: unknown, ok: unknown) => {
        resolve(error === null && Number(ok) !== 0);
      },
    );
  });
}

function overlappedSocket(
  api: PipeApi,
  pipeHandle: unknown,
  ownership: PipeOwnership,
): HelperSocket {
  const readEvent: unknown = api.createEvent(null, 1, 0, null);
  const writeEvent: unknown = api.createEvent(null, 1, 0, null);
  if (!isValidHandle(api, readEvent) || !isValidHandle(api, writeEvent)) {
    if (isValidHandle(api, readEvent)) {
      api.closeHandle(readEvent);
    }
    if (isValidHandle(api, writeEvent)) {
      api.closeHandle(writeEvent);
    }
    if (ownership.ownsPipe()) {
      ownership.closePipe();
    }
    throw new Error('Could not create overlapped pipe events.');
  }
  const readOverlapped = api.allocOverlapped();
  const writeOverlapped = api.allocOverlapped();
  const readBuffer = api.allocBytes(pipeBufferBytes);
  const writeBuffer = api.allocBytes(pipeBufferBytes);
  const events = new EventEmitter();
  const decoder = new StringDecoder('utf8');
  let destroyed = false;
  let handlesClosed = false;
  let closeNotified = false;
  let writeChain: Promise<void> = Promise.resolve();
  let readDone: Promise<void> = Promise.resolve();
  const isDestroyed = () => destroyed;

  const notifyClose = () => {
    if (closeNotified) {
      return;
    }
    closeNotified = true;
    events.emit('close');
  };

  const releaseHandles = () => {
    if (handlesClosed) {
      return;
    }
    handlesClosed = true;
    api.closeHandle(readEvent);
    api.closeHandle(writeEvent);
    api.freeNative(readOverlapped);
    api.freeNative(writeOverlapped);
    api.freeNative(readBuffer);
    api.freeNative(writeBuffer);
    if (ownership.ownsPipe()) {
      ownership.closePipe();
    }
    ownership.onEnded?.();
  };

  const destroy = () => {
    if (destroyed) {
      return;
    }
    destroyed = true;
    api.cancelIoEx(pipeHandle, null);
    void Promise.allSettled([readDone, writeChain]).then(() => {
      releaseHandles();
      notifyClose();
    });
  };

  const writeChunk = async (data: Buffer): Promise<void> => {
    try {
      let offset = 0;
      while (offset < data.length && !isDestroyed()) {
        const sliceLength = Math.min(data.length - offset, pipeBufferBytes);
        const slice =
          offset === 0 && sliceLength === data.length
            ? data
            : data.subarray(offset, offset + sliceLength);
        api.copyBytesToNative(writeBuffer, slice, sliceLength);
        api.resetEvent(writeEvent);
        api.resetOverlapped(writeOverlapped, writeEvent);
        const ok = Number(
          api.writePipe(
            pipeHandle,
            writeBuffer,
            sliceLength,
            null,
            writeOverlapped,
          ),
        );
        let count: number | undefined;
        if (ok !== 0) {
          count = immediateOverlappedBytes(api, pipeHandle, writeOverlapped);
        } else if (Number(api.getLastError()) === errorIoPending) {
          count = await waitOverlapped(api, pipeHandle, writeOverlapped);
        } else {
          count = undefined;
        }
        if (count === undefined || count <= 0) {
          destroy();
          return;
        }
        offset += count;
      }
    } catch {
      destroy();
    }
  };

  const readLoop = async (): Promise<void> => {
    try {
      while (!isDestroyed()) {
        api.resetEvent(readEvent);
        api.resetOverlapped(readOverlapped, readEvent);
        const ok = Number(
          api.readPipe(
            pipeHandle,
            readBuffer,
            pipeBufferBytes,
            null,
            readOverlapped,
          ),
        );
        let count: number | undefined;
        let synchronous = false;
        if (ok !== 0) {
          synchronous = true;
          count = immediateOverlappedBytes(api, pipeHandle, readOverlapped);
        } else if (Number(api.getLastError()) === errorIoPending) {
          count = await waitOverlapped(api, pipeHandle, readOverlapped);
        } else {
          count = undefined;
        }
        if (isDestroyed() || count === undefined || count === 0) {
          break;
        }
        const bytes = api.copyBytesFromNative(readBuffer, count);
        const text = decoder.write(
          Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength),
        );
        if (text !== '') {
          events.emit('data', text);
        }
        if (synchronous && !isDestroyed()) {
          await new Promise((resolve) => setImmediate(resolve));
        }
      }
    } catch {
      destroy();
      return;
    }
    const tail = decoder.end();
    if (!isDestroyed() && tail !== '') {
      events.emit('data', tail);
    }
    if (!isDestroyed()) {
      destroyed = true;
      api.cancelIoEx(pipeHandle, null);
      void writeChain.finally(() => {
        releaseHandles();
        notifyClose();
      });
    }
  };

  readDone = new Promise<void>((resolve) => {
    setImmediate(() => {
      void readLoop().finally(resolve);
    });
  });

  const socket = Object.assign(events, {
    destroyed: false,
    setEncoding() {
      return undefined;
    },
    write(chunk: string) {
      if (destroyed) {
        return false;
      }
      const encoded = Buffer.from(chunk, 'utf8');
      writeChain = writeChain.then(() => writeChunk(encoded));
      return true;
    },
    destroy,
  });
  Object.defineProperty(socket, 'destroyed', {
    get: () => destroyed,
    enumerable: true,
  });
  return socket;
}

export function createWindowsPipeServer(
  pipe: string,
  administratorsOnly: boolean,
): WindowsPipeServer {
  const api = pipeApi();
  const sddl = administratorsOnly ? adminsOnlyDacl : noSquatOwnerDacl;
  const descriptor: unknown[] = [null];
  if (
    Number(api.convertSd(sddl, sddlRevision, descriptor, null)) === 0 ||
    descriptor[0] === null
  ) {
    throw new Error('Could not build Windows named pipe security descriptor.');
  }
  let pipeHandle: unknown;
  try {
    pipeHandle = api.createNamedPipe(
      pipe,
      pipeAccessDuplex | fileFlagOverlapped | fileFlagFirstPipeInstance,
      pipeRejectRemoteClients,
      1,
      pipeBufferBytes,
      pipeBufferBytes,
      0,
      {
        nLength: api.securityAttributesSize,
        lpSecurityDescriptor: descriptor[0],
        bInheritHandle: 0,
      },
    );
    if (!isValidHandle(api, pipeHandle)) {
      const error = Number(api.getLastError());
      throw new Error(
        `Could not create Windows named pipe server (error ${error}).`,
      );
    }
  } finally {
    api.localFree(descriptor[0]);
  }
  const connectEvent: unknown = api.createEvent(null, 1, 0, null);
  if (!isValidHandle(api, connectEvent)) {
    api.closeHandle(pipeHandle);
    throw new Error('Could not create Windows named pipe connect event.');
  }
  const connectOverlapped = api.allocOverlapped();
  let pipeClosed = false;
  const closePipe = () => {
    if (!pipeClosed) {
      pipeClosed = true;
      api.closeHandle(pipeHandle);
    }
  };
  let closed = false;
  let handedOff = false;
  let acceptStarted = false;
  let serverReleased = false;
  let activeSocket: HelperSocket | undefined;
  let finishActive: (() => void) | undefined;
  let onConnectionHandler: ((socket: HelperSocket) => void) | undefined;

  const releaseServer = () => {
    if (serverReleased) {
      return;
    }
    serverReleased = true;
    api.closeHandle(connectEvent);
    api.freeNative(connectOverlapped);
    if (!handedOff) {
      closePipe();
    }
  };

  const stillAccepting = () => !closed && !handedOff;

  const acceptLoop = async (): Promise<void> => {
    try {
      while (stillAccepting()) {
        api.resetEvent(connectEvent);
        api.resetOverlapped(connectOverlapped, connectEvent);
        const ok = Number(api.connectNamedPipe(pipeHandle, connectOverlapped));
        let hasClient = false;
        if (ok !== 0) {
          hasClient = true;
        } else {
          const error = Number(api.getLastError());
          if (error === errorPipeConnected) {
            hasClient = true;
          } else if (error === errorIoPending) {
            hasClient =
              (await waitOverlapped(api, pipeHandle, connectOverlapped)) !==
              undefined;
          }
        }
        if (!hasClient || closed || handedOff) {
          if (hasClient && !handedOff) {
            api.disconnectNamedPipe(pipeHandle);
          }
          break;
        }
        let resolveDone!: () => void;
        const done = new Promise<void>((resolve) => {
          resolveDone = resolve;
        });
        let resolved = false;
        const finish = () => {
          if (!resolved) {
            resolved = true;
            resolveDone();
          }
        };
        finishActive = finish;
        const socket = overlappedSocket(api, pipeHandle, {
          ownsPipe: () => handedOff,
          closePipe,
          onEnded: () => {
            if (!handedOff && !pipeClosed) {
              api.disconnectNamedPipe(pipeHandle);
            }
            finish();
          },
        });
        activeSocket = socket;
        onConnectionHandler?.(socket);
        await done;
        if (activeSocket === socket) {
          activeSocket = undefined;
        }
        if (finishActive === finish) {
          finishActive = undefined;
        }
      }
    } finally {
      releaseServer();
    }
  };

  return {
    dacl: () => (pipeClosed ? undefined : readHandleDacl(api, pipeHandle)),
    onConnection(handler) {
      if (closed || acceptStarted) {
        return;
      }
      acceptStarted = true;
      onConnectionHandler = handler;
      void acceptLoop();
    },
    handOff(socket) {
      if (activeSocket !== socket || handedOff) {
        return;
      }
      handedOff = true;
      activeSocket = undefined;
      const finish = finishActive;
      finishActive = undefined;
      finish?.();
    },
    close() {
      if (closed) {
        return;
      }
      closed = true;
      if (!acceptStarted) {
        releaseServer();
        return;
      }
      if (activeSocket !== undefined) {
        activeSocket.destroy();
      } else if (!handedOff) {
        api.cancelIoEx(pipeHandle, null);
      }
    },
  };
}

export function windowsServerMatches(
  pipe: string,
  expectedExecutable: string,
  allowParentPid?: number,
): boolean {
  if (process.platform !== 'win32') {
    return true;
  }
  try {
    const api = pipeApi();
    const pipeHandle: unknown = api.createFile(
      pipe,
      readControl,
      0,
      null,
      openExisting,
      securityAnonymous,
      null,
    );
    if (!isValidHandle(api, pipeHandle)) {
      return false;
    }
    try {
      return verifyPipeHandle(
        api,
        pipeHandle,
        expectedExecutable,
        allowParentPid,
      );
    } finally {
      api.closeHandle(pipeHandle);
    }
  } catch {
    return false;
  }
}

export async function connectVerifiedWindowsPipe(
  pipe: string,
  expectedExecutable: string,
  allowParentPid?: number,
): Promise<HelperSocket | undefined> {
  if (process.platform !== 'win32') {
    return undefined;
  }
  try {
    const api = pipeApi();
    const deadline = Date.now() + connectBusyTimeout;
    let pipeHandle: unknown = null;
    for (;;) {
      pipeHandle = api.createFile(
        pipe,
        genericReadWrite,
        0,
        null,
        openExisting,
        fileFlagOverlapped | securityAnonymous,
        null,
      );
      if (isValidHandle(api, pipeHandle)) {
        break;
      }
      const error = Number(api.getLastError());
      const remaining = deadline - Date.now();
      if (error !== errorPipeBusy || remaining <= 0) {
        return undefined;
      }
      const waited = await waitPipeAvailable(
        api,
        pipe,
        Math.min(connectWaitSlice, remaining),
      );
      if (!waited && deadline - Date.now() > 0) {
        await new Promise((resolve) => setTimeout(resolve, connectRetryPause));
      }
    }
    if (
      !verifyPipeHandle(api, pipeHandle, expectedExecutable, allowParentPid)
    ) {
      api.closeHandle(pipeHandle);
      return undefined;
    }
    let pipeClosed = false;
    return overlappedSocket(api, pipeHandle, {
      ownsPipe: () => true,
      closePipe: () => {
        if (!pipeClosed) {
          pipeClosed = true;
          api.closeHandle(pipeHandle);
        }
      },
    });
  } catch {
    return undefined;
  }
}
