export const responsePreviewRoute = '/http-response';

export function responsePreviewUrl(tab: string, revision: number): string {
  const query = new URLSearchParams({ tab, rev: String(revision) });
  return `${responsePreviewRoute}?${query.toString()}`;
}

export function responsePreviewOf(
  url: URL,
): { readonly tab: string; readonly revision: number } | undefined {
  if (url.pathname !== responsePreviewRoute) {
    return undefined;
  }
  const tab = url.searchParams.get('tab');
  const rev = url.searchParams.get('rev');
  const revision = rev === null ? Number.NaN : Number(rev);
  return tab !== null &&
    tab !== '' &&
    Number.isInteger(revision) &&
    revision >= 0
    ? { tab, revision }
    : undefined;
}
