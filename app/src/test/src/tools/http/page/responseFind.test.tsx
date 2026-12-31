import * as assert from 'node:assert';
import { act } from 'react';
import { suite, test } from 'vitest';
import { createShellStore, ShellStore } from '../../../../../shell/page/store';
import { emptyRequestDraft } from '../../../../../tools/http/shared/model';
import type { HttpToHost } from '../../../../../tools/http/shared/protocol';
import { ResponseColumn } from '../../../../../tools/http/page/responseColumn';
import {
  createHttpStore,
  HttpStore,
} from '../../../../../tools/http/page/store';
import { defaultUiView } from '../../../../../tools/http/page/tabView';
import { defaultSettings } from '../../../../helpers/fixtures';
import { mounted } from '../../../../helpers/mounted';

suite('HTTP response find visibility', () => {
  test('does not swallow Escape or run findResponseText while the response find bar is hidden on the Headers tab', async () => {
    const sent: HttpToHost[] = [];
    const shellStore = createShellStore(() => undefined, {
      textView: defaultSettings().text,
      scrolling: { wheelRows: 10, smooth: true, smoothSnap: true },
    });
    const httpStore = createHttpStore((msg) => sent.push(msg), {
      tab: 'http-1',
      uiViews: new Map([
        [
          'http-1',
          {
            ...defaultUiView,
            rightSection: 'headers',
            responseFinding: true,
            responseQuery: 'needle',
          },
        ],
      ]),
      session: {
        tab: 'http-1',
        draft: emptyRequestDraft(),
        sending: true,
        response: {
          id: 1,
          status: 200,
          statusText: 'OK',
          headers: [{ name: 'X-Test', value: '1' }],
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
        },
      },
    });

    await mounted(
      <ShellStore.Provider value={shellStore}>
        <HttpStore.Provider value={httpStore}>
          <ResponseColumn />
        </HttpStore.Provider>
      </ShellStore.Provider>,
      (main, win) => {
        const right = main.querySelector<HTMLElement>('.http-right-column');
        assert.ok(right !== null);
        const event = new win.KeyboardEvent('keydown', {
          key: 'Escape',
          bubbles: true,
          cancelable: true,
        });
        act(() => {
          right.dispatchEvent(event);
        });
        assert.strictEqual(event.defaultPrevented, false);
        assert.strictEqual(
          httpStore.getState().uiOf('http-1').responseFinding,
          true,
        );
        assert.strictEqual(
          sent.some((message) => message.type === 'findText'),
          false,
        );
      },
    );
  });
});
