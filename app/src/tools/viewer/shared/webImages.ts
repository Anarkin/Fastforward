export const webImageRoute = '/web-image';

export function webImageUrl(address: string): string {
  return `${webImageRoute}?${new URLSearchParams({ url: address })}`;
}

export function webImageOf(url: URL): string | undefined {
  const address = url.searchParams.get('url');
  return url.pathname === webImageRoute && address !== null && address !== ''
    ? address
    : undefined;
}
