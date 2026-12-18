import { maxImageSize } from '../../../lib/shared/images';
import type { Page } from '../../../shell/main/toolContract';
import { hasEdits, type PaintCanvas } from '../shared/canvas';
import type { PaintObject } from '../shared/objects';

export interface PaintSession {
  objects: readonly PaintObject[];
  canvas?: PaintCanvas | undefined;
  revision: number;
  savedRevision: number;
  baseBytes?: Uint8Array | undefined;
  baseType?: string | undefined;
  baseVersion?: string | undefined;
  warnedExternalVersion?: string | undefined;
  savedSize?: number | undefined;
  readonly assets: Map<string, Uint8Array>;
  readonly assetDigests: Map<string, string>;
}

interface PendingRender {
  readonly tabId: string;
  readonly hostPage?: Page | undefined;
  readonly resolve: (bytes: Uint8Array | undefined) => void;
  readonly timer: ReturnType<typeof setTimeout>;
}

const renderTimeoutMs = 10_000;
const maxAssetsPerTab = 64;
const maxAssetBytesPerTab = maxImageSize;
const maxTotalRunBytesAllTabs = 128 * 1024 * 1024;

function runBytesOf(objects: readonly PaintObject[]): number {
  let total = 0;
  for (const object of objects) {
    if (object.type === 'fill') {
      total += object.runs.byteLength;
    }
  }
  return total;
}

function assetBytesOf(session: PaintSession): number {
  let total = 0;
  for (const bytes of session.assets.values()) {
    total += bytes.byteLength;
  }
  return total;
}

function liveAssetIdsOf(session: PaintSession): Set<string> {
  const used = new Set<string>();
  for (const object of session.objects) {
    if (object.type === 'image') {
      used.add(object.assetId);
    }
  }
  return used;
}

function digestOfAsset(
  session: PaintSession,
  assetId: string,
): string | undefined {
  for (const [digest, id] of session.assetDigests) {
    if (id === assetId) {
      return digest;
    }
  }
  return undefined;
}

function makeRoomForAsset(session: PaintSession, neededBytes: number): boolean {
  let totalBytes = assetBytesOf(session);
  if (
    session.assets.size < maxAssetsPerTab &&
    totalBytes + neededBytes <= maxAssetBytesPerTab
  ) {
    return true;
  }
  const live = liveAssetIdsOf(session);
  for (const [assetId, bytes] of session.assets) {
    if (live.has(assetId)) {
      continue;
    }
    session.assets.delete(assetId);
    totalBytes -= bytes.byteLength;
    const digest = digestOfAsset(session, assetId);
    if (digest !== undefined) {
      session.assetDigests.delete(digest);
    }
    if (
      session.assets.size < maxAssetsPerTab &&
      totalBytes + neededBytes <= maxAssetBytesPerTab
    ) {
      return true;
    }
  }
  return (
    session.assets.size < maxAssetsPerTab &&
    totalBytes + neededBytes <= maxAssetBytesPerTab
  );
}

export class PaintSessions {
  private readonly items = new Map<string, PaintSession>();
  private readonly metadataTabs = new Set<string>();
  private readonly renders = new Map<string, PendingRender>();
  private nextRequestId = 1;
  private nextAssetId = 1;

  get(tabId: string): PaintSession | undefined {
    return this.items.get(tabId);
  }

  setHasMetadata(tabId: string, has: boolean): void {
    if (has) {
      this.metadataTabs.add(tabId);
    } else {
      this.metadataTabs.delete(tabId);
    }
  }

  hadMetadata(tabId: string): boolean {
    return this.metadataTabs.has(tabId);
  }

  withinRunBudget(tabId: string, objects: readonly PaintObject[]): boolean {
    let total = runBytesOf(objects);
    for (const [id, session] of this.items) {
      if (id !== tabId) {
        total += runBytesOf(session.objects);
      }
      if (total > maxTotalRunBytesAllTabs) {
        return false;
      }
    }
    return total <= maxTotalRunBytesAllTabs;
  }

  ensure(tabId: string): PaintSession {
    let session = this.items.get(tabId);
    if (session === undefined) {
      session = {
        objects: [],
        revision: 0,
        savedRevision: 0,
        assets: new Map(),
        assetDigests: new Map(),
      };
      this.items.set(tabId, session);
    }
    return session;
  }

  isDirty(tabId: string): boolean {
    const session = this.items.get(tabId);
    return session !== undefined && session.revision !== session.savedRevision;
  }

  hasEdits(tabId: string): boolean {
    const session = this.items.get(tabId);
    return session !== undefined && hasEdits(session);
  }

  addAsset(
    tabId: string,
    bytes: Uint8Array,
    digest: string,
  ): string | undefined {
    if (bytes.byteLength === 0 || bytes.byteLength > maxImageSize) {
      return undefined;
    }
    const session = this.ensure(tabId);
    const existing = session.assetDigests.get(digest);
    if (existing !== undefined && session.assets.has(existing)) {
      return existing;
    }
    if (!makeRoomForAsset(session, bytes.byteLength)) {
      return undefined;
    }
    const assetId = `a${this.nextAssetId++}`;
    session.assets.set(assetId, bytes);
    session.assetDigests.set(digest, assetId);
    return assetId;
  }

  getAsset(tabId: string, assetId: string): Uint8Array | undefined {
    return this.items.get(tabId)?.assets.get(assetId);
  }

  ensureSharedAsset(
    targetTabId: string,
    assetId: string,
    allowedSourceTabs: ReadonlySet<string>,
  ): 'ok' | 'missing' | 'limit' {
    const target = this.ensure(targetTabId);
    if (target.assets.has(assetId)) {
      return 'ok';
    }
    for (const sourceTabId of allowedSourceTabs) {
      if (sourceTabId === targetTabId) {
        continue;
      }
      const source = this.items.get(sourceTabId);
      const bytes = source?.assets.get(assetId);
      if (source === undefined || bytes === undefined) {
        continue;
      }
      if (!makeRoomForAsset(target, bytes.byteLength)) {
        return 'limit';
      }
      target.assets.set(assetId, bytes);
      const digest = digestOfAsset(source, assetId);
      if (digest !== undefined && !target.assetDigests.has(digest)) {
        target.assetDigests.set(digest, assetId);
      }
      return 'ok';
    }
    return 'missing';
  }

  shareAssets(
    targetTabId: string,
    objects: readonly PaintObject[],
    allowedSourceTabs: ReadonlySet<string>,
  ): void {
    for (const object of objects) {
      if (object.type !== 'image') {
        continue;
      }
      if (
        this.ensureSharedAsset(
          targetTabId,
          object.assetId,
          allowedSourceTabs,
        ) === 'limit'
      ) {
        return;
      }
    }
  }

  delete(tabId: string): void {
    this.items.delete(tabId);
    this.metadataTabs.delete(tabId);
    this.cancelRendersForTab(tabId);
  }

  clear(): void {
    this.items.clear();
    this.metadataTabs.clear();
    for (const [id, pending] of this.renders) {
      clearTimeout(pending.timer);
      this.renders.delete(id);
      pending.resolve(undefined);
    }
  }

  createRenderRequest(
    tabId: string,
    hostPage?: Page,
    timeoutMs = renderTimeoutMs,
  ): {
    readonly requestId: string;
    readonly promise: Promise<Uint8Array | undefined>;
  } {
    const requestId = `r${this.nextRequestId++}`;
    const promise = new Promise<Uint8Array | undefined>((resolve) => {
      const timer = setTimeout(() => {
        if (this.renders.delete(requestId)) {
          resolve(undefined);
        }
      }, timeoutMs);
      this.renders.set(requestId, { tabId, hostPage, resolve, timer });
    });
    return { requestId, promise };
  }

  resolveRender(
    tabId: string,
    requestId: string,
    bytes: Uint8Array | undefined,
  ): void {
    const pending = this.renders.get(requestId);
    if (pending === undefined || pending.tabId !== tabId) {
      return;
    }
    clearTimeout(pending.timer);
    this.renders.delete(requestId);
    pending.resolve(bytes);
  }

  cancelRendersForPage(page: Page): void {
    for (const [id, pending] of this.renders) {
      if (pending.hostPage === page) {
        clearTimeout(pending.timer);
        this.renders.delete(id);
        pending.resolve(undefined);
      }
    }
  }

  private cancelRendersForTab(tabId: string): void {
    for (const [id, pending] of this.renders) {
      if (pending.tabId === tabId) {
        clearTimeout(pending.timer);
        this.renders.delete(id);
        pending.resolve(undefined);
      }
    }
  }
}
