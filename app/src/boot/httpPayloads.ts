import { randomBytes } from 'node:crypto';
import * as path from 'node:path';
import { fs } from '../lib/main/files';
import { brand } from '../lib/shared/brand';
import { SendFailure, type UploadPolicy } from '../tools/http/main/sender';
import {
  encodeGraphqlPayload,
  type ResolvedBody,
  type ResolvedHeader,
  type ResolvedMultipartPart,
} from '../tools/http/main/variables';

const maxUploadBytes = 64 * 1024 * 1024;

function normalizePathKey(filePath: string): string {
  const resolved = path.resolve(filePath);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

function isWithinFolder(folder: string, candidate: string): boolean {
  const rel = path.relative(folder, candidate);
  return (
    rel !== '' &&
    rel !== '..' &&
    !rel.startsWith(`..${path.sep}`) &&
    !path.isAbsolute(rel)
  );
}

function isDevicePath(rawPath: string): boolean {
  if (/^\\\\[.?]\\/.test(rawPath)) {
    return true;
  }
  if (process.platform !== 'win32') {
    return false;
  }
  if (/^\/\/[.?]\//.test(rawPath)) {
    return true;
  }
  const base = path.win32.basename(rawPath).replace(/:.*$/, '');
  return /^(?:con|prn|aux|nul|com[1-9\u00b9\u00b2\u00b3]|lpt[1-9\u00b9\u00b2\u00b3])(?:\..*)?$/i.test(
    base,
  );
}

function uncShareRoot(rawPath: string): string | undefined {
  const backslashMatch = /^\\\\(?![.?]\\)([^\\/]+)[\\/]([^\\/]+)/.exec(rawPath);
  if (backslashMatch !== null) {
    return `\\\\${(backslashMatch[1] ?? '').toLowerCase()}\\${(backslashMatch[2] ?? '').toLowerCase()}`;
  }
  if (process.platform === 'win32') {
    const slashMatch = /^\/\/(?![.?]\/)([^\\/]+)[\\/]([^\\/]+)/.exec(rawPath);
    if (slashMatch !== null) {
      return `\\\\${(slashMatch[1] ?? '').toLowerCase()}\\${(slashMatch[2] ?? '').toLowerCase()}`;
    }
  }
  return undefined;
}

async function missingPathAllowedInBase(
  resolvedPath: string,
  baseFolder: string,
): Promise<boolean> {
  let baseReal: string;
  try {
    baseReal = await fs.promises.realpath(baseFolder);
  } catch {
    return false;
  }
  const baseKey = normalizePathKey(baseReal);
  let probe = resolvedPath;
  const tail: string[] = [];
  for (;;) {
    try {
      const existingReal = await fs.promises.realpath(probe);
      const candidate =
        tail.length === 0
          ? existingReal
          : path.join(existingReal, ...tail.toReversed());
      return (
        !isDevicePath(candidate) &&
        isWithinFolder(baseKey, normalizePathKey(candidate))
      );
    } catch {
      try {
        if ((await fs.promises.lstat(probe)).isSymbolicLink()) {
          return false;
        }
      } catch {}
      const parent = path.dirname(probe);
      if (parent === probe) {
        return false;
      }
      tail.push(path.basename(probe));
      probe = parent;
    }
  }
}

async function resolveAllowedUploadPath(
  rawPath: string,
  policy: UploadPolicy | undefined,
): Promise<string | undefined> {
  if (isDevicePath(rawPath)) {
    return undefined;
  }
  const resolvedPath = path.resolve(rawPath);
  if (isDevicePath(resolvedPath)) {
    return undefined;
  }
  if (policy === undefined) {
    try {
      return await fs.promises.realpath(resolvedPath);
    } catch {
      return resolvedPath;
    }
  }

  const directKey = normalizePathKey(resolvedPath);
  let directlyApproved = false;
  for (const approved of policy.approvedFiles) {
    if (normalizePathKey(approved) === directKey) {
      directlyApproved = true;
      break;
    }
  }

  const targetShare = uncShareRoot(rawPath) ?? uncShareRoot(resolvedPath);
  if (targetShare !== undefined && !directlyApproved) {
    const baseShare =
      policy.baseFolder === undefined
        ? undefined
        : uncShareRoot(policy.baseFolder);
    if (baseShare === undefined || baseShare !== targetShare) {
      return undefined;
    }
  }

  let targetReal: string;
  try {
    targetReal = await fs.promises.realpath(resolvedPath);
  } catch (error) {
    if (
      directlyApproved ||
      (policy.baseFolder !== undefined &&
        (await missingPathAllowedInBase(resolvedPath, policy.baseFolder)))
    ) {
      throw error;
    }
    return undefined;
  }
  if (isDevicePath(targetReal)) {
    return undefined;
  }
  if (directlyApproved) {
    return targetReal;
  }

  const realKey = normalizePathKey(targetReal);
  for (const approved of policy.approvedFiles) {
    try {
      const approvedReal = await fs.promises.realpath(approved);
      if (normalizePathKey(approvedReal) === realKey) {
        return targetReal;
      }
    } catch {
      void 0;
    }
  }

  if (policy.baseFolder !== undefined) {
    try {
      const baseReal = await fs.promises.realpath(policy.baseFolder);
      if (isWithinFolder(normalizePathKey(baseReal), realKey)) {
        return targetReal;
      }
    } catch {
      return undefined;
    }
  }

  return undefined;
}

async function readUploadFile(
  filePath: string,
  signal: AbortSignal,
  failureReason: () => 'cancelled' | 'timedOut',
  policy: UploadPolicy | undefined,
): Promise<Buffer> {
  if (signal.aborted) {
    const kind = failureReason();
    throw new SendFailure(kind, kind);
  }
  if (filePath.trim() === '') {
    throw new SendFailure('noFileSelected', 'No file selected');
  }
  const targetReal = await resolveAllowedUploadPath(filePath, policy);
  if (targetReal === undefined) {
    throw new SendFailure('fileNotAllowed', 'File path is not allowed');
  }
  const openFlags = fs.constants.O_RDONLY | (fs.constants.O_NONBLOCK ?? 0);
  const handle = await fs.promises.open(targetReal, openFlags);
  try {
    const stat = await handle.stat();
    if (!stat.isFile()) {
      throw new SendFailure(
        'notRegularFile',
        'Upload path is not a regular file',
      );
    }
    if (stat.size > maxUploadBytes) {
      throw new SendFailure(
        'fileTooLarge',
        'File exceeds the 64 MB upload limit',
      );
    }
    const chunks: Buffer[] = [];
    let total = 0;
    const scratch = Buffer.allocUnsafe(
      Math.min(64 * 1024, Math.max(4096, stat.size > 0 ? stat.size + 1 : 4096)),
    );
    for (;;) {
      if (signal.aborted) {
        const kind = failureReason();
        throw new SendFailure(kind, kind);
      }
      const { bytesRead } = await handle.read(scratch, 0, scratch.length, null);
      if (bytesRead === 0) {
        break;
      }
      total += bytesRead;
      if (total > maxUploadBytes) {
        throw new SendFailure(
          'fileTooLarge',
          'File exceeds the 64 MB upload limit',
        );
      }
      chunks.push(Buffer.from(scratch.subarray(0, bytesRead)));
    }
    return chunks.length === 1
      ? (chunks[0] ?? Buffer.alloc(0))
      : Buffer.concat(chunks, total);
  } finally {
    await handle.close();
  }
}

function stripHeaderBreaks(value: string): string {
  return value.replaceAll(/[\r\n\0]+/g, ' ');
}

function escapeQuotedHeader(value: string): string {
  return stripHeaderBreaks(value)
    .replaceAll('\\', '\\\\')
    .replaceAll('"', '\\"');
}

function inferPartMime(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  switch (ext) {
    case '.json':
      return 'application/json';
    case '.xml':
      return 'application/xml';
    case '.txt':
    case '.md':
    case '.csv':
      return 'text/plain';
    case '.html':
    case '.htm':
      return 'text/html';
    case '.png':
      return 'image/png';
    case '.jpg':
    case '.jpeg':
      return 'image/jpeg';
    case '.gif':
      return 'image/gif';
    case '.webp':
      return 'image/webp';
    case '.svg':
      return 'image/svg+xml';
    case '.pdf':
      return 'application/pdf';
    default:
      return 'application/octet-stream';
  }
}

async function buildMultipartPayload(
  parts: readonly ResolvedMultipartPart[],
  signal: AbortSignal,
  failureReason: () => 'cancelled' | 'timedOut',
  interpolateFile: ((text: string) => string) | undefined,
  policy: UploadPolicy | undefined,
): Promise<{ readonly boundary: string; readonly bytes: Buffer }> {
  const boundary = `----${brand.name}Boundary${randomBytes(12).toString('hex')}`;
  const chunks: Buffer[] = [];
  let totalBytes = 0;
  const pushChunk = (chunk: Buffer) => {
    totalBytes += chunk.length;
    if (totalBytes > maxUploadBytes) {
      throw new SendFailure(
        'payloadTooLarge',
        'Request payload exceeds the 64 MB upload limit',
      );
    }
    chunks.push(chunk);
  };
  for (const part of parts) {
    const safeName = escapeQuotedHeader(part.name);
    if (part.kind === 'file') {
      const fileBytes = await readUploadFile(
        part.value,
        signal,
        failureReason,
        policy,
      );
      const fileAttr =
        part.fileName !== undefined && part.fileName !== ''
          ? `; filename="${escapeQuotedHeader(part.fileName)}"`
          : '';
      const mime = stripHeaderBreaks(
        part.contentType !== '' ? part.contentType : inferPartMime(part.value),
      );
      pushChunk(
        Buffer.from(
          `--${boundary}\r\nContent-Disposition: form-data; name="${safeName}"${fileAttr}\r\nContent-Type: ${mime}\r\n\r\n`,
          'utf8',
        ),
      );
      pushChunk(
        part.interpolate === true && interpolateFile !== undefined
          ? Buffer.from(interpolateFile(fileBytes.toString('utf8')), 'utf8')
          : fileBytes,
      );
      pushChunk(Buffer.from('\r\n', 'utf8'));
    } else {
      const fileAttr =
        part.fileName !== undefined && part.fileName !== ''
          ? `; filename="${escapeQuotedHeader(part.fileName)}"`
          : '';
      const cleanCt = stripHeaderBreaks(part.contentType).trim();
      const ctLine = cleanCt !== '' ? `Content-Type: ${cleanCt}\r\n` : '';
      pushChunk(
        Buffer.from(
          `--${boundary}\r\nContent-Disposition: form-data; name="${safeName}"${fileAttr}\r\n${ctLine}\r\n${part.value}\r\n`,
          'utf8',
        ),
      );
    }
  }
  pushChunk(Buffer.from(`--${boundary}--\r\n`, 'utf8'));
  return { boundary, bytes: Buffer.concat(chunks, totalBytes) };
}

export async function materializeBody(
  body: ResolvedBody,
  headers: readonly ResolvedHeader[],
  signal: AbortSignal,
  failureReason: () => 'cancelled' | 'timedOut',
  interpolateFile?: (text: string) => string,
  policy?: UploadPolicy,
): Promise<{
  readonly payload: Buffer | undefined;
  readonly headers: ResolvedHeader[];
}> {
  const nextHeaders = [...headers];
  if (body.kind === 'none') {
    return { payload: undefined, headers: nextHeaders };
  }
  if (body.kind === 'bytes') {
    if (body.bytes.length > maxUploadBytes) {
      throw new SendFailure(
        'payloadTooLarge',
        'Request payload exceeds the 64 MB upload limit',
      );
    }
    return { payload: body.bytes, headers: nextHeaders };
  }
  if (body.kind === 'file') {
    const raw = await readUploadFile(body.path, signal, failureReason, policy);
    const interpolated =
      body.interpolate && interpolateFile !== undefined
        ? interpolateFile(raw.toString('utf8'))
        : undefined;
    const payload =
      body.graphql === true
        ? encodeGraphqlPayload(interpolated ?? raw.toString('utf8'))
        : interpolated !== undefined
          ? Buffer.from(interpolated, 'utf8')
          : raw;
    if (payload.length > maxUploadBytes) {
      throw new SendFailure(
        'payloadTooLarge',
        'Request payload exceeds the 64 MB upload limit',
      );
    }
    return { payload, headers: nextHeaders };
  }
  const built = await buildMultipartPayload(
    body.parts,
    signal,
    failureReason,
    interpolateFile,
    policy,
  );
  nextHeaders.push({
    name: 'Content-Type',
    value: `multipart/form-data; boundary=${built.boundary}`,
  });
  return { payload: built.bytes, headers: nextHeaders };
}
