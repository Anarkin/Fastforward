export const isWebLink = (url: string): boolean =>
  URL.parse(url)?.protocol === 'https:';
