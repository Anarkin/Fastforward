import * as path from 'node:path';
import { openingId } from '../shell/shared/opening';

export const appScheme = 'app';
export const privilegedAppScheme = {
  scheme: appScheme,
  privileges: {
    standard: true,
    secure: true,
    supportFetchAPI: true,
    stream: true,
    codeCache: true,
  },
};
const appOrigin = `${appScheme}://app`;
const appPagePath = '/index.html';
const capturePagePath = '/captureOverlay.html';
const sizerPagePath = '/sizerOverlay.html';
const appPage = `${appOrigin}${appPagePath}`;
export const captureOverlayPage = `${appOrigin}${capturePagePath}`;
export const sizerOverlayPage = `${appOrigin}${sizerPagePath}`;

export function isCaptureOverlayPage(url: string): boolean {
  const parsed = URL.parse(url);
  return (
    parsed !== null &&
    fromApp(parsed) &&
    parsed.pathname === capturePagePath &&
    parsed.search === '' &&
    parsed.hash === ''
  );
}

export function isSizerOverlayPage(url: string): boolean {
  const parsed = URL.parse(url);
  return (
    parsed !== null &&
    fromApp(parsed) &&
    parsed.pathname === sizerPagePath &&
    parsed.search === '' &&
    parsed.hash === ''
  );
}

export function windowPage(opening: boolean): string {
  return opening ? `${appPage}#${openingId}` : appPage;
}

export function appFile(root: string, url: string): string | undefined {
  const parsed = new URL(url);
  if (!fromApp(parsed)) {
    return undefined;
  }
  const decoded = decodedPath(parsed.pathname);
  if (decoded === undefined) {
    return undefined;
  }
  const relative = decoded.replace(/^\/+/, '');
  const file = path.resolve(root, relative || 'index.html');
  const inside = path.relative(root, file);
  return inside &&
    inside !== '..' &&
    !inside.startsWith(`..${path.sep}`) &&
    !path.isAbsolute(inside)
    ? file
    : undefined;
}

function decodedPath(pathname: string): string | undefined {
  try {
    return decodeURIComponent(pathname);
  } catch {
    return undefined;
  }
}

export function isAppPage(url: string): boolean {
  const parsed = URL.parse(url);
  return parsed !== null && fromApp(parsed) && parsed.pathname === appPagePath;
}

export function startsAppPage(details: {
  readonly url: string;
  readonly isMainFrame: boolean;
  readonly isSameDocument: boolean;
}): boolean {
  return (
    details.isMainFrame && !details.isSameDocument && isAppPage(details.url)
  );
}

function fromApp(url: URL): boolean {
  return `${url.protocol}//${url.host}` === appOrigin;
}
