import { usePixelRatio } from './imageSizes';
import { diskOutline, floppyDrawing } from './floppyDrawing';
import { boxOutline } from './iconPixels';
import { frameOutline, promptDrawing } from './promptDrawing';

function Icon({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <svg
      className={className === undefined ? 'icon' : `icon ${className}`}
      width="16"
      height="16"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

export function CloseIcon() {
  return (
    <Icon>
      <path d="M4 4l8 8" />
      <path d="M12 4l-8 8" />
    </Icon>
  );
}

export function MinimizeIcon() {
  return (
    <Icon>
      <path d="M4 8.5h8" />
    </Icon>
  );
}

export function MaximizeIcon() {
  return (
    <Icon>
      <rect x="3.5" y="3.5" width="9" height="9" rx="1" />
    </Icon>
  );
}

export function RestoreIcon() {
  return (
    <Icon>
      <rect x="3.5" y="5.5" width="7" height="7" rx="1" />
      <path d="M5.5 5.5v-1a1 1 0 0 1 1-1h5a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1h-1" />
    </Icon>
  );
}

const toolSigns = {
  git: (
    <>
      <circle cx="5.5" cy="3.5" r="1.5" />
      <circle cx="5.5" cy="12.5" r="1.5" />
      <circle cx="11.5" cy="5" r="1.5" />
      <path d="M5.5 5v6" />
      <path d="M11.5 6.5c0 2.5-6 2-6 4.5" />
    </>
  ),
  viewer: (
    <>
      <path d="M1.5 8S4 3.5 8 3.5 14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8z" />
      <circle cx="8" cy="8" r="2" />
    </>
  ),
  editor: (
    <>
      <path d="M10.5 2.5l3 3-8 8H2.5v-3z" />
      <path d="M9 4l3 3" />
    </>
  ),
  diff: (
    <>
      <rect x="1.5" y="2.5" width="5" height="11" rx="1" />
      <rect x="9.5" y="2.5" width="5" height="11" rx="1" />
      <path d="M3 7.5h2M10 7.5h3M11.5 6v3" />
    </>
  ),
  canvas: (
    <>
      <rect x="1.5" y="2.5" width="6" height="4" rx="1" />
      <rect x="8.5" y="10.5" width="6" height="4" rx="1" />
      <path d="M4.5 6.5v6h4" />
    </>
  ),
  http: (
    <>
      <path d="M2.5 5.5h11" />
      <path d="M10.5 2.5l3 3-3 3" />
      <path d="M13.5 10.5h-11" />
      <path d="M5.5 7.5l-3 3 3 3" />
    </>
  ),
  paint: (
    <>
      <rect x="2.5" y="3.5" width="11" height="9" rx="1.5" />
      <circle cx="5.75" cy="6.25" r="1.1" />
      <path d="M2.5 11.5 6 8.5l2.5 2 2-1.5 3 2.5" />
    </>
  ),
  settings: (
    <>
      <path d="M2.5 4.5h5.5M11 4.5h2.5" />
      <circle cx="9.5" cy="4.5" r="1.5" />
      <path d="M2.5 11.5h2.5M8 11.5h5.5" />
      <circle cx="6.5" cy="11.5" r="1.5" />
    </>
  ),
  awake: (
    <>
      <path d="M3 6.5h7.5v3.25a3.75 3.75 0 0 1-7.5 0Z" />
      <path d="M10.5 7.5h1.25a1.5 1.5 0 0 1 0 3H10.5" />
      <path d="M5.25 4.25v-1.25M8.25 4.25v-1.25" />
    </>
  ),
  capture: (
    <>
      <path d="M2.5 5.5v-3h3M10.5 2.5h3v3M13.5 10.5v3h-3M5.5 13.5h-3v-3" />
      <circle cx="8" cy="8" r="2" />
    </>
  ),
};

export function ShieldIcon() {
  return (
    <Icon className="shield-icon">
      <path d="M8 1.75 2.5 3.75v4c0 3.2 2.5 5.5 5.5 6.5 3-1 5.5-3.3 5.5-6.5v-4Z" />
    </Icon>
  );
}

export function ErrorIcon() {
  return (
    <Icon className="error-icon">
      <circle cx="7.5" cy="7.5" r="6" />
      <path d="M7.5 4.25v3.5" />
      <circle cx="7.5" cy="10.25" r="0.6" fill="currentColor" stroke="none" />
    </Icon>
  );
}

export function SevenZipIcon() {
  return (
    <Icon className="seven-zip-icon">
      <rect x="1.5" y="1.5" width="13" height="13" rx="1.5" />
      <path d="M4 4.5h4.25L5.75 11.5" strokeWidth="1.7" />
      <path d="M8.75 7.5h2.75l-2.75 4h2.75" />
    </Icon>
  );
}

const toolIconSize = 16;

function FloppyIcon({ pixelRatio }: { pixelRatio: number | undefined }) {
  const shown = usePixelRatio();
  const drawing = floppyDrawing(
    Math.round(toolIconSize * (pixelRatio ?? shown)),
  );
  const { size, shutter, shutterWindow, label, lines } = drawing;
  return (
    <svg
      className="icon tool-icon tool-commander"
      width={toolIconSize}
      height={toolIconSize}
      viewBox={`0 0 ${size} ${size}`}
      aria-hidden="true"
    >
      <path
        className="floppy-label"
        d={`${boxOutline(label)}${boxOutline(shutter)}`}
        stroke="none"
      />
      <path
        d={[
          diskOutline(drawing),
          boxOutline(shutter),
          boxOutline(shutterWindow),
          boxOutline(label),
        ].join(' ')}
        fill="currentColor"
        fillRule="evenodd"
        stroke="none"
      />
      <path
        className="floppy-lines"
        d={lines.map(boxOutline).join('')}
        stroke="none"
      />
    </svg>
  );
}

function TerminalIcon({ pixelRatio }: { pixelRatio: number | undefined }) {
  const shown = usePixelRatio();
  const drawing = promptDrawing(
    Math.round(toolIconSize * (pixelRatio ?? shown)),
  );
  const { size, screen, chevron, underscore } = drawing;
  return (
    <svg
      className="icon tool-icon tool-terminal"
      width={toolIconSize}
      height={toolIconSize}
      viewBox={`0 0 ${size} ${size}`}
      aria-hidden="true"
    >
      <path d={frameOutline(drawing)} fill="currentColor" stroke="none" />
      <path
        className="terminal-icon-screen"
        d={boxOutline(screen)}
        stroke="none"
      />
      <path
        className="terminal-icon-prompt"
        d={[...chevron, underscore].map(boxOutline).join('')}
        stroke="none"
      />
    </svg>
  );
}

export function ToolIcon({
  tool,
  pixelRatio,
}: {
  tool: keyof typeof toolSigns | 'commander' | 'terminal';
  pixelRatio?: number;
}) {
  if (tool === 'commander') {
    return <FloppyIcon pixelRatio={pixelRatio} />;
  }
  if (tool === 'terminal') {
    return <TerminalIcon pixelRatio={pixelRatio} />;
  }
  return <Icon className={`tool-icon tool-${tool}`}>{toolSigns[tool]}</Icon>;
}

export function MouseIcon() {
  return (
    <Icon className="mouse-icon">
      <rect x="3.5" y="1.5" width="8" height="13" rx="4" />
      <path d="M7.5 1.5v4" />
    </Icon>
  );
}

export function AddIcon() {
  return (
    <Icon>
      <path d="M7.5 3v9" />
      <path d="M3 7.5h9" />
    </Icon>
  );
}

export function PullIcon() {
  return (
    <Icon>
      <path d="M7.5 2.5v8M4 7l3.5 3.5L11 7" />
      <path d="M2.5 13.5h10" />
    </Icon>
  );
}

export function PushIcon() {
  return (
    <Icon>
      <path d="M7.5 13.5v-8M4 9l3.5-3.5L11 9" />
      <path d="M2.5 2.5h10" />
    </Icon>
  );
}

export function MoreIcon() {
  return (
    <Icon>
      <g fill="currentColor" stroke="none">
        <circle cx="8" cy="3.5" r="1.25" />
        <circle cx="8" cy="8" r="1.25" />
        <circle cx="8" cy="12.5" r="1.25" />
      </g>
    </Icon>
  );
}

export function DropdownIcon() {
  return (
    <svg
      className="icon dropdown-icon"
      width="8"
      height="16"
      viewBox="4 0 8 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M5 6.5 8 9.5 11 6.5" />
    </svg>
  );
}

export function PreviousIcon() {
  return (
    <Icon>
      <path d="M4 10l4-4 4 4" />
    </Icon>
  );
}

export function SubmenuIcon() {
  return (
    <Icon>
      <path d="M6 3l5 5-5 5" />
    </Icon>
  );
}

export function NextIcon() {
  return (
    <Icon>
      <path d="M4 6l4 4 4-4" />
    </Icon>
  );
}

export function ReplaceIcon() {
  return (
    <Icon>
      <path d="M2.5 4.5h7M2.5 7.5h4M12.5 3.5v5a3 3 0 0 1-3 3h-6M5.5 9.5l-2 2 2 2" />
    </Icon>
  );
}

export function ReplaceAllIcon() {
  return (
    <Icon>
      <path d="M2.5 2.5h7M2.5 5.5h7M2.5 8.5h4M12.5 2.5v6a3 3 0 0 1-3 3h-6M5.5 9.5l-2 2 2 2" />
    </Icon>
  );
}
