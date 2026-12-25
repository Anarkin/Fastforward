import { watchDevicePixels } from '../../lib/page/devicePixels';
import { hexOf, tryParsedColor } from '../../lib/shared/cssColor';

export const iconOutlines = {
  file: [
    'M4.5 1.5h5l3 3v9a1 1 0 0 1-1 1h-7a1 1 0 0 1-1-1v-11a1 1 0 0 1 1-1Z',
    'M9.5 1.5v3h3',
  ],
  folder: [
    'M2.5 4.5a1 1 0 0 1 1-1h3l1 1h5a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1Z',
  ],
} as const;

const box = 16;

const stroke = 1.2;

const darkScheme = '(prefers-color-scheme: dark)';

type IconPage = Pick<
  Window,
  'devicePixelRatio' | 'matchMedia' | 'getComputedStyle' | 'document'
>;

function encodedSvgUrl(svg: string): string {
  return `data:image/svg+xml,${encodeURIComponent(svg)
    .replaceAll('(', '%28')
    .replaceAll(')', '%29')}`;
}

function drawn(
  size: number,
  outline: readonly string[],
  color: string,
  share: number,
): string {
  const parsed = tryParsedColor(color);
  const strokeColor = parsed === undefined ? color : hexOf(parsed);
  const opacity =
    Math.round((parsed === undefined ? 1 : parsed[3]) * share * 1e6) / 1e6;
  const opacityAttr = opacity < 1 ? ` opacity="${opacity}"` : '';
  const paths = outline.map((path) => `<path d="${path}"/>`).join('');
  return encodedSvgUrl(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${box} ${box}" fill="none" stroke="${strokeColor}" stroke-width="${stroke}" stroke-linecap="round" stroke-linejoin="round"${opacityAttr}>${paths}</svg>`,
  );
}

export function showGenericIcons(page: IconPage = window): () => void {
  const draw = () => {
    const probe = page.document.createElement('span');
    probe.style.cssText =
      'position:absolute;visibility:hidden;color:var(--muted-foreground);opacity:var(--color-hidden-file)';
    page.document.body.append(probe);
    const { color, opacity } = page.getComputedStyle(probe);
    probe.remove();
    const hidden = Number(opacity);
    const size = Math.max(1, Math.round(box * page.devicePixelRatio));
    for (const [name, outline] of Object.entries(iconOutlines)) {
      for (const [prefix, share] of [
        ['', 1],
        ['hidden-', Number.isFinite(hidden) ? hidden : 1],
      ] as const) {
        const image = drawn(size, outline, color, share);
        page.document.documentElement.style.setProperty(
          `--${prefix}${name}-icon`,
          `url("${image}")`,
        );
      }
    }
  };
  draw();
  const scheme = page.matchMedia(darkScheme);
  scheme.addEventListener('change', draw);
  const stopWatching = watchDevicePixels(draw, page);
  return () => {
    scheme.removeEventListener('change', draw);
    stopWatching();
  };
}
