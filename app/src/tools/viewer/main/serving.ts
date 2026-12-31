import { fs } from '../../../lib/main/files';
import * as path from 'node:path';
import { codeOf } from '../../../lib/shared/errors';
import type { Tab } from '../../../shell/main/toolContract';
import { imageType, maxImageSize } from '../../../lib/shared/images';
import { fileResponse } from '../../../lib/main/fileRanges';
import { readWithinLimit } from '../../../lib/main/fileBlocks';
import { viewedFileOf } from '../shared/files';
import { isPdf, pdfType } from '../shared/pdf';
import { videoType } from '../shared/videos';
import { onSameVolume } from '../../../lib/main/volumes';
import { markdownFile } from './webImages';

const notFound = () => new Response(null, { status: 404 });

async function imagesRootOf(viewed: string): Promise<string> {
  const folder = path.dirname(viewed);
  for (let at = folder; ; at = path.dirname(at)) {
    if (
      await fs.promises.stat(path.join(at, '.git')).then(
        () => true,
        () => false,
      )
    ) {
      return at;
    }
    if (path.dirname(at) === at) {
      return folder;
    }
  }
}

const isWithin = (root: string, file: string): boolean => {
  const relative = path.relative(root, file);
  return (
    relative !== '' &&
    relative !== '..' &&
    !relative.startsWith(`..${path.sep}`) &&
    !path.isAbsolute(relative)
  );
};

async function shownBy(viewed: string, image: string): Promise<boolean> {
  const root = await imagesRootOf(viewed);
  const [realRoot, real] = await Promise.all([
    fs.promises.realpath(root).catch(() => root),
    fs.promises.realpath(image).catch(() => undefined),
  ]);
  return real !== undefined && isWithin(realRoot, real);
}

async function isInsideViewedFiles(
  viewedFiles: string,
  viewed: string,
): Promise<boolean> {
  if (isWithin(viewedFiles, viewed)) {
    return true;
  }
  const [realCopies, realViewed] = await Promise.all([
    fs.promises.realpath(viewedFiles).catch(() => viewedFiles),
    fs.promises.realpath(viewed).catch(() => viewed),
  ]);
  return isWithin(realCopies, realViewed);
}

const hasGitSegment = (relative: string): boolean =>
  relative.split(path.sep).some((part) => part.toLowerCase() === '.git');

async function versionedInRepo(
  repoRoot: string,
  resolved: string,
): Promise<boolean> {
  if (
    !isWithin(repoRoot, resolved) ||
    hasGitSegment(path.relative(repoRoot, resolved))
  ) {
    return false;
  }
  const realRoot = await fs.promises.realpath(repoRoot).catch(() => undefined);
  if (realRoot === undefined) {
    return false;
  }
  for (let at = path.dirname(resolved); isWithin(repoRoot, at);) {
    let stats: Awaited<ReturnType<typeof fs.promises.lstat>> | undefined;
    try {
      stats = await fs.promises.lstat(at);
    } catch (error) {
      const code = codeOf(error);
      if (code !== 'ENOENT' && code !== 'ENOTDIR') {
        return false;
      }
    }
    if (stats !== undefined) {
      if (stats.isSymbolicLink()) {
        return false;
      }
      const real = await fs.promises.realpath(at).catch(() => undefined);
      if (real === undefined || !isWithin(realRoot, real)) {
        return false;
      }
      if (
        stats.isDirectory() &&
        (await fs.promises.lstat(path.join(at, '.git')).then(
          () => true,
          () => false,
        ))
      ) {
        return false;
      }
    }
    const parent = path.dirname(at);
    if (parent === at) {
      break;
    }
    at = parent;
  }
  return true;
}

export type VersionCopy =
  | { readonly kind: 'file'; readonly file: string }
  | { readonly kind: 'missing' | 'tooLarge' };

export class Serving {
  constructor(
    private readonly tabs: () => readonly Tab[],
    private readonly copyOf: (tab: Tab) => string | undefined,
    private readonly versionCopy: (
      file: string,
      rev: string,
    ) => Promise<VersionCopy>,
    private readonly viewedFiles?: string,
  ) {}

  async file(url: URL, range: string | null): Promise<Response> {
    const asked = viewedFileOf(url);
    const viewer =
      asked &&
      this.tabs().find((tab) => tab.id === asked.tab && tab.tool === 'viewer');
    if (asked === undefined || viewer?.root === undefined) {
      return notFound();
    }
    const versionCopy =
      viewer.version === undefined ? undefined : this.copyOf(viewer);
    if (viewer.version !== undefined && versionCopy === undefined) {
      return notFound();
    }
    let source =
      asked.file === viewer.root ? (versionCopy ?? asked.file) : asked.file;
    if (isPdf(asked.file)) {
      return viewer.root === asked.file
        ? fileResponse(source, pdfType, range).catch(notFound)
        : notFound();
    }
    const video = videoType(asked.file);
    if (video !== undefined) {
      return viewer.root === asked.file
        ? fileResponse(source, video, range).catch(notFound)
        : notFound();
    }
    const type = imageType(asked.file);
    if (
      !type ||
      !path.isAbsolute(asked.file) ||
      !onSameVolume(asked.file, viewer.root)
    ) {
      return notFound();
    }
    if (asked.file !== viewer.root) {
      if (
        !markdownFile.test(viewer.root) ||
        (this.viewedFiles !== undefined &&
          (await isInsideViewedFiles(this.viewedFiles, viewer.root)))
      ) {
        return notFound();
      }
      if (viewer.version !== undefined) {
        const resolved = path.resolve(asked.file);
        const repoRoot = await imagesRootOf(viewer.version.file);
        if (!(await versionedInRepo(repoRoot, resolved))) {
          return notFound();
        }
        const imageCopy = await this.versionCopy(
          resolved,
          viewer.version.rev,
        ).catch((): VersionCopy => ({ kind: 'missing' }));
        if (imageCopy.kind === 'tooLarge') {
          return new Response(null, { status: 413 });
        }
        if (imageCopy.kind !== 'file') {
          return notFound();
        }
        source = imageCopy.file;
      } else if (!(await shownBy(viewer.root, asked.file))) {
        return notFound();
      }
    }
    try {
      const read = await readWithinLimit(source, maxImageSize);
      if (read.tooLarge !== undefined) {
        return new Response(null, { status: 413 });
      }
      return new Response(new Uint8Array(read.bytes), {
        headers: { 'content-type': type, 'cache-control': 'no-store' },
      });
    } catch {
      return notFound();
    }
  }
}
