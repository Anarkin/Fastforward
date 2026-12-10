import { useId } from 'react';
import { usePixelRatio } from '../../lib/page/imageSizes';
import {
  type AppIconGradient,
  appIconDrawing,
  appIconGradients,
  folderBackOutline,
} from './appIconDrawing';

const titleBarIconSize = 20;

function iconGradient(id: string, gradient: AppIconGradient) {
  return (
    <linearGradient
      id={id}
      gradientUnits="userSpaceOnUse"
      x1={0}
      y1={gradient.from}
      x2={0}
      y2={gradient.to}
    >
      {gradient.stops.map((stop) => (
        <stop
          key={`${stop.offset}-${stop.color}`}
          offset={stop.offset}
          stopColor={stop.color}
        />
      ))}
    </linearGradient>
  );
}

export function AppIcon({
  className = 'title-bar-icon',
  size = titleBarIconSize,
}: {
  className?: string;
  size?: number;
}) {
  const id = useId();
  const disc = `${id}-disc`;
  const sky = `${id}-sky`;
  const back = `${id}-back`;
  const front = `${id}-front`;
  const ratio = usePixelRatio();
  const drawing = appIconDrawing(Math.round(size * ratio));
  const gradients = appIconGradients(drawing);
  const half = drawing.size / 2;
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox={`0 0 ${drawing.size} ${drawing.size}`}
      aria-hidden
    >
      <defs>
        <mask id={disc}>
          <circle cx={half} cy={half} r={half} fill="#FFFFFF" />
        </mask>
        {iconGradient(sky, gradients.sky)}
        {iconGradient(back, gradients.back)}
        {iconGradient(front, gradients.front)}
      </defs>
      <g mask={`url(#${disc})`}>
        <rect
          width={drawing.size}
          height={drawing.size}
          fill={`url(#${sky})`}
        />
        <path d={folderBackOutline(drawing)} fill={`url(#${back})`} />
        <rect
          y={drawing.frontTop}
          width={drawing.size}
          height={drawing.size - drawing.frontTop}
          fill={`url(#${front})`}
        />
      </g>
    </svg>
  );
}
