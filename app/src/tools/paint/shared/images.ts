export const paintedImageRoute = '/painted-image';

export function paintedImageUrl(tab: string, version: string): string {
  const query = new URLSearchParams({ tab, v: version });
  return `${paintedImageRoute}?${query.toString()}`;
}

export function paintedTabOf(url: URL): string | undefined {
  if (url.pathname !== paintedImageRoute) {
    return undefined;
  }
  const tab = url.searchParams.get('tab') ?? '';
  return tab === '' ? undefined : tab;
}
