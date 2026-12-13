import './style.css';
import { createRoot } from 'react-dom/client';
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
import { uiFontsLoaded } from './uiFonts';
import { copyReal } from '../../lib/page/signedCopy';
import { watchTabbing } from '../../lib/page/tabbing';
import { reportGpu } from './gpuReport';
import {
  gpuDevice,
  gpuRefused,
  watchGpu,
} from '../../components/cells/page/gpuDevice';

const { bridge } = window;
document.documentElement.dataset.platform = bridge.platform;
setKeyPlatform(bridge.platform);
bridge.listenMaximized((maximized) =>
  document.documentElement.toggleAttribute('data-maximized', maximized),
);

const followTheme = () =>
  bridge.setWindowButtonColor(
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
const post = (message: ToHost) => bridge.post(message);
const listen = (handler: (message: ToWebview) => void) =>
  bridge.listen(handler);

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
watchTabbing(document);
document.addEventListener('copy', copyReal);

const root = document.getElementById('root');
if (root) {
  void uiFontsLoaded(document).then(() =>
    createRoot(root).render(
      <ErrorBoundary
        title={bridge.name}
        onError={(message) => post({ type: 'log', level: 'error', message })}
        listen={listen}
        post={post}
      >
        <App
          name={bridge.name}
          post={post}
          listen={listen}
          dropFiles={(files, tool, message) =>
            bridge.dropFiles(files, tool, message)
          }
        />
      </ErrorBoundary>,
    ),
  );
}
