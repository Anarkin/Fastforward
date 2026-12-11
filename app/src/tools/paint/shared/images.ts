export const paintedImageRoute = '/painted-image';

export function paintedImageUrl(tab: string, version: string): string {
  const query = new URLSearchParams({ tab, v: version });
  return `${paintedImageRoute}?${query.toString()}`;
}

export function paintedAssetUrl(tab: string, assetId: string): string {
  const query = new URLSearchParams({ tab, asset: assetId });
  return `${paintedImageRoute}?${query.toString()}`;
}

export function paintedTabOf(url: URL): string | undefined {
  if (url.pathname !== paintedImageRoute) {
    return undefined;
  }
  const tab = url.searchParams.get('tab') ?? '';
  return tab === '' ? undefined : tab;
}

export function paintedAssetOf(url: URL): string | undefined {
  if (url.pathname !== paintedImageRoute) {
    return undefined;
  }
  const asset = url.searchParams.get('asset') ?? '';
  return asset === '' ? undefined : asset;
}
