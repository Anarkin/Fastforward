import * as path from 'node:path';
import { fs } from '../../../lib/main/files';
import { maxImageSize } from '../../../lib/shared/images';
import { paintImageType } from '../../../lib/shared/paintFiles';
import {
  postTool,
  type Page,
  type ShellAccess,
  type Tab,
} from '../../../shell/main/toolContract';
import { strings } from '../../../lib/shared/strings';
import { paintedAssetOf, paintedTabOf } from '../shared/images';
import { defaultStatFile, type HeldCapture, type PaintAccess } from './saving';
import type { PaintSessions } from './sessions';

export interface ServedBase {
  readonly bytes: Uint8Array;
  readonly type: string;
  readonly version: string | undefined;
}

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
}: {
  readonly url: URL;
  readonly access: PaintAccess;
  readonly sessions: PaintSessions;
  readonly captures: ReadonlyMap<string, HeldCapture>;
  readonly servedBases: ServedBaseCache;
  readonly shownTabs: () => ReadonlySet<string>;
  readonly paintTabOf: (tabId: string) => Tab | undefined;
  readonly lastVersion: (tabId: string) => string | undefined;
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
    if (paintTabOf(tab.id)?.root === file) {
      servedBases.remember(
        tab.id,
        {
          bytes,
          type,
          version: lastVersion(tab.id),
        },
        shownTabs(),
      );
    }
    return new Response(bytes, {
      headers: { 'content-type': type, 'cache-control': 'no-store' },
    });
  } catch {
    return notFound();
  }
}

export function keepDirtyPainting({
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
    revision: existing.revision,
    savedRevision: existing.savedRevision,
  });
  return true;
}
