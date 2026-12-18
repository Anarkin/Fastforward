import './style.css';
import { useEffect, useRef, useState } from 'react';
import { startColorer } from '../../../components/syntax/page/colorer';
import { useRestore } from '../../../lib/page/restore';
import { modalOpen, useBinding } from '../../../lib/page/shortcuts';
import {
  focusBack,
  focusNameAttribute,
  useFocusKeeper,
} from '../../../lib/page/viewFocus';
import { noViews, type ToolViews } from '../../../shell/page/toolViews';
import type { HttpToHost, HttpToWebview } from '../shared/protocol';
import { httpKeymap } from './keymap';
import { RequestColumn } from './requestColumn';
import { ResponseColumn } from './responseColumn';
import {
  effectiveResponseMode,
  shownDraft,
  shownSession,
  shownUiView,
} from './state';
import { createHttpStore, HttpStore, useHttp, useHttpActions } from './store';

function focusDefault(
  el: HTMLElement | null,
  ready: boolean,
  tab: string | undefined,
  initialEmptyUrl: boolean,
): void {
  if (!ready || tab === undefined || el === null || modalOpen()) {
    return;
  }
  const active = document.activeElement;
  if (active instanceof Element && el.contains(active)) {
    return;
  }
  if (initialEmptyUrl) {
    const urlInput = el.querySelector<HTMLInputElement>('.http-url-input');
    if (urlInput !== null) {
      urlInput.focus({ preventScroll: true });
      return;
    }
  }
  el.focus({ preventScroll: true });
}

function HttpWorkbench() {
  useEffect(startColorer, []);
  const root = useRef<HTMLDivElement>(null);
  const tab = useHttp((state) => state.tab);
  const hasSession = useHttp((state) => shownSession(state) !== undefined);
  const sending = useHttp((state) => shownSession(state)?.sending === true);
  const leftShare = useHttp((state) => shownUiView(state).leftShare);
  const initialEmptyUrl = useHttp((state) => shownDraft(state)?.url === '');
  const leftSection = useHttp((state) => shownUiView(state).leftSection);
  const isRawBody = useHttp((state) => shownDraft(state)?.body.kind === 'raw');
  const bodyFinding = useHttp((state) => shownUiView(state).bodyFinding);
  const responseFinding = useHttp(
    (state) => shownUiView(state).responseFinding,
  );
  const canFindResponse = useHttp((state) => {
    const sess = shownSession(state);
    if (
      sess === undefined ||
      sess.error !== undefined ||
      sess.response === undefined
    ) {
      return false;
    }
    const ui = shownUiView(state);
    return (
      ui.rightSection === 'body' &&
      effectiveResponseMode(ui.responseMode, sess.response) !== 'preview'
    );
  });
  const { sendRequest, cancelRequest, askBodyFind, askResponseFind, updateUi } =
    useHttpActions();
  const keptFocus = useHttp((state) => shownUiView(state).focus);

  const ready = tab !== undefined && hasSession;
  const share = ready ? leftShare : 0.5;

  const restoringFocus = useRestore(
    keptFocus,
    () => ready && root.current !== null,
    (focus) => {
      const el = root.current;
      if (el === null) {
        return false;
      }
      if (focus.name === 'workbench') {
        el.focus({ preventScroll: true });
        return el.ownerDocument.activeElement === el;
      }
      return focusBack(el, focus);
    },
    {
      key: tab,
      watch: root,
      late: () => focusDefault(root.current, ready, tab, initialEmptyUrl),
    },
  );

  useFocusKeeper(root, (focus) => {
    if (ready && restoringFocus.current === undefined) {
      updateUi({ focus });
    }
  });

  useEffect(() => {
    if (keptFocus === undefined && restoringFocus.current === undefined) {
      focusDefault(root.current, ready, tab, initialEmptyUrl);
    }
  }, [ready, tab, initialEmptyUrl, keptFocus, restoringFocus]);

  useBinding(
    httpKeymap.send,
    () => {
      if (!sending) {
        sendRequest();
      }
    },
    ready,
  );
  useBinding(
    httpKeymap.focusUrl,
    () => {
      const urlInput =
        root.current?.querySelector<HTMLInputElement>('.http-url-input');
      if (urlInput !== null && urlInput !== undefined) {
        urlInput.focus({ preventScroll: true });
        urlInput.select();
      }
    },
    ready,
  );
  const hasVisibleBodyFind =
    ready && bodyFinding && leftSection === 'body' && isRawBody;
  const hasVisibleResponseFind = ready && responseFinding && canFindResponse;

  useBinding(
    httpKeymap.stopFinding,
    () => {
      const active = document.activeElement;
      const focusBody = () => {
        const target =
          root.current?.querySelector<HTMLElement>(
            '.http-raw-editor .editor-content',
          ) ?? root.current;
        target?.focus({ preventScroll: true });
      };
      const focusResponse = () => {
        const target =
          root.current?.querySelector<HTMLElement>(
            '.http-right-column .viewer-body',
          ) ??
          root.current?.querySelector<HTMLElement>('.http-right-column') ??
          root.current;
        target?.focus({ preventScroll: true });
      };
      if (
        hasVisibleBodyFind &&
        active instanceof Element &&
        active.closest('.http-left-column') !== null
      ) {
        updateUi({ bodyFinding: false, bodyReplacing: false });
        focusBody();
        return;
      }
      if (hasVisibleResponseFind) {
        updateUi({ responseFinding: false });
        focusResponse();
        return;
      }
      if (hasVisibleBodyFind) {
        updateUi({ bodyFinding: false, bodyReplacing: false });
        focusBody();
      }
    },
    hasVisibleBodyFind || hasVisibleResponseFind,
  );
  useBinding(
    httpKeymap.cancel,
    () => {
      const active = document.activeElement;
      if (!(
        active instanceof Element &&
        active.closest('.menu, .floating-search') !== null
      )) {
        cancelRequest();
      }
    },
    ready && sending,
    { fallback: true },
  );
  useBinding(
    httpKeymap.find,
    () => {
      if (!ready) {
        return;
      }
      const active = document.activeElement;
      if (
        active instanceof Element &&
        active.closest('.http-raw-editor') !== null
      ) {
        return;
      }
      if (
        active instanceof Element &&
        active.closest('.http-right-column') !== null
      ) {
        if (canFindResponse) {
          askResponseFind();
          return;
        }
        if (leftSection === 'body' && isRawBody) {
          askBodyFind(false);
        }
        return;
      }
      if (leftSection === 'body' && isRawBody) {
        askBodyFind(false);
        return;
      }
      if (canFindResponse) {
        askResponseFind();
      }
    },
    ready,
  );

  return (
    <div
      ref={root}
      tabIndex={-1}
      {...{ [focusNameAttribute]: 'workbench' }}
      className="repository http http-workbench"
    >
      <div
        className="columns bars-below http-columns"
        style={{
          gridTemplateColumns: `minmax(0, ${share}fr) minmax(0, ${1 - share}fr)`,
        }}
      >
        {ready ? (
          <>
            <RequestColumn />
            <ResponseColumn />
          </>
        ) : (
          <>
            <section className="column http-left-column" />
            <section className="column viewer http-right-column" />
          </>
        )}
      </div>
    </div>
  );
}

function KeyedHttpWorkbench() {
  const tab = useHttp((state) => state.tab);
  return <HttpWorkbench key={tab ?? 'empty'} />;
}

export function HttpTool({
  active,
  post,
  listen,
  views = noViews,
}: {
  active: boolean;
  post: (message: HttpToHost) => void;
  listen: (handler: (message: HttpToWebview) => void) => () => void;
  views?: ToolViews;
}) {
  const [store] = useState(() => createHttpStore(post, {}, views));

  useEffect(() => listen(store.getState().receive), [listen, store]);
  useEffect(() => views.onRelease(store.getState().releaseTab), [views, store]);
  useEffect(() => {
    const flush = () => store.getState().keepTabs();
    window.addEventListener('pagehide', flush);
    return () => window.removeEventListener('pagehide', flush);
  }, [store]);

  if (!active) {
    return null;
  }

  return (
    <HttpStore value={store}>
      <KeyedHttpWorkbench />
    </HttpStore>
  );
}
