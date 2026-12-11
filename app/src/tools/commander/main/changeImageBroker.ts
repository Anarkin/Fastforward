import { randomBytes, randomUUID } from 'node:crypto';
import { fileResponse } from '../../../lib/main/fileRanges';
import { fs } from '../../../lib/main/files';
import { maxImageSize } from '../../../lib/shared/images';
import { postTool, type Page } from '../../../shell/main/toolContract';
import {
  changeImageRequestOf,
  changeImageUrl,
  type ImageOutputMime,
} from '../shared/imagePlan';
import type { CommanderToHost } from '../shared/protocol';

const defaultRenderTimeoutMs = 60_000;

export interface SourceSnapshot {
  readonly dev: bigint;
  readonly ino: bigint;
  readonly nlink: bigint;
  readonly mode: number;
  readonly size: bigint;
  readonly mtimeNs: bigint;
  readonly modifiedMs: number;
  readonly createdMs: number;
}

interface ActiveImageToken {
  readonly tab: string;
  readonly sourceFull: string;
  readonly sourceMime: string;
  readonly snapshot?: SourceSnapshot | undefined;
}

export interface RenderReply {
  readonly ok: boolean;
  readonly bytes?: Uint8Array | undefined;
  readonly width?: number | undefined;
  readonly height?: number | undefined;
  readonly error?: string | undefined;
}

interface PendingRender {
  readonly tab: string;
  readonly page: Page;
  readonly token: string;
  readonly resolve: (reply: RenderReply) => void;
  readonly reject: (error: Error) => void;
}

export function abortedError(): Error {
  return Object.assign(new Error('Image processing aborted.'), {
    name: 'AbortError',
  });
}

export function isAbort(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError';
}

export class ChangeImageBroker {
  private readonly tokens = new Map<string, ActiveImageToken>();
  private readonly pending = new Map<string, PendingRender>();

  constructor(private readonly renderTimeoutMs = defaultRenderTimeoutMs) {}

  async serve(url: URL): Promise<Response> {
    const req = changeImageRequestOf(url);
    if (req === undefined) {
      return new Response(null, { status: 404 });
    }
    const entry = this.tokens.get(req.token);
    if (entry === undefined || entry.tab !== req.tab) {
      return new Response(null, { status: 404 });
    }
    this.tokens.delete(req.token);
    try {
      const stat = await fs.promises.lstat(entry.sourceFull, { bigint: true });
      if (
        stat.isSymbolicLink() ||
        !stat.isFile() ||
        Number(stat.size) > maxImageSize
      ) {
        return new Response(null, { status: 404 });
      }
      if (
        entry.snapshot !== undefined &&
        (stat.ino !== entry.snapshot.ino ||
          stat.size !== entry.snapshot.size ||
          stat.mtimeNs !== entry.snapshot.mtimeNs)
      ) {
        return new Response(null, { status: 404 });
      }
    } catch {
      return new Response(null, { status: 404 });
    }
    return fileResponse(entry.sourceFull, entry.sourceMime, null).catch(
      () => new Response(null, { status: 404 }),
    );
  }

  request(
    page: Page,
    options: {
      readonly tab: string;
      readonly sourceFull: string;
      readonly sourceMime: string;
      readonly snapshot?: SourceSnapshot | undefined;
      readonly expectedSourceWidth: number;
      readonly expectedSourceHeight: number;
      readonly sourceOrientation?: number | undefined;
      readonly targetWidth: number;
      readonly targetHeight: number;
      readonly mimeType: ImageOutputMime;
      readonly quality?: number | undefined;
    },
    signal: AbortSignal,
  ): Promise<RenderReply> {
    if (signal.aborted || page.disposed) {
      return Promise.reject(abortedError());
    }
    const requestId = randomUUID();
    const token = randomBytes(16).toString('hex');
    this.tokens.set(token, {
      tab: options.tab,
      sourceFull: options.sourceFull,
      sourceMime: options.sourceMime,
      snapshot: options.snapshot,
    });
    return new Promise<RenderReply>((resolve, reject) => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const cleanup = () => {
        if (timer !== undefined) {
          clearTimeout(timer);
          timer = undefined;
        }
        this.pending.delete(requestId);
        this.tokens.delete(token);
        signal.removeEventListener('abort', onAbort);
      };
      const onAbort = () => {
        cleanup();
        reject(abortedError());
      };
      timer = setTimeout(() => {
        cleanup();
        reject(new Error('Image resize timed out.'));
      }, this.renderTimeoutMs);
      this.pending.set(requestId, {
        tab: options.tab,
        page,
        token,
        resolve: (reply) => {
          cleanup();
          resolve(reply);
        },
        reject: (error) => {
          cleanup();
          reject(error);
        },
      });
      signal.addEventListener('abort', onAbort, { once: true });
      postTool.commander(page, {
        type: 'changeImageRenderRequest',
        tab: options.tab,
        requestId,
        url: changeImageUrl(options.tab, token),
        expectedSourceWidth: options.expectedSourceWidth,
        expectedSourceHeight: options.expectedSourceHeight,
        ...(options.sourceOrientation !== undefined && {
          sourceOrientation: options.sourceOrientation,
        }),
        targetWidth: options.targetWidth,
        targetHeight: options.targetHeight,
        mimeType: options.mimeType,
        ...(options.quality !== undefined && { quality: options.quality }),
      });
    });
  }

  handleRendered(
    page: Page,
    message: Extract<CommanderToHost, { type: 'changeImageRendered' }>,
  ): void {
    const entry = this.pending.get(message.requestId);
    if (
      entry === undefined ||
      entry.tab !== message.tab ||
      entry.page !== page
    ) {
      return;
    }
    entry.resolve({
      ok: message.ok,
      bytes: message.bytes,
      width: message.width,
      height: message.height,
      error: message.error,
    });
  }

  cancelPage(page: Page): ReadonlySet<string> {
    const affected = new Set<string>();
    for (const entry of this.pending.values()) {
      if (entry.page === page) {
        affected.add(entry.tab);
        entry.reject(abortedError());
      }
    }
    return affected;
  }

  cancelTab(tab: string): void {
    for (const entry of this.pending.values()) {
      if (entry.tab === tab) {
        entry.reject(abortedError());
      }
    }
    for (const [token, entry] of this.tokens) {
      if (entry.tab === tab) {
        this.tokens.delete(token);
      }
    }
  }
}
