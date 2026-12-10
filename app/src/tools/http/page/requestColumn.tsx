import { useRef } from 'react';
import { followDrag } from '../../../lib/page/followDrag';
import { keymap } from '../../../lib/page/keymap';
import { MenuButton } from '../../../lib/page/menu';
import { labelTip } from '../../../lib/page/tips';
import { Toolbar } from '../../../lib/page/toolbar';
import { useZoomWheel } from '../../../lib/page/zoomKeys';
import { clicked } from '../../../lib/shared/keymap';
import { strings } from '../../../lib/shared/strings';
import { useShell } from '../../../shell/page/store';
import { useTabZoom } from '../../../shell/page/tabZoom';
import type { KeyValueRow } from '../shared/model';
import { AuthPanel } from './authPanel';
import { BodyPanel } from './bodyPanel';
import { KeyValueTable } from './keyValueTable';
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
  const bodyKind = useHttp((state) => shownDraft(state)?.body.kind);
  const rawFormat = useHttp((state) => shownDraft(state)?.body.rawFormat);
  const authKind = useHttp((state) => shownDraft(state)?.auth.kind);
  const followRedirects = useHttp(
    (state) => shownDraft(state)?.options.followRedirects ?? true,
  );
  const verifyTls = useHttp(
    (state) => shownDraft(state)?.options.verifyTls ?? true,
  );
  const timeoutMs = useHttp(
    (state) => shownDraft(state)?.options.timeoutMs ?? 30_000,
  );
  const scrolling = useShell((state) => state.scrolling);
  const { setLeftSection, setLeftShare, setOptions } = useHttpActions();
  const zoom = useTabZoom(tab);

  useZoomWheel(
    column,
    (steps) => zoom.zoomBy(steps),
    undefined,
    tab !== undefined && hasDraft,
  );

  if (
    !hasDraft ||
    bodyKind === undefined ||
    rawFormat === undefined ||
    authKind === undefined
  ) {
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
        if (bodyKind === 'raw') {
          return tabs.bodyRaw[rawFormat];
        }
        if (bodyKind === 'urlencoded') {
          return tabs.bodyForm;
        }
        if (bodyKind === 'multipart') {
          return tabs.bodyMultipart;
        }
        return tabs.body;
      case 'auth':
        if (authKind === 'bearer') {
          return tabs.authBearer;
        }
        if (authKind === 'basic') {
          return tabs.authBasic;
        }
        if (authKind === 'apiKey') {
          return tabs.authApiKey;
        }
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
        </Toolbar>
      </header>

      <div className="http-column-bar">
        <Toolbar role="tablist" aria-label={strings.tools.http}>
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
