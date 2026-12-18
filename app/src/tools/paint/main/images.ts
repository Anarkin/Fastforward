import * as path from 'node:path';
import { fs } from '../../../lib/main/files';
import { reasonOf } from '../../../lib/main/reasons';
import { maxImageSize } from '../../../lib/shared/images';
import { isPaintFile, paintImageType } from '../../../lib/shared/paintFiles';
import { hasEdits } from '../shared/canvas';
import {
  postTool,
  type Page,
  type ShellAccess,
  type Tab,
} from '../../../shell/main/toolContract';
import { strings } from '../../../lib/shared/strings';
import { paintedAssetOf, paintedTabOf } from '../shared/images';
import { hasMetadata } from './imageMetadata';
import {
  defaultStatFile,
  type HeldCapture,
  type PaintAccess,
  type ServedBase,
} from './saving';
import type { PaintSessions } from './sessions';

export class ServedBaseCache {
  private readonly items = new Map<string, ServedBase>();

  get(tabId: string): ServedBase | undefined {
    return this.items.get(tabId);
  }

  delete(tabId: string): void {
    this.items.delete(tabId);
  }

  clear(): void {
    this.items.clear();
  }

  remember(
    tabId: string,
    base: ServedBase,
    shownTabs: ReadonlySet<string>,
    onEvict?: (tabId: string) => void,
  ): void {
    this.items.delete(tabId);
    this.items.set(tabId, base);
    let total = 0;
    for (const entry of this.items.values()) {
      total += entry.bytes.byteLength;
    }
    if (total <= maxImageSize) {
      return;
    }
    for (const [key, entry] of this.items) {
      if (total <= maxImageSize) {
        break;
      }
      if (key === tabId || shownTabs.has(key)) {
        continue;
      }
      this.items.delete(key);
      total -= entry.bytes.byteLength;
      onEvict?.(key);
    }
  }
}

const notFound = () => new Response(null, { status: 404 });

export async function servePaintedImage({
  url,
  access,
  sessions,
  captures,
  servedBases,
  shownTabs,
  paintTabOf,
  lastVersion,
  onEvictBase,
}: {
  readonly url: URL;
  readonly access: PaintAccess;
  readonly sessions: PaintSessions;
  readonly captures: ReadonlyMap<string, HeldCapture>;
  readonly servedBases: ServedBaseCache;
  readonly shownTabs: () => ReadonlySet<string>;
  readonly paintTabOf: (tabId: string) => Tab | undefined;
  readonly lastVersion: (tabId: string) => string | undefined;
  readonly onEvictBase?: (tabId: string) => void;
}): Promise<Response> {
  const tabId = paintedTabOf(url);
  const tab = tabId === undefined ? undefined : paintTabOf(tabId);
  if (tab === undefined) {
    return notFound();
  }
  const assetId = paintedAssetOf(url);
  if (assetId !== undefined) {
    const asset = sessions.getAsset(tab.id, assetId);
    return asset === undefined
      ? notFound()
      : new Response(new Uint8Array(asset), {
          headers: {
            'content-type': 'image/png',
            'cache-control': 'no-store',
          },
        });
  }
  const capture = captures.get(tab.id);
  if (capture !== undefined) {
    return new Response(new Uint8Array(capture.bytes), {
      headers: { 'content-type': 'image/png', 'cache-control': 'no-store' },
    });
  }
  const session = sessions.get(tab.id);
  if (session?.baseBytes !== undefined && session.baseType !== undefined) {
    return new Response(new Uint8Array(session.baseBytes), {
      headers: {
        'content-type': session.baseType,
        'cache-control': 'no-store',
      },
    });
  }
  const file = tab.root;
  const type = file === undefined ? undefined : paintImageType(file);
  if (file === undefined || type === undefined || !path.isAbsolute(file)) {
    return notFound();
  }
  const statFile = access.statFile ?? defaultStatFile;
  const readFile =
    access.readFile ?? ((target: string) => fs.promises.readFile(target));
  const versionBefore = lastVersion(tab.id);
  try {
    const stats = await statFile(file);
    if (!stats.isFile) {
      return notFound();
    }
    if (stats.size > maxImageSize) {
      return new Response(null, { status: 413 });
    }
    const body = await readFile(file);
    if (body.byteLength > maxImageSize) {
      return new Response(null, { status: 413 });
    }
    const bytes = new Uint8Array(body);
    if (
      paintTabOf(tab.id)?.root === file &&
      lastVersion(tab.id) === versionBefore &&
      sessions.get(tab.id)?.baseBytes === undefined
    ) {
      sessions.setHasMetadata(tab.id, hasMetadata(bytes, type));
      servedBases.remember(
        tab.id,
        {
          bytes,
          type,
          version: versionBefore,
        },
        shownTabs(),
        onEvictBase,
      );
    }
    return new Response(bytes, {
      headers: { 'content-type': type, 'cache-control': 'no-store' },
    });
  } catch {
    return notFound();
  }
}

function keepDirtyPainting({
  shell,
  sessions,
  revisions,
  lastVersions,
  page,
  tabId,
  file,
  hidden,
  externalTag,
  fromWatch,
  reset,
}: {
  readonly shell: ShellAccess;
  readonly sessions: PaintSessions;
  readonly revisions: ReadonlyMap<string, number>;
  readonly lastVersions: Map<string, string>;
  readonly page: Page;
  readonly tabId: string;
  readonly file: string;
  readonly hidden: readonly boolean[];
  readonly externalTag: string;
  readonly fromWatch: boolean;
  readonly reset: boolean;
}): boolean {
  const existing = sessions.get(tabId);
  if (existing === undefined || !sessions.isDirty(tabId)) {
    return false;
  }
  if (fromWatch) {
    if (existing.warnedExternalVersion !== externalTag) {
      existing.warnedExternalVersion = externalTag;
      shell.notice(page, {
        level: 'info',
        message: strings.editor.changedOutside(file),
      });
    }
    return true;
  }
  if (existing.baseBytes === undefined) {
    return false;
  }
  const version =
    existing.baseVersion ??
    lastVersions.get(tabId) ??
    `dirty:${revisions.get(tabId) ?? 0}`;
  existing.baseVersion = version;
  lastVersions.set(tabId, version);
  postTool.paint(page, {
    type: 'painting',
    tab: tabId,
    file,
    size: existing.savedSize ?? existing.baseBytes.byteLength,
    version,
    hidden,
    objects: existing.objects,
    ...(existing.canvas !== undefined && { canvas: existing.canvas }),
    revision: existing.revision,
    savedRevision: existing.savedRevision,
    ...(reset && { reset: true as const }),
  });
  return true;
}

export async function postTabPainting({
  access,
  shell,
  shown,
  captures,
  sessions,
  servedBases,
  revisions,
  lastVersions,
  onDisk,
  paintTabOf,
  captureDisplayPath,
  page,
  tabId,
  refresh = false,
  fromWatch = false,
  reset = false,
}: {
  readonly access: PaintAccess;
  readonly shell: ShellAccess;
  readonly shown: ReadonlyMap<Page, string>;
  readonly captures: ReadonlyMap<string, HeldCapture>;
  readonly sessions: PaintSessions;
  readonly servedBases: ServedBaseCache;
  readonly revisions: Map<string, number>;
  readonly lastVersions: Map<string, string>;
  readonly onDisk: Map<string, string>;
  readonly paintTabOf: (tabId: string) => Tab | undefined;
  readonly captureDisplayPath: (capture: HeldCapture) => string;
  readonly page: Page;
  readonly tabId: string;
  readonly refresh?: boolean;
  readonly fromWatch?: boolean;
  readonly reset?: boolean;
}): Promise<void> {
  const capture = captures.get(tabId);
  if (capture !== undefined) {
    if (capture.unsized === true) {
      return;
    }
    const file = captureDisplayPath(capture);
    const revision = revisions.get(tabId) ?? 0;
    if (shown.get(page) !== tabId) {
      return;
    }
    const session = sessions.get(tabId);
    const version =
      session?.baseVersion ?? `capture:${revision}:${capture.bytes.byteLength}`;
    lastVersions.set(tabId, version);
    postTool.paint(page, {
      type: 'painting',
      tab: tabId,
      file,
      unsaved: true,
      size: capture.bytes.byteLength,
      version,
      objects: session?.objects ?? [],
      ...(session?.canvas !== undefined && { canvas: session.canvas }),
      revision: session?.revision ?? 0,
      savedRevision: session?.savedRevision ?? 0,
      ...(reset && { reset: true as const }),
    });
    return;
  }
  const tab = paintTabOf(tabId);
  const file = tab?.root;
  if (file === undefined) {
    return;
  }
  let revision = revisions.get(tabId) ?? 0;
  if (refresh && !sessions.isDirty(tabId)) {
    revision += 1;
    revisions.set(tabId, revision);
  }
  const hiddenPromise =
    access.hiddenParts?.(file).catch(() => []) ?? Promise.resolve([]);
  if (!isPaintFile(file)) {
    const hidden = await hiddenPromise;
    if (shown.get(page) === tabId) {
      postTool.paint(page, {
        type: 'painting',
        tab: tabId,
        file,
        hidden,
        error: strings.paint.unsupportedFormat(file),
      });
    }
    return;
  }
  const keepDirty = (hidden: readonly boolean[], externalTag: string) =>
    keepDirtyPainting({
      shell,
      sessions,
      revisions,
      lastVersions,
      page,
      tabId,
      file,
      hidden,
      externalTag,
      fromWatch,
      reset,
    });
  const statFile = access.statFile ?? defaultStatFile;
  try {
    const [stats, hidden] = await Promise.all([statFile(file), hiddenPromise]);
    if (shown.get(page) !== tabId) {
      return;
    }
    if (!stats.isFile) {
      if (keepDirty(hidden, 'not-file')) {
        return;
      }
      postTool.paint(page, {
        type: 'painting',
        tab: tabId,
        file,
        hidden,
        error: strings.editor.folder(file),
      });
      return;
    }
    if (stats.size > maxImageSize) {
      if (keepDirty(hidden, `too-large:${stats.size}`)) {
        return;
      }
      postTool.paint(page, {
        type: 'painting',
        tab: tabId,
        file,
        size: stats.size,
        hidden,
        error: strings.paint.tooLarge(file, maxImageSize / 1024 / 1024),
      });
      return;
    }
    const existing = sessions.get(tabId);
    const known = onDisk.get(tabId);
    if (fromWatch && existing !== undefined && known === stats.version) {
      return;
    }
    const changed = known !== undefined && known !== stats.version;
    if (existing !== undefined && sessions.isDirty(tabId)) {
      if (changed && existing.warnedExternalVersion !== stats.version) {
        existing.warnedExternalVersion = stats.version;
        shell.notice(page, {
          level: 'info',
          message: strings.editor.changedOutside(file),
        });
      }
      if (fromWatch) {
        return;
      }
    } else {
      if ((fromWatch && known !== stats.version) || changed || refresh) {
        servedBases.delete(tabId);
        sessions.delete(tabId);
      }
      onDisk.set(tabId, stats.version);
    }
    const session = sessions.get(tabId);
    const version =
      session !== undefined &&
      (session.baseBytes !== undefined ||
        sessions.isDirty(tabId) ||
        hasEdits(session) ||
        session.savedSize !== undefined) &&
      session.baseVersion !== undefined
        ? session.baseVersion
        : `${stats.version}:${revision}`;
    if (session !== undefined) {
      session.baseVersion = version;
    }
    lastVersions.set(tabId, version);
    postTool.paint(page, {
      type: 'painting',
      tab: tabId,
      file,
      size: session?.savedSize ?? stats.size,
      version,
      hidden,
      objects: session?.objects ?? [],
      ...(session?.canvas !== undefined && { canvas: session.canvas }),
      revision: session?.revision ?? 0,
      savedRevision: session?.savedRevision ?? 0,
      ...(reset && { reset: true as const }),
    });
  } catch (error) {
    const hidden = await hiddenPromise;
    if (shown.get(page) === tabId) {
      if (keepDirty(hidden, 'unreadable')) {
        return;
      }
      onDisk.delete(tabId);
      postTool.paint(page, {
        type: 'painting',
        tab: tabId,
        file,
        hidden,
        error: strings.paint.couldNotRead(file, reasonOf(error)),
      });
    }
  }
}
