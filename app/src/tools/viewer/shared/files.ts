export const viewedFileRoute = '/viewer-file';

export function viewedFileUrl(
  tab: string,
  file: string,
  version?: number | string,
): string {
  const query = new URLSearchParams({ tab, file });
  if (version !== undefined) {
    query.set('version', String(version));
  }
  return `${viewedFileRoute}?${query.toString()}`;
}

export function viewedFileOf(
  url: URL,
): { readonly tab: string; readonly file: string } | undefined {
  const tab = url.searchParams.get('tab');
  const file = url.searchParams.get('file');
  return url.pathname === viewedFileRoute && tab && file
    ? { tab, file }
    : undefined;
}
