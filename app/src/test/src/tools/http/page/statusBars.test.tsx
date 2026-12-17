import * as assert from 'node:assert';
import { JSDOM } from 'jsdom';
import { renderToStaticMarkup } from 'react-dom/server';
import { suite, test } from 'vitest';
import { defaultSettings } from '../../../../helpers/fixtures';
import { createShellStore, ShellStore } from '../../../../../shell/page/store';
import { emptyRequestDraft } from '../../../../../tools/http/shared/model';
import { RequestColumn } from '../../../../../tools/http/page/requestColumn';
import { ResponseColumn } from '../../../../../tools/http/page/responseColumn';
import {
  createHttpStore,
  HttpStore,
} from '../../../../../tools/http/page/store';
import { defaultUiView } from '../../../../../tools/http/page/tabView';

suite('HTTP request and response status bars', () => {
  test('aligns Request and Response status bars with Editor and Viewer conventions', () => {
    const shellStore = createShellStore(() => undefined, {
      textView: defaultSettings().text,
      scrolling: { wheelRows: 10, smooth: true, smoothSnap: true },
    });
    const baseResponse = {
      id: 1,
      status: 200,
      statusText: 'OK',
      headers: [{ name: 'Content-Type', value: 'application/json' }],
      redirects: [
        { status: 302, method: 'GET', url: 'https://httpbun.com/old' },
      ],
      durationMs: 128,
      sizeBytes: 0,
      viewSizeBytes: 0,
      binary: false,
      detectedEncoding: 'utf-8' as const,
      contentType: 'application/json',
      language: 'json',
      canPretty: true,
      pretty: true,
      previewKind: undefined,
      truncated: false,
    };
    const draft = {
      ...emptyRequestDraft(),
      method: 'POST' as const,
      url: 'https://httpbun.com/post',
      body: {
        ...emptyRequestDraft().body,
        kind: 'raw' as const,
        rawFormat: 'json' as const,
      },
      rawText: '{"a":1}',
    };
    const bodyStore = createHttpStore(() => undefined, {
      tab: 'http-1',
      bodyStatus: { tab: 'http-1', size: 7, chips: ['Col 8'] },
      uiViews: new Map([
        [
          'http-1',
          { ...defaultUiView, leftSection: 'body', rightSection: 'body' },
        ],
      ]),
      session: {
        tab: 'http-1',
        draft,
        sending: false,
        response: baseResponse,
      },
    });
    const bodyHtml = renderToStaticMarkup(
      <ShellStore.Provider value={shellStore}>
        <HttpStore.Provider value={bodyStore}>
          <RequestColumn />
          <ResponseColumn />
        </HttpStore.Provider>
      </ShellStore.Provider>,
    );
    const bodyDoc = new JSDOM(bodyHtml).window.document;
    const subbar = bodyDoc.querySelector('.http-subbar');
    const requestBar = bodyDoc.querySelector('.http-left-column .column-title');
    assert.ok(subbar !== null && requestBar !== null);
    assert.doesNotMatch(subbar.textContent ?? '', /Format/);
    assert.doesNotMatch(subbar.textContent ?? '', /JSON/);
    const requestStatus = requestBar.querySelector('.column-status');
    assert.ok(requestStatus !== null);
    assert.match(requestStatus.textContent ?? '', /7/);
    assert.match(requestStatus.textContent ?? '', /Col 8/);
    const requestButtons = [...requestBar.querySelectorAll('button')].map(
      (button) => button.textContent,
    );
    assert.ok(
      requestButtons.indexOf('Redirects') < requestButtons.indexOf('Format') &&
        requestButtons.indexOf('Format') < requestButtons.indexOf('JSON') &&
        requestButtons.indexOf('JSON') < requestButtons.indexOf('WS') &&
        requestButtons.indexOf('WS') < requestButtons.indexOf('Wrap'),
      `expected Redirects before Format before JSON before WS before Wrap, got: ${requestButtons.join(', ')}`,
    );

    const responseActions = bodyDoc.querySelector(
      '.http-right-column .viewer-actions',
    );
    assert.ok(responseActions !== null);
    const responseButtons = [...responseActions.querySelectorAll('button')].map(
      (button) => button.textContent,
    );
    assert.ok(
      responseButtons.indexOf('1 redirect') <
        responseButtons.indexOf('Pretty') &&
        responseButtons.indexOf('Pretty') < responseButtons.indexOf('Hex'),
      `expected 1 redirect before Pretty before Hex, got: ${responseButtons.join(', ')}`,
    );

    const imageStore = createHttpStore(() => undefined, {
      tab: 'http-1',
      imageDimensions: {
        tab: 'http-1',
        responseId: 1,
        size: { width: 320, height: 240 },
      },
      uiViews: new Map([
        [
          'http-1',
          {
            ...defaultUiView,
            rightSection: 'body',
            responseMode: 'preview',
          },
        ],
      ]),
      session: {
        tab: 'http-1',
        draft,
        sending: false,
        response: {
          ...baseResponse,
          sizeBytes: 1200,
          viewSizeBytes: 1200,
          previewKind: 'image',
          contentType: 'image/png',
        },
      },
    });
    const imageHtml = renderToStaticMarkup(
      <ShellStore.Provider value={shellStore}>
        <HttpStore.Provider value={imageStore}>
          <ResponseColumn />
        </HttpStore.Provider>
      </ShellStore.Provider>,
    );
    const imageDoc = new JSDOM(imageHtml).window.document;
    const imageStatus = imageDoc.querySelector(
      '.http-right-column .column-title .column-status',
    );
    assert.ok(imageStatus !== null);
    assert.match(imageStatus.textContent ?? '', /1,200/);
    assert.doesNotMatch(imageStatus.textContent ?? '', /1,200 B/);
    assert.match(imageStatus.textContent ?? '', /320 × 240/);
  });
});
