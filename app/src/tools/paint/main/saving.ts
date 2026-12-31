import * as path from 'node:path';
import { matchesImageFormat } from '../../../lib/main/imageFormat';
import { fs } from '../../../lib/main/files';
import {
  KeptBeside,
  NoRoomToSave,
  ReadOnlyFile,
} from '../../../lib/main/fileSaving';
import { reasonOf } from '../../../lib/main/reasons';
import { timestampFileName } from '../../../lib/main/saveFolder';
import type { Store } from '../../../lib/main/stateStore';
import type { WatchFolder } from '../../../lib/main/watch';
import type { Size } from '../../../lib/shared/geometry';
import { maxImageSize } from '../../../lib/shared/images';
import { isPaintFile, paintImageType } from '../../../lib/shared/paintFiles';
import type { Sentence } from '../../../lib/shared/sentences';
import { strings } from '../../../lib/shared/strings';
import {
  postTool,
  type Page,
  type ShellAccess,
  type Tab,
} from '../../../shell/main/toolContract';
import { hasEdits, type PaintScene } from '../shared/canvas';
import { hasMetadata } from './imageMetadata';
import type { PaintSession, PaintSessions } from './sessions';

export interface ServedBase {
  readonly bytes: Uint8Array;
  readonly type: string;
  readonly version: string | undefined;
}

export interface HeldCapture {
  readonly bytes: Uint8Array;
  readonly stem: string;
  readonly name: string;
  readonly unsized?: true;
}

export interface PaintAccess {
  readonly realSize: () => boolean;
  readonly saveRealSize: (realSize: boolean) => Promise<void>;
  readonly store?: Store;
  readonly saveFolder: () => string;
  readonly saveFile: (file: string, bytes: Uint8Array) => Promise<unknown>;
  readonly copyImage?: (
    bytes: Uint8Array,
    options?: { readonly sanitize?: boolean },
  ) => Promise<void> | void;
  readonly readClipboardImage?: () => Promise<
    | {
        readonly bytes: Uint8Array;
        readonly width: number;
        readonly height: number;
      }
    | undefined
  >;
  readonly ensureFolder?: (folder: string) => Promise<void>;
  readonly readFile?: (file: string) => Promise<Buffer>;
  readonly statFile?: (file: string) => Promise<{
    readonly isFile: boolean;
    readonly size: number;
    readonly version: string;
  }>;
  readonly withMetadataOf?: (
    original: Uint8Array,
    rendered: Uint8Array,
    extension: string,
  ) => Promise<Uint8Array>;
  readonly exists?: (file: string) => Promise<boolean>;
  readonly watch?: WatchFolder;
  readonly hiddenParts?: (file: string) => Promise<readonly boolean[]>;
  readonly blankImage?: (size?: Size) => Uint8Array;
  readonly now?: () => Date;
}

export interface PaintSaveHost {
  readonly access: PaintAccess;
  readonly shell: () => ShellAccess;
  readonly sessions: PaintSessions;
  readonly captures: Map<string, HeldCapture>;
  readonly revisions: ReadonlyMap<string, number>;
  readonly paintTabOf: (tabId: string) => Tab | undefined;
  readonly lastVersion: (tabId: string) => string | undefined;
  readonly onDisk: Map<string, string>;
  readonly clearServedBase: (tabId: string) => void;
  readonly rememberServedBase: (tabId: string, base: ServedBase) => void;
  readonly bumpRevision: (tabId: string) => void;
  readonly reserveSavePath: (
    folder: string,
    extension: string,
    options: { readonly stem?: string; readonly at?: Date },
  ) => Promise<{ readonly path: string; readonly release: () => void }>;
  readonly postTabsToAll: () => void;
  readonly pagesShowing: (tabId: string) => Page[];
  readonly watchFile: (tabId: string, file: string) => void;
  readonly postPainting: (
    page: Page,
    tabId: string,
    reset?: boolean,
  ) => Promise<void>;
}

export async function defaultStatFile(file: string): Promise<{
  readonly isFile: boolean;
  readonly size: number;
  readonly version: string;
}> {
  const stats = await fs.promises.stat(file, { bigint: true });
  return {
    isFile: stats.isFile(),
    size: Number(stats.size),
    version: `${stats.ino}:${stats.mtimeNs}:${stats.size}`,
  };
}

export async function readBoundedImageFile(
  access: PaintAccess,
  file: string,
): Promise<
  | { readonly kind: 'ok'; readonly bytes: Uint8Array }
  | { readonly kind: 'tooLarge' }
  | { readonly kind: 'error'; readonly reason: ReturnType<typeof reasonOf> }
> {
  try {
    if (access.statFile !== undefined || access.readFile === undefined) {
      const statFile = access.statFile ?? defaultStatFile;
      const stats = await statFile(file);
      if (stats.size > maxImageSize) {
        return { kind: 'tooLarge' };
      }
    }
    const readFile =
      access.readFile ?? ((target: string) => fs.promises.readFile(target));
    const read = await readFile(file);
    if (read.byteLength > maxImageSize) {
      return { kind: 'tooLarge' };
    }
    return { kind: 'ok', bytes: new Uint8Array(read) };
  } catch (error) {
    return { kind: 'error', reason: reasonOf(error) };
  }
}

async function statVersion(
  access: PaintAccess,
  file: string,
): Promise<string | undefined> {
  const statFile = access.statFile ?? defaultStatFile;
  try {
    return (await statFile(file)).version;
  } catch {
    return undefined;
  }
}

function saveFailureOf(error: unknown): Sentence {
  return error instanceof ReadOnlyFile
    ? strings.paint.readOnly
    : error instanceof NoRoomToSave
      ? strings.paint.noRoom
      : error instanceof KeptBeside
        ? strings.paint.keptBeside(error.beside)
        : reasonOf(error);
}

function setVersionOnDisk(
  host: PaintSaveHost,
  tabId: string,
  version: string | undefined,
): void {
  if (version === undefined) {
    host.onDisk.delete(tabId);
  } else {
    host.onDisk.set(tabId, version);
  }
}

async function asksToSaveOver(
  host: PaintSaveHost,
  page: Page,
  tabId: string,
  file: string,
): Promise<boolean> {
  const known = host.onDisk.get(tabId);
  const version = await statVersion(host.access, file);
  if (known === undefined || version === undefined || version === known) {
    return false;
  }
  if (host.pagesShowing(tabId).includes(page)) {
    postTool.paint(page, { type: 'askChangedOnDisk', tab: tabId });
  } else {
    host.shell().notice(page, {
      level: 'error',
      message: strings.editor.askedInTab(file),
    });
  }
  return true;
}

function bytesToWrite(
  session: PaintSession | undefined,
  base: Uint8Array | undefined,
  rendered: Uint8Array | undefined,
  revision: number,
  mime: string,
  cleanAtStart = false,
): Uint8Array | undefined {
  if (rendered === undefined) {
    return !cleanAtStart &&
      session !== undefined &&
      (hasEdits(session) || session.revision !== revision)
      ? undefined
      : base;
  }
  return rendered.byteLength <= maxImageSize &&
    matchesImageFormat(rendered, mime)
    ? rendered
    : undefined;
}

async function withKeptMetadata(
  host: PaintSaveHost,
  source: string,
  mime: string,
  base: Uint8Array | undefined,
  hadMetadata: boolean,
  toWrite: Uint8Array,
): Promise<{
  readonly bytes: Uint8Array;
  readonly metadataLost?: Sentence;
}> {
  const { withMetadataOf } = host.access;
  if (withMetadataOf === undefined) {
    return { bytes: toWrite };
  }
  if (base === undefined) {
    return hadMetadata
      ? { bytes: toWrite, metadataLost: strings.paint.metadataChangedOnDisk }
      : { bytes: toWrite };
  }
  if (toWrite === base || !hasMetadata(base, mime)) {
    return { bytes: toWrite };
  }
  try {
    return {
      bytes: await withMetadataOf(base, toWrite, path.extname(source)),
    };
  } catch (error) {
    return { bytes: toWrite, metadataLost: reasonOf(error) };
  }
}

export async function saveInPlace(
  host: PaintSaveHost,
  page: Page,
  tabId: string,
  renderedBytes?: Uint8Array,
  revision?: number,
  overwrite = false,
): Promise<boolean> {
  const shell = host.shell();
  const source = host.paintTabOf(tabId)?.root;
  if (source === undefined) {
    return false;
  }
  const targetMime = paintImageType(source);
  if (!isPaintFile(source) || targetMime === undefined) {
    shell.notice(page, {
      level: 'error',
      message: strings.paint.unsupportedFormat(source),
    });
    return false;
  }
  const initialSession = host.sessions.ensure(tabId);
  const initialTargetRevision = revision ?? initialSession.revision;
  const cleanAtStart =
    renderedBytes === undefined &&
    !hasEdits(initialSession) &&
    initialSession.revision === initialTargetRevision;
  if (!overwrite && (await asksToSaveOver(host, page, tabId, source))) {
    return false;
  }
  const session = host.sessions.ensure(tabId);
  const targetRevision = initialTargetRevision;
  let baseBytes = session.baseBytes;
  let baseType = session.baseType;
  let baseVersion = session.baseVersion;
  if (baseBytes === undefined) {
    const known = host.onDisk.get(tabId);
    const matchesKnown =
      session.savedSize === undefined &&
      (renderedBytes === undefined ||
        known === undefined ||
        (!overwrite && (await statVersion(host.access, source)) === known));
    if (matchesKnown) {
      const read = await readBoundedImageFile(host.access, source);
      if (read.kind === 'tooLarge') {
        shell.notice(page, {
          level: 'error',
          message: strings.paint.tooLarge(source, maxImageSize / 1024 / 1024),
        });
        return false;
      }
      if (read.kind === 'error') {
        shell.notice(page, {
          level: 'error',
          message: strings.paint.couldNotRead(source, read.reason),
        });
        return false;
      }
      if (baseVersion === undefined) {
        const previousVersion = host.lastVersion(tabId);
        if (previousVersion !== undefined) {
          baseVersion = previousVersion;
        } else {
          const version = await statVersion(host.access, source);
          if (version !== undefined) {
            baseVersion = `${version}:${host.revisions.get(tabId) ?? 0}`;
          }
        }
      }
      baseBytes = read.bytes;
      baseType = targetMime;
      host.sessions.setHasMetadata(tabId, hasMetadata(read.bytes, targetMime));
    }
  }

  const picture = bytesToWrite(
    session,
    baseBytes,
    renderedBytes,
    targetRevision,
    targetMime,
    cleanAtStart,
  );
  if (picture === undefined) {
    shell.notice(page, {
      level: 'error',
      message: strings.paint.couldNotSave(source, strings.paint.renderFailed),
    });
    return false;
  }
  const kept = await withKeptMetadata(
    host,
    source,
    targetMime,
    baseBytes,
    host.sessions.hadMetadata(tabId),
    picture,
  );
  const toWrite = kept.bytes;
  try {
    await host.access.saveFile(source, toWrite);
  } catch (error) {
    shell.notice(page, {
      level: 'error',
      message: strings.paint.couldNotSave(source, saveFailureOf(error)),
    });
    return false;
  }
  if (host.paintTabOf(tabId) === undefined) {
    return false;
  }
  if (kept.metadataLost !== undefined) {
    if (baseBytes === undefined) {
      host.sessions.setHasMetadata(tabId, false);
    }
    shell.notice(page, {
      level: 'error',
      message: strings.paint.metadataLost(source, kept.metadataLost),
    });
  }
  const diskVersion = await statVersion(host.access, source);
  if (host.paintTabOf(tabId) === undefined) {
    return false;
  }
  setVersionOnDisk(host, tabId, diskVersion);
  session.savedRevision = targetRevision;
  const baked =
    hasEdits(session) &&
    baseBytes === undefined &&
    session.revision === targetRevision;
  if (baked) {
    session.objects = [];
    session.canvas = undefined;
    session.baseBytes = undefined;
    session.baseType = undefined;
    session.baseVersion = undefined;
    session.savedSize = undefined;
    session.savedRevision = session.revision;
    host.clearServedBase(tabId);
    host.bumpRevision(tabId);
    host.postTabsToAll();
    for (const shownPage of host.pagesShowing(tabId)) {
      await host.postPainting(shownPage, tabId, true);
    }
    shell.notice(page, {
      level: 'info',
      message: strings.paint.savedTo(source),
    });
    return true;
  }
  if (!hasEdits(session) && session.revision === session.savedRevision) {
    session.baseBytes = undefined;
    session.baseType = undefined;
    session.baseVersion = undefined;
    session.savedSize = undefined;
    if (baseBytes !== undefined && baseType !== undefined) {
      host.rememberServedBase(tabId, {
        bytes: baseBytes,
        type: baseType,
        version: baseVersion ?? host.lastVersion(tabId),
      });
    } else {
      host.clearServedBase(tabId);
    }
  } else {
    session.baseBytes = baseBytes;
    session.baseType = baseType;
    session.baseVersion = baseVersion;
    session.savedSize = toWrite.byteLength;
    host.clearServedBase(tabId);
  }
  host.postTabsToAll();
  for (const shownPage of host.pagesShowing(tabId)) {
    postTool.paint(shownPage, {
      type: 'saved',
      tab: tabId,
      savedRevision: session.savedRevision,
      size: toWrite.byteLength,
    });
  }
  shell.notice(page, {
    level: 'info',
    message: strings.paint.savedTo(source),
  });
  return true;
}

export async function saveToFolder(
  host: PaintSaveHost,
  page: Page,
  tabId: string,
  renderedBytes?: Uint8Array,
  revision?: number,
): Promise<boolean> {
  const shell = host.shell();
  const session = host.sessions.get(tabId);
  const targetRevision = revision ?? session?.revision ?? 0;
  const capture = host.captures.get(tabId);
  if (capture !== undefined) {
    const folder = host.access.saveFolder();
    let target = path.join(folder, capture.name);
    const toWrite = bytesToWrite(
      session,
      capture.bytes,
      renderedBytes,
      targetRevision,
      'image/png',
    );
    if (toWrite === undefined) {
      shell.notice(page, {
        level: 'error',
        message: strings.paint.couldNotSave(target, strings.paint.renderFailed),
      });
      return false;
    }
    let reserved:
      { readonly path: string; readonly release: () => void } | undefined;
    try {
      reserved = await host.reserveSavePath(folder, 'png', {
        stem: capture.stem,
      });
      target = reserved.path;
      await host.access.saveFile(target, toWrite);
      const diskVersion = await statVersion(host.access, target);
      if (
        host.captures.get(tabId) !== capture ||
        host.paintTabOf(tabId) === undefined
      ) {
        return false;
      }
      host.captures.delete(tabId);
      setVersionOnDisk(host, tabId, diskVersion);
      const latestSession = host.sessions.get(tabId);
      if (latestSession !== undefined) {
        latestSession.savedRevision = targetRevision;
        if (
          !hasEdits(latestSession) &&
          latestSession.revision === latestSession.savedRevision
        ) {
          latestSession.baseBytes = undefined;
          latestSession.baseType = undefined;
          latestSession.baseVersion = undefined;
          latestSession.savedSize = undefined;
        } else {
          latestSession.baseBytes = capture.bytes;
          latestSession.baseType = 'image/png';
          latestSession.baseVersion ??=
            host.lastVersion(tabId) ??
            `capture:${host.revisions.get(tabId) ?? 0}:${capture.bytes.byteLength}`;
          latestSession.savedSize = toWrite.byteLength;
        }
      }
      shell.setRoot(tabId, target);
    } catch (error) {
      shell.notice(page, {
        level: 'error',
        message: strings.paint.couldNotSave(target, saveFailureOf(error)),
      });
      return false;
    } finally {
      reserved?.release();
    }
    host.clearServedBase(tabId);
    host.postTabsToAll();
    const pages = host.pagesShowing(tabId);
    if (pages.length > 0) {
      host.watchFile(tabId, target);
    }
    for (const shownPage of pages) {
      await host.postPainting(shownPage, tabId);
    }
    shell.notice(page, {
      level: 'info',
      message: strings.paint.savedTo(target),
    });
    return true;
  }

  const source = host.paintTabOf(tabId)?.root;
  if (source === undefined) {
    return false;
  }
  const targetMime = paintImageType(source);
  if (!isPaintFile(source) || targetMime === undefined) {
    shell.notice(page, {
      level: 'error',
      message: strings.paint.unsupportedFormat(source),
    });
    return false;
  }
  let sourceBytes: Uint8Array | undefined;
  if (session?.baseBytes !== undefined) {
    sourceBytes = session.baseBytes;
  } else {
    const known = host.onDisk.get(tabId);
    const matchesKnown =
      session?.savedSize === undefined &&
      (renderedBytes === undefined ||
        known === undefined ||
        (await statVersion(host.access, source)) === known);
    if (matchesKnown) {
      const read = await readBoundedImageFile(host.access, source);
      if (read.kind === 'tooLarge') {
        shell.notice(page, {
          level: 'error',
          message: strings.paint.tooLarge(source, maxImageSize / 1024 / 1024),
        });
        return false;
      }
      if (read.kind === 'error') {
        shell.notice(page, {
          level: 'error',
          message: strings.paint.couldNotRead(source, read.reason),
        });
        return false;
      }
      sourceBytes = read.bytes;
      host.sessions.setHasMetadata(tabId, hasMetadata(read.bytes, targetMime));
    }
  }
  const extension = path.extname(source).slice(1).toLowerCase() || 'png';
  const folder = host.access.saveFolder();
  const at = (host.access.now ?? (() => new Date()))();
  let target = path.join(folder, timestampFileName(extension, at));
  const picture = bytesToWrite(
    session,
    sourceBytes,
    renderedBytes,
    targetRevision,
    targetMime,
  );
  if (picture === undefined) {
    shell.notice(page, {
      level: 'error',
      message: strings.paint.couldNotSave(target, strings.paint.renderFailed),
    });
    return false;
  }
  const kept = await withKeptMetadata(
    host,
    source,
    targetMime,
    sourceBytes,
    host.sessions.hadMetadata(tabId),
    picture,
  );
  const toWrite = kept.bytes;
  let reserved:
    { readonly path: string; readonly release: () => void } | undefined;
  let baked = false;
  try {
    reserved = await host.reserveSavePath(folder, extension, { at });
    target = reserved.path;
    await host.access.saveFile(target, toWrite);
    const diskVersion = await statVersion(host.access, target);
    if (host.paintTabOf(tabId) === undefined) {
      return false;
    }
    setVersionOnDisk(host, tabId, diskVersion);
    const latestSession = host.sessions.get(tabId);
    if (latestSession !== undefined) {
      latestSession.savedRevision = targetRevision;
      if (
        hasEdits(latestSession) &&
        sourceBytes === undefined &&
        latestSession.revision === targetRevision
      ) {
        baked = true;
        latestSession.objects = [];
        latestSession.canvas = undefined;
        latestSession.baseBytes = undefined;
        latestSession.baseType = undefined;
        latestSession.baseVersion = undefined;
        latestSession.savedSize = undefined;
        latestSession.savedRevision = latestSession.revision;
      } else if (
        !hasEdits(latestSession) &&
        latestSession.revision === latestSession.savedRevision
      ) {
        latestSession.baseBytes = undefined;
        latestSession.baseType = undefined;
        latestSession.baseVersion = undefined;
        latestSession.savedSize = undefined;
      } else {
        if (sourceBytes !== undefined) {
          latestSession.baseBytes ??= sourceBytes;
          latestSession.baseType ??= targetMime;
        }
        latestSession.baseVersion ??= host.lastVersion(tabId);
        latestSession.savedSize = toWrite.byteLength;
      }
    }
    shell.setRoot(tabId, target);
    if (baked) {
      host.bumpRevision(tabId);
    }
  } catch (error) {
    shell.notice(page, {
      level: 'error',
      message: strings.paint.couldNotSave(target, saveFailureOf(error)),
    });
    return false;
  } finally {
    reserved?.release();
  }
  if (kept.metadataLost !== undefined) {
    if (sourceBytes === undefined) {
      host.sessions.setHasMetadata(tabId, false);
    }
    shell.notice(page, {
      level: 'error',
      message: strings.paint.metadataLost(source, kept.metadataLost),
    });
  }
  host.clearServedBase(tabId);
  host.postTabsToAll();
  const pages = host.pagesShowing(tabId);
  if (pages.length > 0) {
    host.watchFile(tabId, target);
  }
  for (const shownPage of pages) {
    await host.postPainting(shownPage, tabId, baked);
  }
  shell.notice(page, {
    level: 'info',
    message: strings.paint.savedTo(target),
  });
  return true;
}

async function requestRenderedBytes(
  host: PaintSaveHost,
  page: Page,
  tabId: string,
  mimeType: string,
  { objects, canvas }: PaintScene,
): Promise<Uint8Array | undefined> {
  const shell = host.shell();
  const hostPage =
    !page.disposed && shell.holds(page, tabId)
      ? page
      : shell
          .pages()
          .find((each) => !each.disposed && shell.holds(each, tabId));
  const session = host.sessions.get(tabId);
  if (hostPage === undefined || session === undefined) {
    return undefined;
  }
  const capture = host.captures.get(tabId);
  const version =
    session.baseVersion ??
    (capture !== undefined
      ? `capture:${host.revisions.get(tabId) ?? 0}:${capture.bytes.byteLength}`
      : `render:${host.revisions.get(tabId) ?? 0}`);
  const { requestId, promise } = host.sessions.createRenderRequest(
    tabId,
    hostPage,
  );
  postTool.paint(hostPage, {
    type: 'requestRender',
    tab: tabId,
    requestId,
    mimeType,
    version,
    objects,
    ...(canvas !== undefined && { canvas }),
  });
  return promise;
}

export async function saveUnsavedNow(
  host: PaintSaveHost,
  page: Page,
  tabId: string,
): Promise<boolean> {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const capture = host.captures.get(tabId);
    const session = host.sessions.get(tabId);
    const edited = session !== undefined && hasEdits(session);
    if (capture !== undefined) {
      if (!edited) {
        return saveToFolder(host, page, tabId);
      }
      const targetRevision = session.revision;
      const { objects, canvas } = session;
      const rendered = await requestRenderedBytes(
        host,
        page,
        tabId,
        'image/png',
        { objects, canvas },
      );
      const latest = host.sessions.get(tabId);
      if (latest !== undefined && latest.revision !== targetRevision) {
        continue;
      }
      return saveToFolder(host, page, tabId, rendered, targetRevision);
    }
    if (!host.sessions.isDirty(tabId)) {
      return true;
    }
    const source = host.paintTabOf(tabId)?.root;
    if (source === undefined) {
      return true;
    }
    if (!edited) {
      return saveInPlace(host, page, tabId, undefined, session?.revision);
    }
    const targetRevision = session.revision;
    const { objects, canvas } = session;
    const mimeType = paintImageType(source) ?? 'image/png';
    const rendered = await requestRenderedBytes(host, page, tabId, mimeType, {
      objects,
      canvas,
    });
    const latest = host.sessions.get(tabId);
    if (latest !== undefined && latest.revision !== targetRevision) {
      continue;
    }
    return saveInPlace(host, page, tabId, rendered, targetRevision);
  }
  return false;
}
