import { useRef } from 'react';
import { MenuButton } from '../../../lib/page/menu';
import { keyPressed } from '../../../lib/page/shortcuts';
import { Toolbar } from '../../../lib/page/toolbar';
import { focusNameAttribute } from '../../../lib/page/viewFocus';
import { useZoomWheel } from '../../../lib/page/zoomKeys';
import { strings } from '../../../lib/shared/strings';
import { useShell } from '../../../shell/page/store';
import { useTabZoom } from '../../../shell/page/tabZoom';
import { methods } from '../shared/model';
import { httpKeymap } from './keymap';
import { shownDraft, shownSession } from './state';
import { useHttp, useHttpActions } from './store';

export function RequestBar() {
  const bar = useRef<HTMLDivElement>(null);
  const tab = useHttp((state) => state.tab);
  const method = useHttp((state) => shownDraft(state)?.method);
  const url = useHttp((state) => shownDraft(state)?.url);
  const sending = useHttp((state) => shownSession(state)?.sending === true);
  const scrolling = useShell((state) => state.scrolling);
  const { setMethod, setUrl, sendRequest, cancelRequest } = useHttpActions();
  const zoom = useTabZoom(tab);

  useZoomWheel(
    bar,
    (steps) => zoom.zoomBy(steps),
    undefined,
    tab !== undefined,
  );

  if (method === undefined || url === undefined) {
    return null;
  }

  const methodItems = methods.map((m) => ({
    label: m,
    checked: m === method,
    onClick: () => setMethod(m),
  }));

  return (
    <Toolbar ref={bar} className="http-request-bar">
      <MenuButton
        title={strings.http.methodLabel}
        label={method}
        scrolling={scrolling}
        items={methodItems}
      />
      <input
        className="prompt-input http-url-input"
        type="text"
        {...{ [focusNameAttribute]: 'url' }}
        aria-label={strings.http.urlLabel}
        placeholder={strings.http.urlPlaceholder}
        value={url}
        spellCheck={false}
        autoComplete="off"
        onChange={(event) => setUrl(event.target.value)}
        onKeyDown={(event) => {
          if (keyPressed(httpKeymap.sendUrl, event) !== undefined) {
            event.preventDefault();
            if (!sending) {
              sendRequest();
            }
          }
        }}
      />
      <button
        type="button"
        className="nav-button worded"
        onClick={sending ? cancelRequest : sendRequest}
      >
        {sending ? strings.http.cancel : strings.http.send}
      </button>
    </Toolbar>
  );
}
