import * as path from 'node:path';
import { matchesImageFormat } from '../../../lib/main/imageFormat';
import { fs } from '../../../lib/main/files';
import { reasonOf } from '../../../lib/main/reasons';
import { nextSavePath, timestampFileName } from '../../../lib/main/saveFolder';
import type { Store } from '../../../lib/main/stateStore';
import type { WatchFolder } from '../../../lib/main/watch';
import type { Size } from '../../../lib/shared/geometry';
import { maxImageSize } from '../../../lib/shared/images';
import { isPaintFile, paintImageType } from '../../../lib/shared/paintFiles';
import { strings } from '../../../lib/shared/strings';
import {
  postTool,
  type Page,
  type ShellAccess,
  type Tab,
} from '../../../shell/main/toolContract';
import { hasEdits, type PaintScene } from '../shared/canvas';
import type { PaintSessions } from './sessions';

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
  readonly clearServedBase: (tabId: string) => void;
  readonly postTabsToAll: () => void;
  readonly pagesShowing: (tabId: string) => Page[];
  readonly watchFile: (tabId: string, file: string) => void;
  readonly postPainting: (page: Page, tabId: string) => Promise<void>;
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

export async function saveInPlace(
  host: PaintSaveHost,
  page: Page,
  tabId: string,
  renderedBytes?: Uint8Array,
  revision?: number,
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
  const session = host.sessions.ensure(tabId);
  const edited = hasEdits(session);
  const targetRevision = revision ?? session.revision;
  let baseBytes = session.baseBytes;
  let baseType = session.baseType;
  let baseVersion = session.baseVersion;
  if (baseBytes === undefined) {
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
  }

  const toWrite = edited ? renderedBytes : baseBytes;
  if (
    toWrite === undefined ||
    (edited &&
      (toWrite.byteLength > maxImageSize ||
        !matchesImageFormat(toWrite, targetMime)))
  ) {
    shell.notice(page, {
      level: 'error',
      message: strings.paint.couldNotSave(source, strings.paint.renderFailed),
    });
    return false;
  }
  try {
    await host.access.saveFile(source, toWrite);
  } catch (error) {
    shell.notice(page, {
      level: 'error',
      message: strings.paint.couldNotSave(source, reasonOf(error)),
    });
    return false;
  }
  if (host.paintTabOf(tabId) === undefined) {
    return false;
  }
  session.lastSavedVersion = await statVersion(host.access, source);
  session.savedRevision = targetRevision;
  if (!hasEdits(session) && session.revision === session.savedRevision) {
    session.baseBytes = undefined;
    session.baseType = undefined;
    session.baseVersion = undefined;
    session.savedSize = undefined;
  } else {
    session.baseBytes = baseBytes;
    session.baseType = baseType;
    session.baseVersion = baseVersion;
    session.savedSize = toWrite.byteLength;
  }
  host.clearServedBase(tabId);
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
  const ensureFolder =
    host.access.ensureFolder ??
    (async (folder: string) => {
      await fs.promises.mkdir(folder, { recursive: true });
    });
  const session = host.sessions.get(tabId);
  const edited = host.sessions.hasEdits(tabId);
  const targetRevision = revision ?? session?.revision ?? 0;
  const capture = host.captures.get(tabId);
  if (capture !== undefined) {
    const folder = host.access.saveFolder();
    let target = path.join(folder, capture.name);
    const toWrite = edited ? renderedBytes : capture.bytes;
    if (
      toWrite === undefined ||
      (edited &&
        (toWrite.byteLength > maxImageSize ||
          !matchesImageFormat(toWrite, 'image/png')))
    ) {
      shell.notice(page, {
        level: 'error',
        message: strings.paint.couldNotSave(target, strings.paint.renderFailed),
      });
      return false;
    }
    try {
      await ensureFolder(folder);
      target = await nextSavePath(folder, 'png', {
        stem: capture.stem,
        ...(host.access.exists !== undefined && { exists: host.access.exists }),
      });
      await host.access.saveFile(target, toWrite);
    } catch (error) {
      shell.notice(page, {
        level: 'error',
        message: strings.paint.couldNotSave(target, reasonOf(error)),
      });
      return false;
    }
    if (host.captures.get(tabId) !== capture) {
      return false;
    }
    host.captures.delete(tabId);
    const latestSession = host.sessions.get(tabId);
    if (latestSession !== undefined) {
      latestSession.lastSavedVersion = await statVersion(host.access, target);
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
  let sourceBytes: Uint8Array;
  if (session?.baseBytes !== undefined) {
    sourceBytes = session.baseBytes;
  } else {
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
  }
  const extension = path.extname(source).slice(1).toLowerCase() || 'png';
  const folder = host.access.saveFolder();
  const at = (host.access.now ?? (() => new Date()))();
  let target = path.join(folder, timestampFileName(extension, at));
  const toWrite = edited ? renderedBytes : sourceBytes;
  if (
    toWrite === undefined ||
    (edited &&
      (toWrite.byteLength > maxImageSize ||
        !matchesImageFormat(toWrite, targetMime)))
  ) {
    shell.notice(page, {
      level: 'error',
      message: strings.paint.couldNotSave(target, strings.paint.renderFailed),
    });
    return false;
  }
  try {
    await ensureFolder(folder);
    target = await nextSavePath(folder, extension, {
      at,
      ...(host.access.exists !== undefined && { exists: host.access.exists }),
    });
    await host.access.saveFile(target, toWrite);
  } catch (error) {
    shell.notice(page, {
      level: 'error',
      message: strings.paint.couldNotSave(target, reasonOf(error)),
    });
    return false;
  }
  if (host.paintTabOf(tabId) === undefined) {
    return false;
  }
  const latestSession = host.sessions.get(tabId);
  if (latestSession !== undefined) {
    latestSession.lastSavedVersion = await statVersion(host.access, target);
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
      latestSession.baseBytes ??= sourceBytes;
      latestSession.baseType ??= targetMime;
      latestSession.baseVersion ??= host.lastVersion(tabId);
      latestSession.savedSize = toWrite.byteLength;
    }
  }
  shell.setRoot(tabId, target);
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
