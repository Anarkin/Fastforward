import * as path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { fs } from '../../../lib/main/files';
import { loadKoffi, unpackedKoffi } from '../../../lib/main/unpacked';
import {
  directoryAttribute,
  hiddenAttribute,
  invalidHandle,
} from './windowsDirectory';

const systemAttribute = 0x4;
const archiveAttribute = 0x20;
const notContentIndexedAttribute = 0x2000;
const preservedAttributes =
  hiddenAttribute |
  systemAttribute |
  archiveAttribute |
  notContentIndexedAttribute;
const invalidAttributes = 0xffff_ffff;
const findStreamDataBytes = 600;
const streamNameOffset = 8;
const markOfTheWeb = ':Zone.Identifier';

interface WindowsMetadataApi {
  readonly getFileAttributes: (name: string) => unknown;
  readonly setFileAttributes: (name: string, attributes: number) => unknown;
  readonly findFirstStream: (
    file: string,
    infoLevel: number,
    data: Buffer,
    flags: number,
  ) => unknown;
  readonly findNextStream: (handle: unknown, data: Buffer) => unknown;
  readonly findClose: (handle: unknown) => unknown;
}

let cachedApi: WindowsMetadataApi | null | undefined;

function windowsApi(): WindowsMetadataApi | undefined {
  if (process.platform !== 'win32') {
    return undefined;
  }
  if (cachedApi !== undefined) {
    return cachedApi ?? undefined;
  }
  try {
    const koffi = loadKoffi(unpackedKoffi());
    const kernel32 = koffi.load('kernel32.dll');
    cachedApi = {
      getFileAttributes: kernel32.func(
        'uint32_t GetFileAttributesW(const char16_t *name)',
      ),
      setFileAttributes: kernel32.func(
        'int SetFileAttributesW(const char16_t *name, uint32_t attributes)',
      ),
      findFirstStream: kernel32.func(
        'void *FindFirstStreamW(const char16_t *file, int infoLevel, _Out_ void *data, uint32_t flags)',
      ),
      findNextStream: kernel32.func(
        'int FindNextStreamW(void *handle, _Out_ void *data)',
      ),
      findClose: kernel32.func('int FindClose(void *handle)'),
    };
  } catch {
    cachedApi = null;
  }
  return cachedApi ?? undefined;
}

export function isDirectoryLinkOnWindows(file: string): boolean {
  const api = windowsApi();
  if (api === undefined) {
    return false;
  }
  const attributes = Number(api.getFileAttributes(path.toNamespacedPath(file)));
  return (
    attributes !== invalidAttributes && (attributes & directoryAttribute) !== 0
  );
}

function listAlternateStreams(
  api: WindowsMetadataApi,
  source: string,
): string[] | undefined {
  const buffer = Buffer.alloc(findStreamDataBytes);
  const handle = api.findFirstStream(
    path.toNamespacedPath(source),
    0,
    buffer,
    0,
  );
  if (handle === null || handle === invalidHandle) {
    return undefined;
  }
  const streams: string[] = [];
  try {
    do {
      const raw = buffer.toString('utf16le', streamNameOffset);
      const end = raw.indexOf('\0');
      const name = end === -1 ? raw : raw.slice(0, end);
      if (
        name !== '::$DATA' &&
        name.startsWith(':') &&
        name.endsWith(':$DATA')
      ) {
        streams.push(name);
      }
      buffer.fill(0);
    } while (Number(api.findNextStream(handle, buffer)) !== 0);
  } finally {
    api.findClose(handle);
  }
  return streams;
}

async function copyStream(from: string, to: string): Promise<void> {
  let input: Awaited<ReturnType<typeof fs.promises.open>> | undefined;
  let started = false;
  try {
    input = await fs.promises.open(from, 'r');
    started = true;
    await pipeline(input.createReadStream(), fs.createWriteStream(to));
  } catch {
    await input?.close().catch(() => undefined);
    if (started) {
      await fs.promises.rm(to, { force: true }).catch(() => undefined);
    }
  }
}

export function attributesIn(file: string): number | undefined {
  const attributes = Number(
    windowsApi()?.getFileAttributes(path.toNamespacedPath(file)) ??
      invalidAttributes,
  );
  return attributes === invalidAttributes
    ? undefined
    : attributes & preservedAttributes;
}

export function keepAttributes(
  target: string,
  attributes: number | undefined,
): void {
  const api = windowsApi();
  const now = Number(
    api?.getFileAttributes(path.toNamespacedPath(target)) ?? invalidAttributes,
  );
  if (attributes === undefined || now === invalidAttributes) {
    return;
  }
  const next = (now & ~preservedAttributes) | attributes;
  if (next !== now) {
    api?.setFileAttributes(path.toNamespacedPath(target), next);
  }
}

export async function copyWindowsMetadata(
  source: string,
  target: string,
): Promise<void> {
  if (process.platform !== 'win32') {
    return;
  }
  const api = windowsApi();
  if (api === undefined) {
    await copyStream(`${source}${markOfTheWeb}`, `${target}${markOfTheWeb}`);
    return;
  }
  const streams = listAlternateStreams(api, source);
  if (streams === undefined) {
    await copyStream(`${source}${markOfTheWeb}`, `${target}${markOfTheWeb}`);
  } else {
    for (const stream of streams) {
      await copyStream(`${source}${stream}`, `${target}${stream}`);
    }
  }
  keepAttributes(target, attributesIn(source));
}
