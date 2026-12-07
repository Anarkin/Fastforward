import { imageType } from '../../../lib/shared/images';
import { isWebLink } from '../../../lib/shared/webLinks';
import { viewedFileUrl } from '../shared/files';
import { webImageUrl } from '../shared/webImages';
import { shareRoot } from './documentLinks';
import type { MarkdownImages } from './markdownBlocks';

const scheme = /^[a-z][a-z\d+.-]*:/i;

const drive = /^[a-z]:$/i;

export function documentImagePath(
  document: string,
  src: string,
): string | undefined {
  const slashed = src.replaceAll('\\', '/');
  if (scheme.test(slashed) || slashed.startsWith('//')) {
    return undefined;
  }
  let target: string;
  try {
    target = decodeURIComponent(slashed.split(/[?#]/)[0] ?? '').replaceAll(
      '\\',
      '/',
    );
  } catch {
    return undefined;
  }
  if (scheme.test(target) || target.startsWith('//')) {
    return undefined;
  }
  const docParts = document.replaceAll('\\', '/').split('/').slice(0, -1);
  let root = 0;
  if (docParts[0] === '' && docParts[1] === '') {
    if (docParts.length < shareRoot) {
      return undefined;
    }
    root = shareRoot;
  } else if (docParts[0] === '' || drive.test(docParts[0] ?? '')) {
    root = 1;
  }
  const parts = target.startsWith('/') ? docParts.slice(0, root) : docParts;
  for (const part of target.split('/')) {
    if (part === '..') {
      if (parts.length <= root) {
        return undefined;
      }
      parts.pop();
    } else if (part !== '' && part !== '.') {
      parts.push(part);
    }
  }
  if (parts.length <= root) {
    return undefined;
  }
  const path = parts.join('/');
  return imageType(path) === undefined ? undefined : path;
}

export function previewImages(
  file: string,
  tab: string,
  version: number | string | undefined,
): MarkdownImages {
  const document = file.replaceAll('\\', '/');
  return {
    path: (src) => (isWebLink(src) ? src : documentImagePath(document, src)),
    url: (path) =>
      isWebLink(path)
        ? webImageUrl(tab, path)
        : viewedFileUrl(tab, path, version),
  };
}
