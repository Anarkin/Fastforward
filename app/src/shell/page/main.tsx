import './style.css';
import { createRoot } from 'react-dom/client';
import type { Bridge } from '../shared/bridge';
import { setKeyPlatform } from '../../lib/shared/keymap';
import type { ToHost, ToWebview } from '../shared/protocol';
import { App } from './App';
import { ErrorBoundary } from './errorBoundary';
import { windowButtonColor } from './windowButtons';
import { errorText, uncaughtText } from '../../lib/page/errors';
import { installScrollbars } from '../../lib/page/scrollbars';
import { watchScrollEnds } from './scrollEnds';
import { watchDevicePixels } from '../../lib/page/devicePixels';
import { showGenericIcons } from './genericIcons';
import { installTextCursors } from './textCursor';
import { installTextHeights } from './textHeights';
import { copyReal } from '../../lib/page/signedCopy';
import { reportGpu } from './gpuReport';
import {
  gpuDevice,
  gpuRefused,
  watchGpu,
} from '../../components/cells/page/gpuDevice';

declare global {
  interface Window {
    readonly fastforward: Bridge;
  }
}

const { fastforward } = window;
document.documentElement.dataset.platform = fastforward.platform;
setKeyPlatform(fastforward.platform);
fastforward.listenMaximized((maximized) =>
  document.documentElement.toggleAttribute('data-maximized', maximized),
);

const followTheme = () =>
  fastforward.setWindowButtonColor(
    windowButtonColor(
      getComputedStyle(document.documentElement)
        .getPropertyValue('--color-foreground')
        .trim(),
    ),
  );
followTheme();
matchMedia('(prefers-color-scheme: dark)').addEventListener(
  'change',
  followTheme,
);
const post = (message: ToHost) => fastforward.post(message);
const listen = (handler: (message: ToWebview) => void) =>
  fastforward.listen(handler);

window.addEventListener('error', (event) => {
  const message = uncaughtText(event.error, event.message);
  if (message !== undefined) {
    post({ type: 'log', level: 'error', message });
  }
});
window.addEventListener('unhandledrejection', (event) =>
  post({ type: 'log', level: 'error', message: errorText(event.reason) }),
);

reportGpu(
  { device: gpuDevice, refused: gpuRefused, watch: watchGpu },
  (drawing) => post({ type: 'gpu', drawing }),
);
installScrollbars();
watchScrollEnds(document);
watchDevicePixels(() => undefined);
showGenericIcons();
installTextHeights();
installTextCursors();
document.addEventListener('copy', copyReal);

const root = document.getElementById('root');
if (root) {
  createRoot(root).render(
    <ErrorBoundary
      title={fastforward.name}
      onError={(message) => post({ type: 'log', level: 'error', message })}
      listen={listen}
      post={post}
    >
      <App
        name={fastforward.name}
        post={post}
        listen={listen}
        dropFiles={(files, tool, message) =>
          fastforward.dropFiles(files, tool, message)
        }
      />
    </ErrorBoundary>,
  );
}
