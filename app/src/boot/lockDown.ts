import { isAppPage } from './files';

export function opensExternally(url: string): boolean {
  const protocol = URL.parse(url)?.protocol;
  return protocol === 'https:' || protocol === 'mailto:';
}

const mailFields = ['subject', 'body'];

const unsafeMailChars = /[\s"'\\<>?&#]/;

function hasUnsafeMailChar(value: string): boolean {
  if (unsafeMailChars.test(value)) {
    return true;
  }
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code <= 0x1f || code === 0x7f) {
      return true;
    }
  }
  return false;
}

function isSafeMailRecipient(recipient: string): boolean {
  if (
    recipient === '' ||
    recipient.startsWith('-') ||
    recipient.startsWith('/') ||
    hasUnsafeMailChar(recipient)
  ) {
    return false;
  }
  try {
    const decoded = decodeURIComponent(recipient);
    if (hasUnsafeMailChar(decoded)) {
      return false;
    }
    return decoded
      .split(',')
      .every(
        (part) => part !== '' && !part.startsWith('-') && !part.startsWith('/'),
      );
  } catch {
    return false;
  }
}

function isSafeMailPathname(pathname: string): boolean {
  return pathname === '' || pathname.split(',').every(isSafeMailRecipient);
}

export function externalUrl(url: string): string | undefined {
  if (!opensExternally(url)) {
    return undefined;
  }
  const parsed = URL.parse(url);
  if (parsed === null) {
    return undefined;
  }
  if (parsed.protocol !== 'mailto:') {
    return parsed.href;
  }
  if (parsed.host !== '' || !isSafeMailPathname(parsed.pathname)) {
    return undefined;
  }
  const kept = [...parsed.searchParams].filter(([name]) =>
    mailFields.includes(name.toLowerCase()),
  );
  const query = kept
    .map(([name, value]) => `${name}=${encodeURIComponent(value)}`)
    .join('&');
  return `mailto:${parsed.pathname}${query === '' ? '' : `?${query}`}`;
}

interface LockedSession {
  setPermissionRequestHandler(
    handler: (
      contents: unknown,
      permission: string,
      answer: (granted: boolean) => void,
    ) => void,
  ): void;
  setPermissionCheckHandler(handler: () => boolean): void;
  on(
    event: 'will-download',
    listener: (event: { preventDefault(): void }) => void,
  ): unknown;
}

const lockedSessions = new WeakSet<LockedSession>();

export function lockDown(session: LockedSession): void {
  if (lockedSessions.has(session)) {
    return;
  }
  session.setPermissionRequestHandler((_contents, _permission, answer) =>
    answer(false),
  );
  session.setPermissionCheckHandler(() => false);
  session.on('will-download', (event) => event.preventDefault());
  lockedSessions.add(session);
}

interface Navigation {
  readonly url: string;
  preventDefault(): void;
}

interface NavigatedContents {
  on(event: 'will-navigate', listener: (event: Navigation) => void): unknown;
  on(event: 'will-redirect', listener: (event: Navigation) => void): unknown;
}

function keepOn(event: Navigation): void {
  if (!isAppPage(event.url)) {
    event.preventDefault();
  }
}

export function keepOnAppPage(contents: NavigatedContents): void {
  contents.on('will-navigate', keepOn);
  contents.on('will-redirect', keepOn);
}
