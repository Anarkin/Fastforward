const styles = ['normal', 'bold', 'italic'] as const;

export function uiFontsLoaded(document: Document): Promise<unknown> {
  const family = getComputedStyle(document.documentElement)
    .getPropertyValue('--font-family')
    .trim();
  return Promise.all(
    styles.map((style) => document.fonts.load(`${style} 12px ${family}`)),
  ).catch(() => undefined);
}
