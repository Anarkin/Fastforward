import { useMemo, useRef } from 'react';
import {
  sizedStatus,
  utf8ByteLength,
} from '../../../components/editing/page/status';
import { Chips } from '../../../lib/page/chips';
import { followDrag } from '../../../lib/page/followDrag';
import { keymap } from '../../../lib/page/keymap';
import { MenuButton } from '../../../lib/page/menu';
import { StatusLine } from '../../../lib/page/statusLine';
import { labelTip, tip } from '../../../lib/page/tips';
import { Toolbar } from '../../../lib/page/toolbar';
import { useZoomWheel } from '../../../lib/page/zoomKeys';
import { clicked } from '../../../lib/shared/keymap';
import { strings } from '../../../lib/shared/strings';
import { useShell, useShellActions } from '../../../shell/page/store';
import { useTabZoom } from '../../../shell/page/tabZoom';
import { rawFormats, type KeyValueRow } from '../shared/model';
import { AuthPanel } from './authPanel';
import { BodyPanel } from './bodyPanel';
import { KeyValueTable } from './keyValueTable';
import { RequestBar } from './requestBar';
import { shownDraft, shownUiView } from './state';
import { useHttp, useHttpActions } from './store';
import { leftSections, type LeftSection } from './tabView';

function countEnabledParams(rows: readonly KeyValueRow[]): number {
  return rows.filter(
    (r) => r.enabled && (r.name.trim() !== '' || r.value.trim() !== ''),
  ).length;
}

function countNamedEnabled(rows: readonly KeyValueRow[]): number {
  return rows.filter((r) => r.enabled && r.name.trim() !== '').length;
}

function timeoutFace(ms: number): string {
  const { timeouts } = strings.http.options;
  if (ms === 0) {
    return timeouts.none;
  }
  if (ms === 10_000) {
    return timeouts.s10;
  }
  if (ms === 30_000) {
    return timeouts.s30;
  }
  if (ms === 60_000) {
    return timeouts.s60;
  }
  return timeouts.custom(ms);
}

const presetTimeouts: readonly {
  readonly ms: number;
  readonly label: string;
}[] = [
  { ms: 10_000, label: strings.http.options.timeouts.s10 },
  { ms: 30_000, label: strings.http.options.timeouts.s30 },
  { ms: 60_000, label: strings.http.options.timeouts.s60 },
  { ms: 0, label: strings.http.options.timeouts.none },
];

function ParamsPane() {
  const params = useHttp((state) => shownDraft(state)?.params);
  const { setParams } = useHttpActions();
  if (params === undefined) {
    return null;
  }
  return (
    <div className="column-body http-pane-body">
      <KeyValueTable tableName="params" rows={params} onChange={setParams} />
    </div>
  );
}

function HeadersPane() {
  const headers = useHttp((state) => shownDraft(state)?.headers);
  const { setHeaders } = useHttpActions();
  if (headers === undefined) {
    return null;
  }
  return (
    <div className="column-body http-pane-body">
      <KeyValueTable tableName="headers" rows={headers} onChange={setHeaders} />
    </div>
  );
}

function VarsPane() {
  const variables = useHttp((state) => shownDraft(state)?.variables);
  const { setVariables } = useHttpActions();
  if (variables === undefined) {
    return null;
  }
  return (
    <div className="column-body http-pane-body">
      <KeyValueTable
        tableName="vars"
        rows={variables}
        onChange={setVariables}
      />
    </div>
  );
}

export function RequestColumn() {
  const column = useRef<HTMLElement>(null);
  const tab = useHttp((state) => state.tab);
  const hasDraft = useHttp((state) => shownDraft(state) !== undefined);
  const leftSection = useHttp((state) => shownUiView(state).leftSection);
  const paramsCount = useHttp((state) => {
    const rows = shownDraft(state)?.params;
    return rows === undefined ? 0 : countEnabledParams(rows);
  });
  const headersCount = useHttp((state) => {
    const rows = shownDraft(state)?.headers;
    return rows === undefined ? 0 : countNamedEnabled(rows);
  });
  const varsCount = useHttp((state) => {
    const rows = shownDraft(state)?.variables;
    return rows === undefined ? 0 : countNamedEnabled(rows);
  });
  const followRedirects = useHttp(
    (state) => shownDraft(state)?.options.followRedirects ?? true,
  );
  const verifyTls = useHttp(
    (state) => shownDraft(state)?.options.verifyTls ?? true,
  );
  const timeoutMs = useHttp(
    (state) => shownDraft(state)?.options.timeoutMs ?? 30_000,
  );
  const body = useHttp((state) => shownDraft(state)?.body);
  const rawText = useHttp((state) => shownDraft(state)?.rawText ?? '');
  const bodyStatus = useHttp((state) =>
    state.tab !== undefined && state.bodyStatus?.tab === state.tab
      ? state.bodyStatus
      : undefined,
  );
  const hasRawText = rawText.trim() !== '';
  const fallbackRawBytes = useMemo(
    () =>
      leftSection === 'body' && body?.kind === 'raw' && bodyStatus === undefined
        ? utf8ByteLength(rawText)
        : undefined,
    [leftSection, body?.kind, bodyStatus, rawText],
  );
  const rawBytes =
    leftSection === 'body' && body?.kind === 'raw'
      ? (() => {
          const bytes = bodyStatus?.size ?? fallbackRawBytes;
          return body.rawFile !== undefined && bytes === 0 ? undefined : bytes;
        })()
      : undefined;
  const requestStatus =
    leftSection === 'body' && body?.kind === 'raw'
      ? sizedStatus(rawBytes, bodyStatus?.chips)
      : undefined;
  const scrolling = useShell((state) => state.scrolling);
  const showWhitespace = useShell((state) => state.textView.showWhitespace);
  const wordWrap = useShell((state) => state.textView.wordWrap);
  const { changeTextView } = useShellActions();
  const {
    setLeftSection,
    setLeftShare,
    setOptions,
    setRawFormat,
    askBodyFormat,
  } = useHttpActions();
  const zoom = useTabZoom(tab);

  useZoomWheel(
    column,
    (steps) => zoom.zoomBy(steps),
    undefined,
    tab !== undefined && hasDraft,
  );

  if (!hasDraft) {
    return <section ref={column} className="column http-left-column" />;
  }

  const labelFor = (section: LeftSection): string => {
    const { tabs } = strings.http;
    switch (section) {
      case 'params':
        return paramsCount > 0 ? tabs.paramsCount(paramsCount) : tabs.params;
      case 'headers':
        return headersCount > 0
          ? tabs.headersCount(headersCount)
          : tabs.headers;
      case 'vars':
        return varsCount > 0 ? tabs.varsCount(varsCount) : tabs.vars;
      case 'body':
        return tabs.body;
      case 'auth':
        return tabs.auth;
      default:
        return section satisfies never;
    }
  };

  const hasCustomTimeout = !presetTimeouts.some(
    (item) => item.ms === timeoutMs,
  );
  const timeoutItems = [
    ...(hasCustomTimeout
      ? [
          {
            label: timeoutFace(timeoutMs),
            checked: true,
            onClick: () => setOptions({ timeoutMs }),
          },
        ]
      : []),
    ...presetTimeouts.map((item) => ({
      label: item.label,
      checked: timeoutMs === item.ms,
      onClick: () => setOptions({ timeoutMs: item.ms }),
    })),
  ];

  const startResize = (event: React.PointerEvent<HTMLDivElement>) => {
    if (clicked(keymap.drag, event) === undefined) {
      return;
    }
    const container = event.currentTarget.closest('.http-columns');
    if (!(container instanceof HTMLElement)) {
      return;
    }
    event.preventDefault();
    const target = event.currentTarget;
    target.setPointerCapture(event.pointerId);
    document.body.classList.add('resizing');
    followDrag(
      window,
      (moveEvent: PointerEvent) => {
        const rect = container.getBoundingClientRect();
        if (rect.width > 0) {
          setLeftShare((moveEvent.clientX - rect.left) / rect.width);
        }
      },
      () => {
        document.body.classList.remove('resizing');
      },
    );
  };

  return (
    <section
      ref={column}
      className="column viewer editor http-left-column search-scope"
    >
      <header className="column-title">
        <StatusLine empty={requestStatus === undefined}>
          {requestStatus !== undefined && <Chips chips={requestStatus} />}
        </StatusLine>
        <Toolbar className="column-start">
          <button
            type="button"
            className={
              followRedirects
                ? 'nav-button worded toggle active'
                : 'nav-button worded toggle'
            }
            aria-pressed={followRedirects}
            {...labelTip(strings.http.options.followRedirects)}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => setOptions({ followRedirects: !followRedirects })}
          >
            {strings.http.options.redirectsFace}
          </button>
          <button
            type="button"
            className={
              verifyTls
                ? 'nav-button worded toggle active'
                : 'nav-button worded toggle'
            }
            aria-pressed={verifyTls}
            {...labelTip(strings.http.options.verifyTls)}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => setOptions({ verifyTls: !verifyTls })}
          >
            {strings.http.options.tlsFace}
          </button>
          <MenuButton
            title={strings.http.options.timeoutLabel}
            label={timeoutFace(timeoutMs)}
            scrolling={scrolling}
            items={timeoutItems}
          />
          {leftSection === 'body' && body?.kind === 'raw' && (
            <>
              {body.rawFormat === 'json' && (
                <button
                  type="button"
                  className="nav-button worded"
                  disabled={!hasRawText}
                  {...tip(strings.http.formatJsonTip)}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={askBodyFormat}
                >
                  {strings.http.formatJson}
                </button>
              )}
              <MenuButton
                title={strings.common.language}
                label={strings.http.rawFormats[body.rawFormat]}
                scrolling={scrolling}
                items={rawFormats.map((fmt) => ({
                  label: strings.http.rawFormats[fmt],
                  checked: fmt === body.rawFormat,
                  onClick: () => setRawFormat(fmt),
                }))}
              />
              <Toolbar className="viewer-toggles">
                <button
                  type="button"
                  className={
                    showWhitespace
                      ? 'nav-button worded toggle active'
                      : 'nav-button worded toggle'
                  }
                  aria-pressed={showWhitespace}
                  {...labelTip(strings.common.showWhitespace)}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() =>
                    changeTextView({ showWhitespace: !showWhitespace })
                  }
                >
                  {strings.common.whitespaceFace}
                </button>
                <button
                  type="button"
                  className={
                    wordWrap
                      ? 'nav-button worded toggle active'
                      : 'nav-button worded toggle'
                  }
                  aria-pressed={wordWrap}
                  {...labelTip(strings.common.wrap)}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => changeTextView({ wordWrap: !wordWrap })}
                >
                  {strings.common.wrapFace}
                </button>
              </Toolbar>
            </>
          )}
        </Toolbar>
      </header>

      <div className="http-pane-head">
        <span className="http-pane-title">{strings.http.tabs.request}</span>
      </div>

      <RequestBar />

      <div className="http-column-bar">
        <Toolbar role="tablist" aria-label={strings.http.tabs.request}>
          {leftSections.map((section) => {
            const active = leftSection === section;
            return (
              <button
                key={section}
                type="button"
                role="tab"
                aria-selected={active}
                className={
                  active
                    ? 'nav-button worded toggle active'
                    : 'nav-button worded toggle'
                }
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => setLeftSection(section)}
              >
                {labelFor(section)}
              </button>
            );
          })}
        </Toolbar>
      </div>

      {leftSection === 'params' && <ParamsPane />}
      {leftSection === 'body' && <BodyPanel />}
      {leftSection === 'headers' && <HeadersPane />}
      {leftSection === 'auth' && <AuthPanel />}
      {leftSection === 'vars' && <VarsPane />}

      <div
        className="resizer"
        onPointerDown={startResize}
        onDoubleClick={() => setLeftShare(0.5)}
      />
    </section>
  );
}
