import { useEffect, useState } from 'react';
import {
  CloseIcon,
  MaximizeIcon,
  MinimizeIcon,
  RestoreIcon,
} from '../../lib/page/icons';
import { labelled } from '../../lib/page/tips';
import { strings } from '../../lib/shared/strings';

function isMaximized(): boolean {
  return (
    typeof document !== 'undefined' &&
    document.documentElement.hasAttribute('data-maximized')
  );
}

function showsWindowControls(): boolean {
  if (typeof document === 'undefined') {
    return false;
  }
  const platform =
    document.documentElement.dataset.platform ??
    (typeof window !== 'undefined' ? window.bridge?.platform : undefined);
  return platform !== undefined && platform !== 'darwin';
}

export function WindowControls() {
  const [maximized, setMaximized] = useState(isMaximized);
  useEffect(() => {
    if (
      typeof document === 'undefined' ||
      typeof MutationObserver === 'undefined'
    ) {
      return undefined;
    }
    const root = document.documentElement;
    setMaximized(root.hasAttribute('data-maximized'));
    const observer = new MutationObserver(() =>
      setMaximized(root.hasAttribute('data-maximized')),
    );
    observer.observe(root, {
      attributes: true,
      attributeFilter: ['data-maximized'],
    });
    return () => observer.disconnect();
  }, []);

  if (!showsWindowControls()) {
    return null;
  }

  return (
    <div className="window-controls">
      <button
        type="button"
        className="nav-button"
        {...labelled(strings.tabs.minimize)}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => window.bridge?.windowAction?.('minimize')}
      >
        <MinimizeIcon />
      </button>
      <button
        type="button"
        className="nav-button"
        {...labelled(maximized ? strings.tabs.restore : strings.tabs.maximize)}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => window.bridge?.windowAction?.('maximize')}
      >
        {maximized ? <RestoreIcon /> : <MaximizeIcon />}
      </button>
      <button
        type="button"
        className="nav-button window-close"
        {...labelled(strings.common.close)}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => window.bridge?.windowAction?.('close')}
      >
        <CloseIcon />
      </button>
    </div>
  );
}
