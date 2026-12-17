import * as assert from 'node:assert';
import { JSDOM } from 'jsdom';
import { act, useState } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { suite, test } from 'vitest';
import { useStore } from 'zustand';
import { createShellStore, ShellStore } from '../../../../../shell/page/store';
import {
  emptyRequestDraft,
  tabTitleOf,
  type KeyValueRow,
  type MultipartRow,
} from '../../../../../tools/http/shared/model';
import type { HttpToHost } from '../../../../../tools/http/shared/protocol';
import { KeyValueTable } from '../../../../../tools/http/page/keyValueTable';
import { MultipartTable } from '../../../../../tools/http/page/multipartTable';
import { RequestColumn } from '../../../../../tools/http/page/requestColumn';
import { ResponseColumn } from '../../../../../tools/http/page/responseColumn';
import { ResponseImagePreview } from '../../../../../tools/http/page/responseImagePreview';
import { effectiveResponseEncoding } from '../../../../../tools/http/page/state';
import {
  createHttpStore,
  HttpStore,
} from '../../../../../tools/http/page/store';
import { defaultUiView } from '../../../../../tools/http/page/tabView';
import { defaultSettings } from '../../../../helpers/fixtures';
import { mounted, typed } from '../../../../helpers/mounted';

const response = (id: number) => ({
  id,
  status: 200,
  statusText: 'OK',
  headers: [],
  redirects: [],
  durationMs: 1,
  sizeBytes: 1,
  viewSizeBytes: 1,
  binary: false,
  detectedEncoding: undefined,
  contentType: 'text/plain',
  language: 'plaintext',
  canPretty: false,
  pretty: false,
  previewKind: undefined,
  truncated: false,
});

suite('HTTP page store and workbench components', () => {
  test('syncs URL and query parameters two-way and posts draft updates and send/cancel messages', () => {
    const sent: HttpToHost[] = [];
    const store = createHttpStore((msg) => sent.push(msg));

    store.getState().receive({
      type: 'show',
      tab: 'http-1',
      session: {
        tab: 'http-1',
        draft: {
          ...emptyRequestDraft(),
          method: 'GET',
          url: 'https://httpbun.com/get?a=1',
          params: [{ id: 'p1', enabled: true, name: 'a', value: '1' }],
        },
        sending: false,
      },
    });

    store.getState().setUrl('https://httpbun.com/get?a=2&b={{var}}');
    assert.deepStrictEqual(
      store
        .getState()
        .session?.draft.params.map(({ name, value }) => ({ name, value })),
      [
        { name: 'a', value: '2' },
        { name: 'b', value: '{{var}}' },
      ],
    );

    store.getState().setParams([
      { id: 'p1', enabled: false, name: 'a', value: '2' },
      { id: 'p2', enabled: true, name: 'b', value: '{{var}}' },
    ]);
    assert.strictEqual(
      store.getState().session?.draft.url,
      'https://httpbun.com/get?b={{var}}',
    );

    sent.length = 0;
    store.getState().sendRequest();
    assert.deepStrictEqual(sent, [{ type: 'send', tab: 'http-1' }]);

    store.getState().receive({
      type: 'sending',
      tab: 'http-1',
      sending: true,
    });
    assert.strictEqual(store.getState().session?.sending, true);

    sent.length = 0;
    store.getState().cancelRequest();
    assert.deepStrictEqual(sent, [{ type: 'cancel', tab: 'http-1' }]);
  });

  test('renders RequestBar, RequestColumn, and ResponseColumn with status chips, response headers, and redirect hops', () => {
    const shellStore = createShellStore(() => undefined, {
      textView: defaultSettings().text,
      scrolling: { wheelRows: 10, smooth: true, smoothSnap: true },
    });
    const httpStore = createHttpStore(() => undefined, {
      tab: 'http-1',
      uiViews: new Map([
        ['http-1', { ...defaultUiView, rightSection: 'headers' }],
      ]),
      session: {
        tab: 'http-1',
        draft: {
          ...emptyRequestDraft(),
          title: 'Get Users',
          method: 'POST',
          url: 'https://httpbun.com/post?limit=5',
          params: [{ id: 'p1', enabled: true, name: 'limit', value: '5' }],
          headers: [
            {
              id: 'h1',
              enabled: true,
              name: 'Content-Type',
              value: 'application/json',
            },
          ],
          auth: { kind: 'bearer', token: '{{token}}' },
          variables: [{ id: 'v1', enabled: true, name: 'token', value: 'abc' }],
        },
        sending: false,
        response: {
          id: 1,
          status: 200,
          statusText: 'OK',
          headers: [{ name: 'Content-Type', value: 'application/json' }],
          redirects: [
            { status: 302, method: 'GET', url: 'https://httpbun.com/old' },
          ],
          durationMs: 128,
          sizeBytes: 256,
          viewSizeBytes: 0,
          binary: false,
          detectedEncoding: 'utf-8',
          contentType: 'application/json',
          language: 'json',
          canPretty: true,
          pretty: true,
          previewKind: undefined,
          truncated: false,
        },
      },
    });

    const html = renderToStaticMarkup(
      <ShellStore.Provider value={shellStore}>
        <HttpStore.Provider value={httpStore}>
          <RequestColumn />
          <ResponseColumn />
        </HttpStore.Provider>
      </ShellStore.Provider>,
    );

    const doc = new JSDOM(html).window.document;
    const leftColumn = doc.querySelector('.http-left-column');
    const rightColumn = doc.querySelector('.http-right-column');
    assert.ok(leftColumn !== null && rightColumn !== null);
    assert.strictEqual(
      leftColumn.querySelector('.http-pane-head .http-pane-title')?.textContent,
      'Request',
    );
    assert.ok(leftColumn.querySelector('.http-request-bar') !== null);
    assert.strictEqual(
      rightColumn.querySelector('.http-pane-head')?.textContent,
      'Response',
    );
    const responseStatus = rightColumn.querySelector(
      '.column-title .column-status',
    );
    assert.ok(responseStatus !== null);
    assert.match(responseStatus.textContent ?? '', /200 OK/);
    assert.match(responseStatus.textContent ?? '', /128 ms/);
    assert.match(responseStatus.textContent ?? '', /256/);
    assert.doesNotMatch(responseStatus.textContent ?? '', /256 B/);

    assert.match(html, /POST/);
    assert.match(html, /https:\/\/httpbun\.com\/post\?limit=5/);
    assert.match(html, /Redirects followed/);
    assert.match(html, /1\. GET 302 → https:\/\/httpbun\.com\/old/);
    assert.match(html, /application\/json/);
  });

  test('keeps DOM focus on the ghost input across sequential characters in KeyValueTable and MultipartTable', async () => {
    const shellStore = createShellStore(() => undefined, {
      textView: defaultSettings().text,
      scrolling: { wheelRows: 10, smooth: true, smoothSnap: true },
    });
    const httpStore = createHttpStore(() => undefined);

    function Harness() {
      const [kvRows, setKvRows] = useState<readonly KeyValueRow[]>([]);
      const [mpRows, setMpRows] = useState<readonly MultipartRow[]>([]);
      return (
        <ShellStore.Provider value={shellStore}>
          <HttpStore.Provider value={httpStore}>
            <div id="kv">
              <KeyValueTable rows={kvRows} onChange={setKvRows} />
            </div>
            <div id="mp">
              <MultipartTable
                rows={mpRows}
                onChange={setMpRows}
                onChooseFile={() => undefined}
              />
            </div>
          </HttpStore.Provider>
        </ShellStore.Provider>
      );
    }

    await mounted(<Harness />, (main, win) => {
      const kvName = main.querySelector<HTMLInputElement>(
        '#kv input[type="text"]',
      );
      assert.ok(kvName !== null);
      kvName.focus();
      assert.strictEqual(win.document.activeElement, kvName);

      typed(kvName, 'a');
      assert.strictEqual(
        main.querySelectorAll('#kv input[type="text"]').length,
        4,
      );
      assert.strictEqual(win.document.activeElement, kvName);
      typed(kvName, 'ab');
      assert.strictEqual(win.document.activeElement, kvName);
      assert.strictEqual(kvName.value, 'ab');

      const mpInputs = main.querySelectorAll<HTMLInputElement>(
        '#mp input[type="text"]',
      );
      const mpValue = mpInputs[1];
      assert.ok(mpValue !== undefined);
      mpValue.focus();
      assert.strictEqual(win.document.activeElement, mpValue);

      typed(mpValue, 'x');
      assert.strictEqual(
        main.querySelectorAll('#mp input[type="text"]').length,
        6,
      );
      assert.strictEqual(win.document.activeElement, mpValue);
      typed(mpValue, 'xy');
      assert.strictEqual(win.document.activeElement, mpValue);
      assert.strictEqual(mpValue.value, 'xy');
    });
  });

  test('requests syntax coloring for an explicit responseLanguage even when global highlightSyntax is off', async () => {
    const sent: HttpToHost[] = [];
    const shellStore = createShellStore(() => undefined, {
      textView: {
        ...defaultSettings().text,
        highlightSyntax: false,
        highlightOccurrences: false,
      },
      scrolling: { wheelRows: 10, smooth: true, smoothSnap: true },
    });
    const httpStore = createHttpStore((msg) => sent.push(msg), {
      tab: 'http-1',
      uiViews: new Map([
        ['http-1', { ...defaultUiView, responseLanguage: 'xml' }],
      ]),
      session: {
        tab: 'http-1',
        draft: emptyRequestDraft(),
        sending: false,
        response: {
          id: 1,
          status: 200,
          statusText: 'OK',
          headers: [{ name: 'Content-Type', value: 'text/plain' }],
          redirects: [],
          durationMs: 12,
          sizeBytes: 18,
          viewSizeBytes: 0,
          binary: false,
          detectedEncoding: 'utf-8',
          contentType: 'text/plain',
          language: 'plaintext',
          canPretty: false,
          pretty: false,
          previewKind: undefined,
          truncated: false,
        },
      },
    });
    httpStore.setState((s) => ({
      session:
        s.session?.response === undefined
          ? s.session
          : {
              ...s.session,
              response: { ...s.session.response, viewSizeBytes: 18 },
            },
    }));

    const workerMessages: unknown[] = [];
    class FakeWorker {
      postMessage(message: unknown): void {
        workerMessages.push(message);
      }
      addEventListener(): void {}
      removeEventListener(): void {}
      terminate(): void {}
    }

    const dom = new JSDOM('<!doctype html><main></main>');
    dom.window.matchMedia = () =>
      Object.assign(new dom.window.EventTarget(), {
        matches: false,
        media: '',
        onchange: null,
        addListener: () => undefined,
        removeListener: () => undefined,
      });
    const globals = {
      window: dom.window,
      document: dom.window.document,
      location: new URL('file:///page/index.html'),
      Element: dom.window.Element,
      HTMLElement: dom.window.HTMLElement,
      matchMedia: dom.window.matchMedia,
      getComputedStyle: dom.window.getComputedStyle.bind(dom.window),
      devicePixelRatio: 1,
      Worker: FakeWorker,
      ResizeObserver: class {
        observe(): void {}
        unobserve(): void {}
        disconnect(): void {}
      },
      IS_REACT_ACT_ENVIRONMENT: true,
    };
    const saved = Object.fromEntries(
      Object.keys(globals).map((name) => [name, Reflect.get(globalThis, name)]),
    );
    Object.assign(globalThis, globals);
    try {
      const { createRoot } = await import('react-dom/client');
      const main = dom.window.document.querySelector('main');
      assert.ok(main);
      const root = createRoot(main);
      await act(async () => {
        root.render(
          <ShellStore.Provider value={shellStore}>
            <HttpStore.Provider value={httpStore}>
              <ResponseColumn />
            </HttpStore.Provider>
          </ShellStore.Provider>,
        );
      });
      const readAsk = sent.find(
        (msg): msg is Extract<HttpToHost, { type: 'readText' }> =>
          msg.type === 'readText',
      );
      assert.ok(readAsk !== undefined);
      await act(async () => {
        httpStore.getState().receive({
          type: 'text',
          tab: 'http-1',
          request: readAsk.request,
          text: '<ok/>',
        });
      });
      assert.strictEqual(
        workerMessages.some(
          (msg) =>
            typeof msg === 'object' &&
            msg !== null &&
            'language' in msg &&
            msg.language === 'xml',
        ),
        true,
      );
      await act(async () => {
        root.unmount();
      });
    } finally {
      Object.assign(globalThis, saved);
    }
  });

  test('preserves Auth credentials across mode switches, keeps custom Content-Type on rawFormat changes, keeps tabTitleOf untruncated, preserves encoding/language on pretty toggle, and hides stale response chrome on error', () => {
    const store = createHttpStore(() => undefined);
    store.getState().receive({
      type: 'show',
      tab: 'http-1',
      session: {
        tab: 'http-1',
        draft: {
          ...emptyRequestDraft(),
          headers: [
            {
              id: 'h1',
              enabled: true,
              name: 'Content-Type',
              value: 'application/vnd.api+json',
            },
          ],
        },
        sending: false,
      },
    });

    store.getState().setAuth({ kind: 'bearer', token: 'secret-tok' });
    store.getState().chooseAuthKind('none');
    assert.deepStrictEqual(store.getState().session?.draft.auth, {
      kind: 'none',
    });
    store.getState().chooseAuthKind('bearer');
    assert.deepStrictEqual(store.getState().session?.draft.auth, {
      kind: 'bearer',
      token: 'secret-tok',
    });

    store.getState().setRawFormat('xml');
    assert.strictEqual(
      store.getState().session?.draft.headers[0]?.value,
      'application/vnd.api+json',
    );

    const flushFlags: boolean[] = [];
    const offFlush = store
      .getState()
      .registerBodyFlush('http-1', (force = false) => {
        flushFlags.push(force);
      });
    store.getState().setMethod('POST');
    store.getState().keepTabs();
    offFlush();
    assert.deepStrictEqual(flushFlags, [false, true]);

    const longUrl =
      'https://api.example.com/v1/organizations/acme/projects/workbench/deployments/latest';
    assert.strictEqual(
      tabTitleOf(
        { ...emptyRequestDraft(), method: 'GET', url: longUrl },
        'New',
      ),
      'GET api.example.com/v1/organizations/acme/projects/workbench/deployments/latest',
    );

    const sampleResp = {
      id: 1,
      status: 200,
      statusText: 'OK',
      headers: [{ name: 'X-Test', value: '1' }],
      redirects: [],
      durationMs: 25,
      sizeBytes: 12,
      viewSizeBytes: 12,
      binary: false,
      detectedEncoding: 'utf-8' as const,
      contentType: 'application/json',
      language: 'json',
      canPretty: true,
      pretty: true,
      previewKind: undefined,
      truncated: false,
    };
    store.getState().receive({
      type: 'responded',
      tab: 'http-1',
      response: sampleResp,
      kind: 'response',
    });
    store.getState().updateUi({
      rightSection: 'headers',
      responseEncoding: 'windows-1252',
      responseLanguage: 'xml',
    });
    store.getState().receive({
      type: 'responded',
      tab: 'http-1',
      response: { ...sampleResp, id: 2, pretty: false },
      kind: 'pretty',
    });
    assert.strictEqual(
      store.getState().uiOf('http-1').responseEncoding,
      'windows-1252',
    );
    assert.strictEqual(store.getState().uiOf('http-1').responseLanguage, 'xml');
    assert.strictEqual(store.getState().uiOf('http-1').rightSection, 'headers');

    store.getState().receive({
      type: 'responded',
      tab: 'http-1',
      response: { ...sampleResp, id: 3 },
      kind: 'response',
    });
    assert.strictEqual(store.getState().uiOf('http-1').rightSection, 'headers');
    assert.strictEqual(
      store.getState().uiOf('http-1').responseEncoding,
      undefined,
    );

    store.getState().receive({
      type: 'sending',
      tab: 'http-1',
      sending: false,
      error: 'Request cancelled.',
    });
    const shellStore = createShellStore(() => undefined, {
      textView: defaultSettings().text,
      scrolling: { wheelRows: 10, smooth: true, smoothSnap: true },
    });
    const snapshotStore = createHttpStore(() => undefined, store.getState());
    const errorHtml = renderToStaticMarkup(
      <ShellStore.Provider value={shellStore}>
        <HttpStore.Provider value={snapshotStore}>
          <ResponseColumn />
        </HttpStore.Provider>
      </ShellStore.Provider>,
    );
    assert.match(errorHtml, /Request cancelled\./);
    assert.doesNotMatch(errorHtml, /200 OK/);
    assert.doesNotMatch(errorHtml, /Headers \(1\)/);
  });

  test('does not trigger a ResizeObserver loop when ResponseImagePreview reports shown zoom', async () => {
    const shellStore = createShellStore(() => undefined, {
      textView: defaultSettings().text,
      scrolling: { wheelRows: 10, smooth: true, smoothSnap: true },
    });
    const httpStore = createHttpStore(() => undefined, { tab: 'http-1' });
    let observerCount = 0;

    function PreviewHarness() {
      const scale = useStore(
        httpStore,
        (state) => state.imageZooms.get('http-1')?.scale,
      );
      const onShown = (shown: number) =>
        httpStore.getState().setImageShown('http-1', shown);
      return (
        <ShellStore.Provider value={shellStore}>
          <HttpStore.Provider value={httpStore}>
            <ResponseImagePreview
              url="app://local/http-response?tab=http-1&rev=1"
              vector={false}
              scale={scale}
              onShown={onShown}
              onResetScale={() =>
                httpStore.getState().setImageZoom('http-1', undefined)
              }
              onWheelZoom={() => undefined}
            />
          </HttpStore.Provider>
        </ShellStore.Provider>
      );
    }

    const dom = new JSDOM('<!doctype html><main></main>');
    dom.window.matchMedia = () =>
      Object.assign(new dom.window.EventTarget(), {
        matches: false,
        media: '',
        onchange: null,
        addListener: () => undefined,
        removeListener: () => undefined,
      });
    const globals = {
      window: dom.window,
      document: dom.window.document,
      Element: dom.window.Element,
      HTMLElement: dom.window.HTMLElement,
      matchMedia: dom.window.matchMedia,
      devicePixelRatio: 1,
      ResizeObserver: class {
        constructor(private readonly callback: () => void) {
          observerCount += 1;
        }
        observe(): void {
          this.callback();
        }
        unobserve(): void {}
        disconnect(): void {}
      },
      IS_REACT_ACT_ENVIRONMENT: true,
    };
    const saved = Object.fromEntries(
      Object.keys(globals).map((name) => [name, Reflect.get(globalThis, name)]),
    );
    Object.assign(globalThis, globals);
    try {
      const { createRoot } = await import('react-dom/client');
      const main = dom.window.document.querySelector('main');
      assert.ok(main);
      const root = createRoot(main);
      await act(async () => {
        root.render(<PreviewHarness />);
      });
      assert.ok(
        observerCount <= 2,
        `Expected bounded ResizeObserver instances, got ${observerCount}`,
      );
      await act(async () => {
        root.unmount();
      });
    } finally {
      Object.assign(globalThis, saved);
    }
  });

  test('preserves query params across unclosed {{ typing, syncs managed Content-Type across body kinds, auto-names multipart file parts, bounds caches to 3 tabs, and decodes Pretty responses as UTF-8', () => {
    const sent: HttpToHost[] = [];
    const store = createHttpStore((msg) => sent.push(msg));
    store.getState().receive({
      type: 'show',
      tab: 't1',
      session: {
        tab: 't1',
        draft: {
          ...emptyRequestDraft(),
          url: 'https://api.example/users?page=1&sort=asc',
          params: [
            { id: 'p1', enabled: true, name: 'page', value: '1' },
            { id: 'p2', enabled: true, name: 'sort', value: 'asc' },
          ],
          headers: [
            {
              id: 'h1',
              enabled: true,
              name: 'Content-Type',
              value: 'application/json',
            },
          ],
          body: {
            kind: 'multipart',
            rawFormat: 'json',
            urlencoded: [],
            multipart: [
              {
                id: 'mp-1',
                enabled: true,
                name: '',
                kind: 'file',
                value: '',
                contentType: '',
              },
            ],
          },
        },
        sending: false,
      },
    });

    const beforeParams = store.getState().session?.draft.params;
    store.getState().setUrl('https://api.example/{{/users?page=1&sort=asc');
    assert.strictEqual(store.getState().session?.draft.params, beforeParams);

    store.getState().setBodyKind('urlencoded');
    assert.strictEqual(
      store.getState().session?.draft.headers[0]?.value,
      'application/x-www-form-urlencoded',
    );
    store.getState().setBodyKind('raw');
    assert.strictEqual(
      store.getState().session?.draft.headers[0]?.value,
      'application/json',
    );

    sent.length = 0;
    store.getState().receive({
      type: 'partFileChosen',
      tab: 't1',
      rowId: 'mp-1',
      file: 'C:/Uploads/avatar.png',
      fileName: 'avatar.png',
    });
    assert.strictEqual(
      store.getState().session?.draft.body.multipart[0]?.name,
      'avatar',
    );
    assert.strictEqual(
      sent.some((m) => m.type === 'updateDraft'),
      true,
    );

    for (const id of ['t1', 't2', 't3', 't4']) {
      store.getState().receive({
        type: 'show',
        tab: id,
        session: { tab: id, draft: emptyRequestDraft(), sending: false },
      });
      store.getState().keepBytes(id, {
        version: '1:raw',
        start: 0,
        data: [1],
        asked: 1,
      });
    }
    assert.strictEqual(store.getState().caches.size, 3);
    assert.strictEqual(store.getState().caches.has('t1'), false);

    const prettySummary = {
      id: 1,
      status: 200,
      statusText: 'OK',
      headers: [],
      redirects: [],
      durationMs: 1,
      sizeBytes: 10,
      viewSizeBytes: 12,
      binary: false,
      detectedEncoding: 'iso-8859-2' as const,
      contentType: 'application/json; charset=iso-8859-2',
      language: 'json',
      canPretty: true,
      pretty: true,
      previewKind: undefined,
      truncated: false,
    };
    assert.strictEqual(
      effectiveResponseEncoding('iso-8859-2', prettySummary),
      'utf-8',
    );
    assert.strictEqual(
      effectiveResponseEncoding('iso-8859-2', {
        ...prettySummary,
        pretty: false,
      }),
      'iso-8859-2',
    );
  });

  test('opens a response that arrived while another tab was shown as one that arrived while its own was, rather than where and how the one before was read', () => {
    const store = createHttpStore(() => undefined);
    const show = (tab: string, id?: number) =>
      store.getState().receive({
        type: 'show',
        tab,
        session: {
          tab,
          draft: emptyRequestDraft(),
          sending: false,
          ...(id !== undefined && { response: response(id) }),
        },
      });
    const view = () => {
      const { responsePlace, responseEncoding, responseMode } = store
        .getState()
        .uiOf('a');
      return [responsePlace, responseEncoding, responseMode];
    };
    show('a', 1);
    store.getState().updateUi({
      responsePlace: 500,
      responseEncoding: 'windows-1250',
      responseMode: 'text',
    });
    show('b');
    show('a', 1);
    assert.deepStrictEqual(view(), [500, 'windows-1250', 'text']);
    show('b');
    show('a', 2);
    assert.deepStrictEqual(view(), [0, undefined, undefined]);
  });
});
