import { createRoot } from 'react-dom/client';
import { watchDevicePixels } from '../../../lib/page/devicePixels';
import { setKeyPlatform } from '../../../lib/shared/keymap';
import { readOverlayBridge } from './bridge';
import { createOverlayStore } from './store';
import { OverlayView } from './view';

const bridge = readOverlayBridge();
document.documentElement.dataset.platform = bridge.platform;
setKeyPlatform(bridge.platform);
watchDevicePixels(() => undefined);

const container = document.getElementById('root');
if (container !== null) {
  const store = createOverlayStore();
  createRoot(container).render(<OverlayView store={store} bridge={bridge} />);
}
