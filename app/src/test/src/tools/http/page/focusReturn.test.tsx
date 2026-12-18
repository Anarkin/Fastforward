import * as assert from 'node:assert';
import { act } from 'react';
import { suite, test, vi } from 'vitest';
import { pageViews } from '../../../../../shell/page/toolViews';
import { createHttpStore } from '../../../../../tools/http/page/store';
import { HttpTool } from '../../../../../tools/http/page/tool';
import { emptyRequestDraft } from '../../../../../tools/http/shared/model';
import { decodeHttpToHost } from '../../../../../tools/http/shared/protocol';
import { inTool } from '../../../../helpers/toolFixtures';

vi.mock('../../../../../components/syntax/page/colorer', () => ({
  startColorer: () => undefined,
  colorer: () => ({
    colorParts: () => () => undefined,
    colorText: () => Promise.resolve([]),
  }),
}));

suite('HTTP page focus and scroll restoration', () => {
  test('decodes rawEditor scrollOffset alongside scrollTop and scrollLeft and rejects negative values', () => {
    const decoded = decodeHttpToHost({
      type: 'updateRawEditor',
      tab: 'http-1',
      rawText: 'hello',
      rawEditor: { scrollTop: 42, scrollOffset: 9.5, scrollLeft: 18 },
    });
    assert.deepStrictEqual(decoded, {
      type: 'updateRawEditor',
      tab: 'http-1',
      rawText: 'hello',
      rawEditor: { scrollTop: 42, scrollOffset: 9.5, scrollLeft: 18 },
    });

    assert.strictEqual(
      decodeHttpToHost({
        type: 'updateRawEditor',
        tab: 'http-1',
        rawText: 'hello',
        rawEditor: { scrollTop: 42, scrollOffset: -1 },
      }),
      undefined,
    );
  });

  test('keeps leftScroll when clicking the already-active section tab and serializes responseSideways through ToolViews', () => {
    let releasedView = '';
    const firstViews = pageViews((message) => {
      if (message.type === 'keepView' || message.type === 'released') {
        releasedView = message.view;
      }
    });
    const store = createHttpStore(() => undefined, {}, firstViews.views);
    store.getState().receive({
      type: 'show',
      tab: 'http-1',
      session: {
        tab: 'http-1',
        draft: emptyRequestDraft(),
        sending: false,
      },
    });
    store.getState().updateUi({ leftScroll: { top: 84, left: 12 } });
    store.getState().setLeftSection('params');
    assert.deepStrictEqual(store.getState().uiOf('http-1').leftScroll, {
      top: 84,
      left: 12,
    });
    store.getState().setLeftSection('headers');
    assert.strictEqual(store.getState().uiOf('http-1').leftScroll, undefined);

    store.getState().keepSideways('http-1', {
      body: 'text utf-8',
      left: 140,
      column: 18,
    });
    store.getState().setImageZoom('http-1', { scale: 2, shown: 2 });
    store.getState().updateUi({ imageScroll: { top: 0, left: 0 } });
    store.getState().keepTabs();
    assert.ok(releasedView !== '');

    const secondViews = pageViews(() => undefined);
    secondViews.handed('http-1', releasedView);
    const restored = createHttpStore(() => undefined, {}, secondViews.views);
    restored.getState().receive({
      type: 'show',
      tab: 'http-1',
      session: {
        tab: 'http-1',
        draft: emptyRequestDraft(),
        sending: false,
      },
    });
    assert.deepStrictEqual(
      restored.getState().uiOf('http-1').responseSideways,
      {
        body: 'text utf-8',
        left: 140,
        column: 18,
      },
    );
    assert.strictEqual(restored.getState().uiOf('http-1').imageScale, 2);
    assert.deepStrictEqual(restored.getState().uiOf('http-1').imageScroll, {
      top: 0,
      left: 0,
    });
  });

  test('opens body find on Mod+F from the workbench root and restores focused input carets across tab switches and ToolViews handoff without re-selecting', async () => {
    const session = {
      tab: 'http-1',
      draft: {
        ...emptyRequestDraft(),
        method: 'POST' as const,
        url: 'https://example.com/items',
        rawText: 'first line\nsecond adam line\n',
        body: {
          kind: 'raw' as const,
          rawFormat: 'text' as const,
          urlencoded: [],
          multipart: [],
        },
      },
      sending: false,
    };
    let savedView: string | undefined;

    await inTool('http', HttpTool, async (tool) => {
      await tool.send({ type: 'show', tab: 'http-1', session });
      const workbench =
        tool.document.querySelector<HTMLElement>('.http-workbench');
      assert.ok(workbench);
      assert.strictEqual(tool.document.activeElement, workbench);

      await tool.press('f', { ctrlKey: true });
      const findBox = tool.document.querySelector<HTMLInputElement>(
        '.http-left-column .search-box-input',
      );
      assert.ok(findBox);
      assert.strictEqual(tool.document.activeElement, findBox);

      await tool.type('adam');
      await act(async () => {
        findBox.setSelectionRange(2, 2, 'none');
        findBox.dispatchEvent(
          new tool.window.Event('select', { bubbles: true }),
        );
      });
      assert.strictEqual(findBox.selectionStart, 2);
      assert.strictEqual(findBox.selectionEnd, 2);

      await tool.send({ type: 'hide' });
      await tool.shown(false);
      assert.strictEqual(tool.document.querySelector('.http-workbench'), null);

      await tool.shown(true);
      await tool.send({ type: 'show', tab: 'http-1', session });
      const restoredFindBox = tool.document.querySelector<HTMLInputElement>(
        '.http-left-column .search-box-input',
      );
      assert.ok(restoredFindBox);
      assert.strictEqual(restoredFindBox.value, 'adam');
      assert.strictEqual(tool.document.activeElement, restoredFindBox);
      assert.strictEqual(restoredFindBox.selectionStart, 2);
      assert.strictEqual(restoredFindBox.selectionEnd, 2);

      for (const message of tool.kept) {
        if (message.type === 'keepView' && message.tab === 'http-1') {
          savedView = message.view;
        }
      }
    });

    assert.ok(savedView !== undefined && savedView !== '');
    const handedView = savedView;

    await inTool('http', HttpTool, async (tool) => {
      tool.hand('http-1', handedView);
      await tool.send({ type: 'show', tab: 'http-1', session });
      const reloadedFindBox = tool.document.querySelector<HTMLInputElement>(
        '.http-left-column .search-box-input',
      );
      assert.ok(reloadedFindBox);
      assert.strictEqual(reloadedFindBox.value, 'adam');
      assert.strictEqual(tool.document.activeElement, reloadedFindBox);
      assert.strictEqual(reloadedFindBox.selectionStart, 2);
      assert.strictEqual(reloadedFindBox.selectionEnd, 2);
    });
  });

  test('restores response viewer-body focus, response headers scroll across Headers/Body toggles, and workbench focus on a blank-URL tab', async () => {
    const responseSession = {
      tab: 'http-2',
      draft: emptyRequestDraft(),
      sending: false,
      response: {
        id: 1,
        status: 200,
        statusText: 'OK',
        headers: Array.from({ length: 20 }, (_, i) => ({
          name: `X-Header-${i}`,
          value: `val-${i}`,
        })),
        redirects: [],
        durationMs: 12,
        sizeBytes: 24,
        viewSizeBytes: 24,
        binary: false,
        detectedEncoding: 'utf-8' as const,
        contentType: 'text/plain',
        language: 'plaintext',
        canPretty: false,
        pretty: false,
        previewKind: undefined,
        truncated: false,
      },
    };

    await inTool('http', HttpTool, async (tool) => {
      await tool.send({
        type: 'show',
        tab: 'http-2',
        session: responseSession,
      });
      const urlInput =
        tool.document.querySelector<HTMLInputElement>('.http-url-input');
      const workbench =
        tool.document.querySelector<HTMLElement>('.http-workbench');
      assert.ok(urlInput && workbench);
      assert.strictEqual(tool.document.activeElement, urlInput);

      await tool.focus(workbench);
      assert.strictEqual(tool.document.activeElement, workbench);
      await tool.send({ type: 'hide' });
      await tool.shown(false);
      await tool.shown(true);
      await tool.send({
        type: 'show',
        tab: 'http-2',
        session: responseSession,
      });
      assert.strictEqual(
        tool.document.activeElement,
        tool.document.querySelector('.http-workbench'),
      );

      const viewerBody = tool.document.querySelector<HTMLElement>(
        '.http-right-column .viewer-body',
      );
      assert.ok(viewerBody);
      await tool.focus(viewerBody);
      assert.strictEqual(tool.document.activeElement, viewerBody);

      await tool.send({ type: 'hide' });
      await tool.shown(false);
      await tool.shown(true);
      await tool.send({
        type: 'show',
        tab: 'http-2',
        session: responseSession,
      });
      const restoredViewerBody = tool.document.querySelector<HTMLElement>(
        '.http-right-column .viewer-body',
      );
      assert.ok(restoredViewerBody);
      assert.strictEqual(tool.document.activeElement, restoredViewerBody);

      const rightTabs = tool.document.querySelectorAll<HTMLButtonElement>(
        '.http-right-column [role="tab"]',
      );
      const bodyTab = rightTabs[0];
      const headersTab = rightTabs[1];
      assert.ok(bodyTab && headersTab);
      await tool.click(headersTab);

      const headersPane = tool.document.querySelector<HTMLDivElement>(
        '.http-right-column .http-scroll-pane',
      );
      assert.ok(headersPane);
      await act(async () => {
        headersPane.scrollTop = 96;
        headersPane.dispatchEvent(
          new tool.window.Event('scroll', { bubbles: false }),
        );
      });
      assert.strictEqual(headersPane.scrollTop, 96);

      await tool.click(bodyTab);
      assert.strictEqual(
        tool.document.querySelector('.http-right-column .http-scroll-pane'),
        null,
      );
      await tool.click(headersTab);
      const remountedHeadersPane = tool.document.querySelector<HTMLDivElement>(
        '.http-right-column .http-scroll-pane',
      );
      assert.ok(remountedHeadersPane);
      assert.strictEqual(remountedHeadersPane.scrollTop, 96);
    });
  });

  test('returns focus to the raw body editor or response viewer body when Escape closes find', async () => {
    const session = {
      tab: 'http-esc',
      draft: {
        ...emptyRequestDraft(),
        method: 'POST' as const,
        url: 'https://example.com/items',
        rawText: 'hello world\n',
        body: {
          kind: 'raw' as const,
          rawFormat: 'text' as const,
          urlencoded: [],
          multipart: [],
        },
      },
      sending: false,
      response: {
        id: 1,
        status: 200,
        statusText: 'OK',
        headers: [],
        redirects: [],
        durationMs: 5,
        sizeBytes: 12,
        viewSizeBytes: 12,
        binary: false,
        detectedEncoding: 'utf-8' as const,
        contentType: 'text/plain',
        language: 'plaintext',
        canPretty: false,
        pretty: false,
        previewKind: undefined,
        truncated: false,
      },
    };

    await inTool('http', HttpTool, async (tool) => {
      await tool.send({ type: 'show', tab: 'http-esc', session });
      const rawEditor = tool.document.querySelector<HTMLElement>(
        '.http-raw-editor .editor-content',
      );
      const responseBody = tool.document.querySelector<HTMLElement>(
        '.http-right-column .viewer-body',
      );
      assert.ok(rawEditor && responseBody);

      await tool.focus(rawEditor);
      await tool.press('f', { ctrlKey: true });
      assert.ok(
        tool.document.querySelector('.http-left-column .search-box-input'),
      );
      await tool.press('Escape');
      assert.strictEqual(
        tool.document.querySelector('.http-left-column .search-box-input'),
        null,
      );
      assert.strictEqual(tool.document.activeElement, rawEditor);

      await tool.focus(responseBody);
      await tool.press('f', { ctrlKey: true });
      assert.ok(
        tool.document.querySelector('.http-right-column .search-box-input'),
      );
      await tool.press('Escape');
      assert.strictEqual(
        tool.document.querySelector('.http-right-column .search-box-input'),
        null,
      );
      assert.strictEqual(tool.document.activeElement, responseBody);
    });
  });
});
