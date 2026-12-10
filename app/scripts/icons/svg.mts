import {
  type AppIconGradient,
  appIconDrawing,
  appIconGradients,
  folderBackOutline,
} from '../../src/shell/page/appIconDrawing.ts';

function linearGradientSvg(id: string, gradient: AppIconGradient): string[] {
  return [
    `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="0" y1="${gradient.from}" x2="0" y2="${gradient.to}">`,
    ...gradient.stops.map(
      ({ offset, color }) => `<stop offset="${offset}" stop-color="${color}"/>`,
    ),
    '</linearGradient>',
  ];
}

export function appIconSvg(): string {
  const drawing = appIconDrawing();
  const gradients = appIconGradients(drawing);
  const { size, frontTop } = drawing;
  const half = size / 2;
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}">`,
    '<defs>',
    '<mask id="disc">',
    `<circle cx="${half}" cy="${half}" r="${half}" fill="#FFFFFF"/>`,
    '</mask>',
    ...linearGradientSvg('sky', gradients.sky),
    ...linearGradientSvg('back', gradients.back),
    ...linearGradientSvg('front', gradients.front),
    '</defs>',
    '<g mask="url(#disc)">',
    `<rect width="${size}" height="${size}" fill="url(#sky)"/>`,
    `<path d="${folderBackOutline(drawing)}" fill="url(#back)"/>`,
    `<rect y="${frontTop}" width="${size}" height="${size - frontTop}" fill="url(#front)"/>`,
    '</g>',
    '</svg>',
    '',
  ].join('\n');
}
