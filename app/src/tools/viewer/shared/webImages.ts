export const webImageRoute = '/web-image';

export function webImageUrl(tab: string, address: string): string {
  return `${webImageRoute}?${new URLSearchParams({ tab, url: address }).toString()}`;
}

export function webImageOf(
  url: URL,
): { readonly tab: string; readonly address: string } | undefined {
  const tab = url.searchParams.get('tab');
  const address = url.searchParams.get('url');
  return url.pathname === webImageRoute &&
    tab !== null &&
    tab !== '' &&
    address !== null &&
    address !== ''
    ? { tab, address }
    : undefined;
}
