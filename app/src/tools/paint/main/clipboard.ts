import { createHash } from 'node:crypto';
import { matchesImageFormat } from '../../../lib/main/imageFormat';
import { reasonOf } from '../../../lib/main/reasons';
import { maxImageSize } from '../../../lib/shared/images';
import { isPaintFile } from '../../../lib/shared/paintFiles';
import { strings } from '../../../lib/shared/strings';
import {
  postTool,
  type Page,
  type ShellAccess,
  type Tab,
} from '../../../shell/main/toolContract';
import {
  readBoundedImageFile,
  type HeldCapture,
  type PaintAccess,
} from './saving';
import type { PaintSessions } from './sessions';

function imageDigest(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

export async function clipboardImageDigest(
  access: PaintAccess,
): Promise<string | undefined> {
  if (access.readClipboardImage === undefined) {
    return undefined;
  }
  try {
    const clip = await access.readClipboardImage();
    return clip === undefined ? undefined : imageDigest(clip.bytes);
  } catch {
    return undefined;
  }
}

export async function pasteIntoTab({
  access,
  shell,
  sessions,
  page,
  tabId,
  hasObject,
  assetId,
  allowedSourceTabs,
  isTabAlive,
  objectCopyDigest,
  x,
  y,
}: {
  readonly access: PaintAccess;
  readonly shell: ShellAccess;
  readonly sessions: PaintSessions;
  readonly page: Page;
  readonly tabId: string;
  readonly hasObject: boolean;
  readonly assetId: string | undefined;
  readonly allowedSourceTabs: () => ReadonlySet<string>;
  readonly isTabAlive: () => boolean;
  readonly objectCopyDigest: string | undefined;
  readonly x: number | undefined;
  readonly y: number | undefined;
}): Promise<string | undefined> {
  let clip:
    | {
        readonly bytes: Uint8Array;
        readonly width: number;
        readonly height: number;
      }
    | undefined;
  if (access.readClipboardImage !== undefined) {
    try {
      clip = await access.readClipboardImage();
    } catch {
      clip = undefined;
    }
  }
  if (!isTabAlive()) {
    return objectCopyDigest;
  }
  const clipDigest = clip === undefined ? undefined : imageDigest(clip.bytes);
  const clipChanged =
    clip !== undefined && (!hasObject || clipDigest !== objectCopyDigest);

  if (!clipChanged && hasObject) {
    if (assetId !== undefined) {
      const shared = sessions.ensureSharedAsset(
        tabId,
        assetId,
        allowedSourceTabs(),
      );
      if (shared === 'limit') {
        shell.notice(page, {
          level: 'error',
          message: strings.paint.tooManyAssets,
        });
        return objectCopyDigest;
      }
      if (shared === 'missing') {
        if (clip === undefined || clipDigest === undefined) {
          return objectCopyDigest;
        }
        const added = sessions.addAsset(tabId, clip.bytes, clipDigest);
        if (added === undefined) {
          shell.notice(page, {
            level: 'error',
            message: strings.paint.tooManyAssets,
          });
          return objectCopyDigest;
        }
        postTool.paint(page, {
          type: 'pastedImage',
          tab: tabId,
          assetId: added,
          width: clip.width,
          height: clip.height,
          ...(x !== undefined && { x }),
          ...(y !== undefined && { y }),
        });
        return clipDigest;
      }
    }
    postTool.paint(page, { type: 'pasteObject', tab: tabId });
    return objectCopyDigest;
  }

  if (clip !== undefined && clipDigest !== undefined) {
    const added = sessions.addAsset(tabId, clip.bytes, clipDigest);
    if (added === undefined) {
      shell.notice(page, {
        level: 'error',
        message: strings.paint.tooManyAssets,
      });
      return objectCopyDigest;
    }
    postTool.paint(page, {
      type: 'pastedImage',
      tab: tabId,
      assetId: added,
      width: clip.width,
      height: clip.height,
      ...(x !== undefined && { x }),
      ...(y !== undefined && { y }),
    });
    return clipDigest;
  }
  return objectCopyDigest;
}

export async function copyTabImage({
  access,
  shell,
  sessions,
  capture,
  capturePath,
  page,
  tab,
  pngOverride,
}: {
  readonly access: PaintAccess;
  readonly shell: ShellAccess;
  readonly sessions: PaintSessions;
  readonly capture: HeldCapture | undefined;
  readonly capturePath: string | undefined;
  readonly page: Page;
  readonly tab: Tab;
  readonly pngOverride?: Uint8Array | undefined;
}): Promise<boolean> {
  if (access.copyImage === undefined) {
    return false;
  }
  const session = sessions.get(tab.id);
  const source = tab.root;
  const label = source ?? capturePath ?? tab.id;
  try {
    if (sessions.hasEdits(tab.id)) {
      if (
        pngOverride === undefined ||
        pngOverride.byteLength === 0 ||
        pngOverride.byteLength > maxImageSize ||
        !matchesImageFormat(pngOverride, 'image/png')
      ) {
        shell.notice(page, {
          level: 'error',
          message: strings.paint.couldNotCopy(
            label,
            strings.paint.renderFailed,
          ),
        });
        return false;
      }
      await access.copyImage(pngOverride, { sanitize: true });
      return true;
    }
    if (capture !== undefined) {
      await access.copyImage(capture.bytes);
      return true;
    }
    if (source === undefined || !isPaintFile(source)) {
      return false;
    }
    if (
      pngOverride !== undefined &&
      pngOverride.byteLength > 0 &&
      /\.(?:webp|bmp|jpe?g)$/i.test(source)
    ) {
      await access.copyImage(pngOverride, { sanitize: true });
      return true;
    }
    if (session?.baseBytes !== undefined) {
      await access.copyImage(session.baseBytes);
      return true;
    }
    const read = await readBoundedImageFile(access, source);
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
        message: strings.paint.couldNotCopy(label, read.reason),
      });
      return false;
    }
    await access.copyImage(read.bytes);
    return true;
  } catch (error) {
    shell.notice(page, {
      level: 'error',
      message: strings.paint.couldNotCopy(label, reasonOf(error)),
    });
    return false;
  }
}
